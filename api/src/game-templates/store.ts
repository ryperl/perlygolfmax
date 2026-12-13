import { odata } from '@azure/data-tables';
import type { TableClient, TransactionAction } from '@azure/data-tables';
import { randomUUID } from 'node:crypto';
import type { AccountIdentity } from '../../../src/domain/events.js';
import type {
  DeletedGameTemplate, GameTemplateInput, GameTemplateList, QuickRoundGameTemplate, QuickRoundGameTemplateList,
  SavedGameTemplate,
} from '../../../src/domain/game-templates.js';
import { maximumGameTemplates, maximumQuickRoundGameTemplates } from '../../../src/domain/game-templates.js';
import {
  gameTemplateNameKey, isDeletedGameTemplate, isGameTemplateContent, isGameTemplateInput, isQuickRoundGameTemplate,
  isSavedGameTemplate,
} from '../../../src/contracts/game-templates.js';
import { isUuid } from '../../../src/contracts/events.js';
import { canonical, decode, digest, isConflict, optionalRow, revision } from '../catalog/entities.js';
import type { StoredRow } from '../catalog/entities.js';
import { ApiError } from '../errors.js';

/**
 * Every account's templates share one partition, so each write (template, owner count, name claim and
 * receipt) is a single atomic transaction, and the Quick round list is one partition range read.
 */
const partitionKey = 'game-templates';

/** Each write rereads and retries this often when another write by the same owner races it. */
const writeAttempts = 4;

/** A list read stops here rather than run without bound; the owner cap keeps real lists far smaller. */
const maximumListPages = 4;

const owner = (identity: AccountIdentity) => `${identity.tenantId}:${identity.objectId}`;
const ownerKey = (identity: AccountIdentity) => `owner:${owner(identity)}`;
const templatePrefix = (identity: AccountIdentity) => `template:${owner(identity)}:`;
const templateKey = (identity: AccountIdentity, id: string) => `${templatePrefix(identity)}${id}`;
const nameKey = (identity: AccountIdentity, name: string) => `name:${owner(identity)}:${digest(gameTemplateNameKey(name))}`;
const receiptKey = (identity: AccountIdentity, requestId: string) => `receipt:${owner(identity)}:${requestId}`;
/** One row per template shared with Quick rounds, so the public list is one bounded range read. */
const quickPrefix = 'quick:';
const quickKey = (id: string) => `${quickPrefix}${id}`;

type WriteAction = 'create' | 'replace' | 'delete';

/** Who may save templates: a catalog manager, or an owner of the event the template is saved from. */
export type TemplateAuthor = (identity: AccountIdentity, eventId: string | undefined) => Promise<void>;

/**
 * The authority check used in production: catalog manager, or a current owner row in the named event. It reads
 * only that event's own rows, never the caller's admission index: no admission can authorize a template write.
 */
export function eventOwnerAuthor(table: TableClient, canManageCatalog: (identity: AccountIdentity) => boolean): TemplateAuthor {
  return async (identity, eventId) => {
    if (canManageCatalog(identity)) return;
    if (eventId === undefined) throw new ApiError(403, 'GAME_TEMPLATE_FORBIDDEN');
    const event = await optionalRow(table, eventId, 'event');
    if (!event || isDeletingEvent(event)) throw new ApiError(403, 'GAME_TEMPLATE_FORBIDDEN');
    const member = await optionalRow(table, eventId, `member:${identity.objectId}`);
    if (!member || !isCurrentOwner(member, identity)) throw new ApiError(403, 'GAME_TEMPLATE_FORBIDDEN');
  };
}

function isDeletingEvent(event: StoredRow): boolean {
  return event.status === 'deleting' || event.status === 'deleted' || event.kind === 'event-deletion';
}

function isCurrentOwner(member: StoredRow, identity: AccountIdentity): boolean {
  if (member.tenantId !== identity.tenantId || member.objectId !== identity.objectId) return false;
  if (member.revoked !== undefined && member.revoked !== false) return false;
  return member.role === 'owner';
}

/** Churchie templates while the Churchie switch is off: kept as stored, but neither listed nor written. */
function isChurchieTemplate(content: GameTemplateInput['content']): boolean {
  return content.kind === 'game' && content.game.kind === 'churchy';
}

interface StoredTemplate {
  readonly row: StoredRow;
  readonly template: SavedGameTemplate;
}

/**
 * The template a row holds. Its etag is a server-generated revision stored in the row, not the table's own etag,
 * so a write's acknowledgement (kept in its receipt) carries the exact revision that write produced.
 */
function templateFromRow(row: StoredRow): SavedGameTemplate {
  const stored = decode(row.content, isGameTemplateInput);
  const template: unknown = {
    id: row.templateId, ...stored, createdAt: row.createdAt, updatedAt: row.updatedAt, etag: row.revision,
  };
  if (!isSavedGameTemplate(template) || !isUuid(template.etag)) throw new ApiError(503, 'INVALID_STORED_GAME_TEMPLATE');
  return template;
}

/** Quick rounds offer whole games only, so a specials list is never published even when marked usable. */
function sharedWithQuickRounds(template: SavedGameTemplate): boolean {
  return template.usableInQuickRounds && template.content.kind === 'game';
}

/**
 * Keeps the template's public Quick round row in step with its owner's choice, in the same transaction:
 * written while shared (with the current name and settings), removed when sharing stops or the template goes.
 * `published` says whether the row exists now; templates marked usable before publishing began have none,
 * and a table delete of a missing row would fail the whole transaction.
 */
function quickRoundActions(id: string, published: boolean, after: SavedGameTemplate | null): TransactionAction[] {
  if (after !== null && sharedWithQuickRounds(after)) {
    return [['upsert', {
      partitionKey, rowKey: quickKey(id), templateId: id, name: after.name, content: canonical(after.content),
    }, 'Replace']];
  }
  if (published) return [['delete', { partitionKey, rowKey: quickKey(id) }]];
  return [];
}

function quickRoundTemplateFromRow(row: StoredRow): QuickRoundGameTemplate {
  const template: unknown = { id: row.templateId, name: row.name, content: decode(row.content, isGameTemplateContent) };
  if (!isQuickRoundGameTemplate(template)) throw new ApiError(503, 'INVALID_STORED_GAME_TEMPLATE');
  return template;
}

/** The stored row for a template as one write leaves it. */
function templateRow(identity: AccountIdentity, template: SavedGameTemplate) {
  return {
    partitionKey, rowKey: templateKey(identity, template.id), templateId: template.id,
    content: canonical(withoutRevision(template)), createdAt: template.createdAt, updatedAt: template.updatedAt,
    revision: template.etag,
  };
}

function storedCount(row: StoredRow | undefined): number {
  if (row === undefined) return 0;
  const count = row.count;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > maximumGameTemplates) {
    throw new ApiError(503, 'INVALID_STORED_GAME_TEMPLATE');
  }
  return count;
}

/** Writes the owner's template count: created on the first template, then changed only at its revision. */
function countAction(identity: AccountIdentity, current: StoredRow | undefined, count: number): TransactionAction {
  const entity = { partitionKey, rowKey: ownerKey(identity), count };
  if (current === undefined) return ['create', entity];
  return ['update', entity, 'Replace', { etag: revision(current) }];
}

interface ReceiptInput {
  readonly identity: AccountIdentity;
  readonly requestId: string;
  readonly action: WriteAction;
  readonly templateId: string;
  readonly requestDigest: string;
  readonly before: SavedGameTemplate | null;
  readonly after: GameTemplateInput | null;
  readonly result: unknown;
  readonly recordedAt: string;
}

/** The immutable audit receipt for one accepted write; it also answers that request's retries. */
function receiptAction(input: ReceiptInput): TransactionAction {
  return ['create', {
    partitionKey, rowKey: receiptKey(input.identity, input.requestId),
    action: input.action, templateId: input.templateId, requestDigest: input.requestDigest,
    beforeDigest: input.before === null ? '' : digest(withoutRevision(input.before)),
    afterDigest: input.after === null ? '' : digest(input.after),
    result: canonical(input.result), recordedAt: input.recordedAt,
    actorTenantId: input.identity.tenantId, actorObjectId: input.identity.objectId,
  }];
}

function withoutRevision(template: SavedGameTemplate): GameTemplateInput {
  return { name: template.name, content: template.content, usableInQuickRounds: template.usableInQuickRounds };
}

export class TableGameTemplateStore {
  constructor(private readonly table: TableClient, private readonly author: TemplateAuthor,
    private readonly churchieEnabled: () => boolean = () => true) {}

  /**
   * Every template the account owns, by name. Anyone signed in may read their own list, even an empty one.
   * With the Churchie switch off its templates stay stored but are left out.
   */
  async list(identity: AccountIdentity): Promise<GameTemplateList> {
    const prefix = templatePrefix(identity);
    const filter = odata`PartitionKey eq ${partitionKey} and RowKey ge ${prefix} and RowKey lt ${`${prefix.slice(0, -1)};`}`;
    const pages = this.table.listEntities({ queryOptions: { filter } }).byPage({ maxPageSize: maximumGameTemplates });
    const templates: SavedGameTemplate[] = [];
    let pagesRead = 0;
    for await (const page of pages) {
      pagesRead += 1;
      if (pagesRead > maximumListPages) throw new ApiError(503, 'INVALID_STORED_GAME_TEMPLATE');
      for (const row of page) templates.push(templateFromRow(row));
    }
    if (templates.length > maximumGameTemplates) throw new ApiError(503, 'INVALID_STORED_GAME_TEMPLATE');
    const listed = this.churchieEnabled()
      ? templates
      : templates.filter((template) => !isChurchieTemplate(template.content));
    listed.sort((left, right) => gameTemplateNameKey(left.name).localeCompare(gameTemplateNameKey(right.name)));
    return { templates: listed };
  }

  /**
   * The templates organizers share with Quick rounds, for any visitor: names and settings only, by name. It reads
   * at most the public bound; with the Churchie switch off, Churchie templates are left out.
   */
  async quickRoundList(): Promise<QuickRoundGameTemplateList> {
    const filter = odata`PartitionKey eq ${partitionKey} and RowKey ge ${quickPrefix} and RowKey lt ${'quick;'}`;
    const pages = this.table.listEntities({ queryOptions: { filter } })
      .byPage({ maxPageSize: maximumQuickRoundGameTemplates })[Symbol.asyncIterator]();
    // One page holds the whole bound; any further shared templates are simply not offered.
    const first = await pages.next();
    const rows: readonly StoredRow[] = first.done === true ? [] : first.value;
    const shared = rows.map(quickRoundTemplateFromRow);
    const listed = this.churchieEnabled()
      ? shared
      : shared.filter((template) => !isChurchieTemplate(template.content));
    listed.sort((left, right) => gameTemplateNameKey(left.name).localeCompare(gameTemplateNameKey(right.name)));
    return { templates: listed.slice(0, maximumQuickRoundGameTemplates) };
  }

  async create(identity: AccountIdentity, eventId: string | undefined, requestId: string,
    input: unknown): Promise<SavedGameTemplate> {
    if (!isUuid(requestId) || !isGameTemplateInput(input)) throw new ApiError(400, 'INVALID_GAME_TEMPLATE');
    this.assertWritable(input.content);
    await this.author(identity, eventId);
    const requestDigest = digest({ action: 'create', input });
    const replay = () => this.replay(identity, requestId, requestDigest, isSavedGameTemplate);
    const earlier = await replay();
    if (earlier) return earlier;
    const id = randomUUID();
    return this.orReplay(replay, async () => {
      for (let attempt = 0; attempt < writeAttempts; attempt++) {
        const counter = await optionalRow(this.table, partitionKey, ownerKey(identity));
        const count = storedCount(counter);
        if (count >= maximumGameTemplates) throw new ApiError(409, 'GAME_TEMPLATE_LIMIT_REACHED');
        await this.assertNameFree(identity, input.name, null);
        const now = new Date().toISOString();
        const result: SavedGameTemplate = { id, ...input, createdAt: now, updatedAt: now, etag: randomUUID() };
        try {
          await this.table.submitTransaction([
            ['create', templateRow(identity, result)],
            ['create', { partitionKey, rowKey: nameKey(identity, input.name), templateId: id }],
            countAction(identity, counter, count + 1),
            ...quickRoundActions(id, false, result),
            receiptAction({ identity, requestId, action: 'create', templateId: id, requestDigest, before: null,
              after: input, result, recordedAt: now }),
          ]);
          return result;
        } catch (error) {
          if (!isConflict(error)) throw error;
          const saved = await replay();
          if (saved) return saved;
        }
      }
      throw new ApiError(409, 'GAME_TEMPLATE_CHANGED');
    });
  }

  /** Renames or replaces a template at its revision. */
  async replace(identity: AccountIdentity, eventId: string | undefined, id: string, requestId: string,
    expected: string, input: unknown): Promise<SavedGameTemplate> {
    if (!isUuid(id) || !isUuid(requestId) || !isGameTemplateInput(input)) throw new ApiError(400, 'INVALID_GAME_TEMPLATE');
    this.assertWritable(input.content);
    await this.author(identity, eventId);
    const requestDigest = digest({ action: 'replace', id, expected, input });
    const replay = () => this.replay(identity, requestId, requestDigest, isSavedGameTemplate);
    const earlier = await replay();
    if (earlier) return earlier;
    return this.orReplay(replay, async () => {
      for (let attempt = 0; attempt < writeAttempts; attempt++) {
        const { counter, row, before, published } = await this.writable(identity, id, expected);
        this.assertWritable(before.content);
        const renamed = gameTemplateNameKey(before.name) !== gameTemplateNameKey(input.name);
        if (renamed) await this.assertNameFree(identity, input.name, id);
        const now = new Date().toISOString();
        const result: SavedGameTemplate = {
          id, ...input, createdAt: before.createdAt, updatedAt: now, etag: randomUUID(),
        };
        const actions: TransactionAction[] = [
          ['update', templateRow(identity, result), 'Replace', { etag: revision(row) }],
          countAction(identity, counter, storedCount(counter)),
          ...quickRoundActions(id, published, result),
        ];
        if (renamed) {
          actions.push(['delete', { partitionKey, rowKey: nameKey(identity, before.name) }]);
          actions.push(['create', { partitionKey, rowKey: nameKey(identity, input.name), templateId: id }]);
        }
        actions.push(receiptAction({ identity, requestId, action: 'replace', templateId: id, requestDigest, before,
          after: input, result, recordedAt: now }));
        try {
          await this.table.submitTransaction(actions);
          return result;
        } catch (error) {
          if (!isConflict(error)) throw error;
          const saved = await replay();
          if (saved) return saved;
        }
      }
      throw new ApiError(409, 'GAME_TEMPLATE_CHANGED');
    });
  }

  /**
   * Deletes a template at its revision. Only its audit receipts stay; template IDs are never reused, so a late
   * retry of an earlier write finds its receipt and can't bring the template back.
   */
  async remove(identity: AccountIdentity, eventId: string | undefined, id: string, requestId: string,
    expected: string): Promise<DeletedGameTemplate> {
    if (!isUuid(id) || !isUuid(requestId)) throw new ApiError(400, 'INVALID_GAME_TEMPLATE');
    await this.author(identity, eventId);
    const requestDigest = digest({ action: 'delete', id, expected });
    const replay = () => this.replay(identity, requestId, requestDigest, isDeletedGameTemplate);
    const earlier = await replay();
    if (earlier) return earlier;
    const result: DeletedGameTemplate = { id, deleted: true };
    return this.orReplay(replay, async () => {
      for (let attempt = 0; attempt < writeAttempts; attempt++) {
        const { counter, before, published } = await this.writable(identity, id, expected);
        this.assertWritable(before.content);
        const count = storedCount(counter);
        if (count < 1) throw new ApiError(503, 'INVALID_STORED_GAME_TEMPLATE');
        try {
          await this.table.submitTransaction([
            ['delete', { partitionKey, rowKey: templateKey(identity, id) }],
            ['delete', { partitionKey, rowKey: nameKey(identity, before.name) }],
            countAction(identity, counter, count - 1),
            ...quickRoundActions(id, published, null),
            receiptAction({ identity, requestId, action: 'delete', templateId: id, requestDigest, before,
              after: null, result, recordedAt: new Date().toISOString() }),
          ]);
          return result;
        } catch (error) {
          if (!isConflict(error)) throw error;
          const saved = await replay();
          if (saved) return saved;
        }
      }
      throw new ApiError(409, 'GAME_TEMPLATE_CHANGED');
    });
  }

  /** The Churchie switch keeps Churchie templates as stored: no new ones, and no changes to saved ones. */
  private assertWritable(content: GameTemplateInput['content']): void {
    if (isChurchieTemplate(content) && !this.churchieEnabled()) throw new ApiError(403, 'CHURCHY_DISABLED');
  }

  /**
   * Runs a write; if it ends in a conflict or a missing template, rechecks this request's receipt first. A
   * concurrent retry of the same request may have committed meanwhile, and then its acknowledgement is the answer.
   */
  private async orReplay<T>(replay: () => Promise<T | undefined>, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (!isPreconditionFailure(error)) throw error;
      const saved = await replay();
      if (saved) return saved;
      throw error;
    }
  }

  /**
   * The owner's counter row and the template at `expected`. Every write changes the counter row at its revision,
   * and it is read before the template, so a write that lands after these reads makes this write's transaction
   * fail. That keeps a delete conditional even though a table delete can't name an etag.
   */
  private async writable(identity: AccountIdentity, id: string, expected: string) {
    const counter = await optionalRow(this.table, partitionKey, ownerKey(identity));
    const stored = await this.stored(identity, id);
    if (stored.template.etag !== expected) throw new ApiError(409, 'GAME_TEMPLATE_CHANGED');
    if (counter === undefined) throw new ApiError(503, 'INVALID_STORED_GAME_TEMPLATE');
    // Read after the counter too, so the transaction's counter fence also covers whether the row exists.
    const published = stored.template.usableInQuickRounds
      && await optionalRow(this.table, partitionKey, quickKey(id)) !== undefined;
    return { counter, row: stored.row, before: stored.template, published };
  }

  /** The earlier acknowledgement of this request, or undefined; the same key with another payload is a conflict. */
  private async replay<T>(identity: AccountIdentity, requestId: string, requestDigest: string,
    validate: (value: unknown) => value is T): Promise<T | undefined> {
    const receipt = await optionalRow(this.table, partitionKey, receiptKey(identity, requestId));
    if (!receipt) return undefined;
    if (receipt.requestDigest !== requestDigest) throw new ApiError(409, 'GAME_TEMPLATE_REQUEST_CONFLICT');
    return decode(receipt.result, validate);
  }

  private async stored(identity: AccountIdentity, id: string): Promise<StoredTemplate> {
    const row = await optionalRow(this.table, partitionKey, templateKey(identity, id));
    if (!row) throw new ApiError(404, 'GAME_TEMPLATE_NOT_FOUND');
    return { row, template: templateFromRow(row) };
  }

  /** Names are unique per owner without case; `except` is the template being renamed. */
  private async assertNameFree(identity: AccountIdentity, name: string, except: string | null): Promise<void> {
    const claim = await optionalRow(this.table, partitionKey, nameKey(identity, name));
    if (claim && claim.templateId !== except) throw new ApiError(409, 'GAME_TEMPLATE_NAME_TAKEN');
  }
}

/** A write that failed on what it found (taken name, full list, stale or missing template), not on its input. */
function isPreconditionFailure(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.code === 'GAME_TEMPLATE_REQUEST_CONFLICT') return false;
  return error.status === 409 || error.status === 404;
}
