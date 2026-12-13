import { odata } from '@azure/data-tables';
import type { TableClient, TransactionAction } from '@azure/data-tables';
import { randomUUID } from 'node:crypto';
import type { AccountIdentity } from '../../../src/domain/events.js';
import type {
  DeletedGameTemplate, GameTemplateInput, GameTemplateList, SavedGameTemplate,
} from '../../../src/domain/game-templates.js';
import { maximumGameTemplates } from '../../../src/domain/game-templates.js';
import {
  gameTemplateNameKey, isDeletedGameTemplate, isGameTemplateInput, isSavedGameTemplate,
} from '../../../src/contracts/game-templates.js';
import { isRecord, isUuid } from '../../../src/contracts/events.js';
import { canonical, decode, digest, isConflict, optionalRow, revision } from '../catalog/entities.js';
import type { StoredRow } from '../catalog/entities.js';
import { readEventAccess, requireEventOwner } from '../event-access.js';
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

type WriteAction = 'create' | 'replace' | 'delete';

/** Who may save templates: a catalog manager, or an owner of the event the template is saved from. */
export type TemplateAuthor = (identity: AccountIdentity, eventId: string | undefined) => Promise<void>;

/** The authority check used in production: catalog manager, or a current owner row in the named event. */
export function eventOwnerAuthor(table: TableClient, canManageCatalog: (identity: AccountIdentity) => boolean): TemplateAuthor {
  return async (identity, eventId) => {
    if (canManageCatalog(identity)) return;
    if (eventId === undefined) throw new ApiError(403, 'GAME_TEMPLATE_FORBIDDEN');
    let access;
    try { access = await readEventAccess(table, identity, eventId); }
    catch (error) {
      if (error instanceof ApiError && error.status === 404) throw new ApiError(403, 'GAME_TEMPLATE_FORBIDDEN');
      throw error;
    }
    try { requireEventOwner(access); }
    catch { throw new ApiError(403, 'GAME_TEMPLATE_FORBIDDEN'); }
  };
}

interface StoredTemplate {
  readonly row: StoredRow;
  readonly template: SavedGameTemplate;
}

/** The template a row holds, with the row's own revision as its etag. */
function templateFromRow(row: StoredRow): SavedGameTemplate {
  const stored = decode(row.content, isGameTemplateInput);
  const template: unknown = {
    id: row.templateId, ...stored, createdAt: row.createdAt, updatedAt: row.updatedAt, etag: revision(row),
  };
  if (!isSavedGameTemplate(template)) throw new ApiError(503, 'INVALID_STORED_GAME_TEMPLATE');
  return template;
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

/** What a create or replace receipt keeps as its result: the template without its etag, which changes. */
interface WrittenTemplate {
  readonly id: string;
}

function isWrittenTemplate(value: unknown): value is WrittenTemplate {
  return isRecord(value) && isUuid(value.id);
}

function withoutRevision(template: SavedGameTemplate): GameTemplateInput {
  return { name: template.name, content: template.content, usableInQuickRounds: template.usableInQuickRounds };
}

export class TableGameTemplateStore {
  constructor(private readonly table: TableClient, private readonly author: TemplateAuthor) {}

  /** Every template the account owns, by name. Anyone signed in may read their own list, even an empty one. */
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
    templates.sort((left, right) => gameTemplateNameKey(left.name).localeCompare(gameTemplateNameKey(right.name)));
    return { templates };
  }

  async create(identity: AccountIdentity, eventId: string | undefined, requestId: string,
    input: unknown): Promise<SavedGameTemplate> {
    if (!isUuid(requestId) || !isGameTemplateInput(input)) throw new ApiError(400, 'INVALID_GAME_TEMPLATE');
    await this.author(identity, eventId);
    const requestDigest = digest({ action: 'create', input });
    const replay = () => this.replay(identity, requestId, requestDigest, isWrittenTemplate);
    const earlier = await replay();
    if (earlier) return this.stillSaved(identity, earlier);
    const id = randomUUID();
    for (let attempt = 0; attempt < writeAttempts; attempt++) {
      const counter = await optionalRow(this.table, partitionKey, ownerKey(identity));
      const count = storedCount(counter);
      if (count >= maximumGameTemplates) throw new ApiError(409, 'GAME_TEMPLATE_LIMIT_REACHED');
      await this.assertNameFree(identity, input.name, null);
      const now = new Date().toISOString();
      const row = {
        partitionKey, rowKey: templateKey(identity, id), templateId: id, content: canonical(input),
        createdAt: now, updatedAt: now,
      };
      // The etag a client needs comes from the stored row, so the receipt keeps the template without it
      // and a replay reads the current row.
      const result = { id, ...input, createdAt: now, updatedAt: now };
      try {
        await this.table.submitTransaction([
          ['create', row],
          ['create', { partitionKey, rowKey: nameKey(identity, input.name), templateId: id }],
          countAction(identity, counter, count + 1),
          receiptAction({ identity, requestId, action: 'create', templateId: id, requestDigest, before: null,
            after: input, result, recordedAt: now }),
        ]);
      } catch (error) {
        if (!isConflict(error)) throw error;
        const saved = await replay();
        if (saved) return this.stillSaved(identity, saved);
        continue;
      }
      return this.current(identity, id);
    }
    throw new ApiError(409, 'GAME_TEMPLATE_CHANGED');
  }

  /** Renames or replaces a template at its revision. */
  async replace(identity: AccountIdentity, eventId: string | undefined, id: string, requestId: string,
    expected: string, input: unknown): Promise<SavedGameTemplate> {
    if (!isUuid(id) || !isUuid(requestId) || !isGameTemplateInput(input)) throw new ApiError(400, 'INVALID_GAME_TEMPLATE');
    await this.author(identity, eventId);
    const requestDigest = digest({ action: 'replace', id, expected, input });
    const replay = () => this.replay(identity, requestId, requestDigest, isWrittenTemplate);
    for (let attempt = 0; attempt < writeAttempts; attempt++) {
      const earlier = await replay();
      if (earlier) return this.stillSaved(identity, earlier);
      const { counter, before } = await this.writable(identity, id, expected);
      const renamed = gameTemplateNameKey(before.name) !== gameTemplateNameKey(input.name);
      if (renamed) await this.assertNameFree(identity, input.name, id);
      const now = new Date().toISOString();
      const result = { id, ...input, createdAt: before.createdAt, updatedAt: now };
      const actions: TransactionAction[] = [
        ['update', { partitionKey, rowKey: templateKey(identity, id), templateId: id, content: canonical(input),
          createdAt: before.createdAt, updatedAt: now }, 'Replace', { etag: expected }],
        countAction(identity, counter, storedCount(counter)),
      ];
      if (renamed) {
        actions.push(['delete', { partitionKey, rowKey: nameKey(identity, before.name) }]);
        actions.push(['create', { partitionKey, rowKey: nameKey(identity, input.name), templateId: id }]);
      }
      actions.push(receiptAction({ identity, requestId, action: 'replace', templateId: id, requestDigest, before,
        after: input, result, recordedAt: now }));
      try { await this.table.submitTransaction(actions); }
      catch (error) {
        if (!isConflict(error)) throw error;
        continue;
      }
      return this.current(identity, id);
    }
    throw new ApiError(409, 'GAME_TEMPLATE_CHANGED');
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
    const result: DeletedGameTemplate = { id, deleted: true };
    for (let attempt = 0; attempt < writeAttempts; attempt++) {
      const earlier = await replay();
      if (earlier) return earlier;
      const { counter, before } = await this.writable(identity, id, expected);
      const count = storedCount(counter);
      if (count < 1) throw new ApiError(503, 'INVALID_STORED_GAME_TEMPLATE');
      try {
        await this.table.submitTransaction([
          ['delete', { partitionKey, rowKey: templateKey(identity, id) }],
          ['delete', { partitionKey, rowKey: nameKey(identity, before.name) }],
          countAction(identity, counter, count - 1),
          receiptAction({ identity, requestId, action: 'delete', templateId: id, requestDigest, before,
            after: null, result, recordedAt: new Date().toISOString() }),
        ]);
        return result;
      } catch (error) {
        if (!isConflict(error)) throw error;
      }
    }
    throw new ApiError(409, 'GAME_TEMPLATE_CHANGED');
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
    return { counter, before: stored.template };
  }

  /** The earlier result of this request, or undefined; the same key with another payload is a conflict. */
  private async replay<T>(identity: AccountIdentity, requestId: string, requestDigest: string,
    validate: (value: unknown) => value is T): Promise<T | undefined> {
    const receipt = await optionalRow(this.table, partitionKey, receiptKey(identity, requestId));
    if (!receipt) return undefined;
    if (receipt.requestDigest !== requestDigest) throw new ApiError(409, 'GAME_TEMPLATE_REQUEST_CONFLICT');
    return decode(receipt.result, validate);
  }

  /** A replayed create or replace answers with the template as it is now, or says it was deleted since. */
  private async stillSaved(identity: AccountIdentity, earlier: WrittenTemplate): Promise<SavedGameTemplate> {
    const row = await optionalRow(this.table, partitionKey, templateKey(identity, earlier.id));
    if (!row) throw new ApiError(409, 'GAME_TEMPLATE_DELETED');
    return templateFromRow(row);
  }

  private async current(identity: AccountIdentity, id: string): Promise<SavedGameTemplate> {
    return (await this.stored(identity, id)).template;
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
