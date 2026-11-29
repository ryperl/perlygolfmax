import type { TableClient, TransactionAction } from '@azure/data-tables';
import type { PlayerProfile } from '../../../src/domain/catalog.js';
import type { AccountIdentity } from '../../../src/domain/events.js';
import type { PlayerDeletionResult, PlayerUsage } from '../../../src/domain/player-removal.js';
import { isEventStatus, isRecord, isUuid, readEventName } from '../../../src/contracts/events.js';
import { isPlayerUsage, maximumReportedUsage } from '../../../src/contracts/player-removal.js';
import { ApiError } from '../errors.js';
import { canonical, decode, digest, isConflict, optionalRow, revision, transaction } from './entities.js';
import type { StoredRow } from './entities.js';
import { requireManager } from './courses.js';
import type { CatalogPermission } from './courses.js';
import {
  archivedAt, clearedClaim, deletedPlayerKind, isDeletedPlayerRow, player, playerKey, playerPartition,
} from './players.js';
import { scanFinished, scanReferencePage } from './player-references.js';
import type { FragmentCarry, ReferenceScanPosition } from './player-references.js';

/**
 * Archiving is what stops new rounds from picking the player, but a save that read the player
 * just before the archive may still be running. Function HTTP requests are cut off well within
 * two minutes, so after that every new reference would have been refused.
 */
const defaultSettleMs = 120_000;

/**
 * How much checking one request may do. Several pages per request keeps the organizer's browser
 * from sending one billed request per page, while staying well inside HTTP timeouts.
 */
export interface ReferenceCheckBudget {
  readonly maxPages: number;
  readonly maxMilliseconds: number;
}

const defaultBudget: ReferenceCheckBudget = { maxPages: 10, maxMilliseconds: 4_000 };

export interface PlayerRemovalOptions {
  readonly settleMs?: number;
  readonly budget?: ReferenceCheckBudget;
  readonly now?: () => number;
}

/** Deletion bookkeeping kept on the player row while it is checked. Empty strings mean "none". */
interface DeletionClaim {
  readonly requestId: string;
  readonly fingerprint: string;
  readonly state: 'checking' | 'in-use';
  readonly position: ReferenceScanPosition;
  readonly checked: number;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isFragmentCarry(value: unknown): value is FragmentCarry {
  return isRecord(value) && typeof value.series === 'string' && isCount(value.index)
    && typeof value.tail === 'string' && value.tail.length <= 64;
}

function readCarry(value: unknown): FragmentCarry | null {
  if (value === '' || value === undefined) return null;
  return decode(value, isFragmentCarry);
}

function readClaim(row: StoredRow): DeletionClaim | undefined {
  const requestId = row.deletionRequestId;
  if (requestId === undefined || requestId === '') return undefined;
  const { deletionFingerprint: fingerprint, deletionState: state, deletionRange: range,
    deletionCursor: cursor, deletionChecked: checked } = row;
  if (!isUuid(requestId) || typeof fingerprint !== 'string' || typeof cursor !== 'string'
    || state !== 'checking' && state !== 'in-use' || !isCount(range) || !isCount(checked)) {
    throw new ApiError(503, 'INVALID_PLAYER_DELETION');
  }
  const position = { range, cursor, carry: readCarry(row.deletionCarry) };
  return { requestId, fingerprint, state, position, checked };
}

interface StoredUsage {
  readonly usedBy: readonly PlayerUsage[];
  readonly moreMayExist: boolean;
}

function isStoredUsage(value: unknown): value is StoredUsage {
  return isRecord(value) && Array.isArray(value.usedBy) && value.usedBy.length <= maximumReportedUsage
    && value.usedBy.every(isPlayerUsage) && typeof value.moreMayExist === 'boolean';
}

/** Describes one event for the refusal message, without reading anything beyond its header. */
async function describeEvent(table: TableClient, eventId: string): Promise<PlayerUsage | undefined> {
  const header = await optionalRow(table, eventId, 'event');
  if (!header) return undefined;
  const quickRound = header.quickRound === true;
  if (header.kind === 'event-deletion') return { eventId, eventName: null, status: 'deleting', quickRound };
  const eventName = readEventName(header) ?? null;
  const status = isEventStatus(header.status) ? header.status : 'deleting';
  return { eventId, eventName, status, quickRound };
}

/**
 * Organizer-only archive, restore and permanent deletion of catalog players.
 *
 * - Archive hides a player from selection; rounds that already use them keep their name.
 * - Restore undoes an archive and cancels an unfinished deletion check.
 * - Delete removes an archived player that nothing references. It checks every stored row first
 *   and refuses, naming the events, when anything still mentions the player.
 *
 * Every write is conditional on the player's revision and leaves an audit receipt. Retrying a
 * request with the same Idempotency-Key returns the same outcome.
 */
export class TablePlayerRemoval {
  private readonly settleMs: number;
  private readonly budget: ReferenceCheckBudget;
  private readonly now: () => number;

  constructor(private readonly table: TableClient, private readonly allowed: CatalogPermission,
    options: PlayerRemovalOptions = {}) {
    this.settleMs = options.settleMs ?? defaultSettleMs;
    this.budget = options.budget ?? defaultBudget;
    this.now = options.now ?? Date.now;
  }

  async archive(identity: AccountIdentity, playerId: string, expected: string,
    requestId: string): Promise<PlayerProfile> {
    requireManager(identity, this.allowed);
    return this.changeArchive(identity, playerId, expected, requestId, 'archive');
  }

  async restore(identity: AccountIdentity, playerId: string, expected: string,
    requestId: string): Promise<PlayerProfile> {
    requireManager(identity, this.allowed);
    return this.changeArchive(identity, playerId, expected, requestId, 'restore');
  }

  private async changeArchive(identity: AccountIdentity, playerId: string, expected: string, requestId: string,
    action: 'archive' | 'restore'): Promise<PlayerProfile> {
    const binding = { identity, playerId, expected, requestId, action };
    const fingerprint = digest(binding);
    const receiptKey = `player-${action}:${requestId}`;
    const replayed = async (): Promise<boolean> => {
      const receipt = await optionalRow(this.table, playerPartition, receiptKey);
      if (!receipt) return false;
      if (receipt.fingerprint !== fingerprint) throw new ApiError(409, 'PLAYER_REQUEST_CONFLICT');
      return true;
    };
    if (await replayed()) return this.profile(playerId);
    const row = await this.playerRow(playerId);
    if (revision(row) !== expected) throw new ApiError(409, 'PLAYER_CHANGED');
    const archived = archivedAt(row) !== undefined;
    if (action === 'archive' && archived) throw new ApiError(409, 'PLAYER_ALREADY_ARCHIVED');
    if (action === 'restore' && !archived) throw new ApiError(409, 'PLAYER_NOT_ARCHIVED');
    const recordedAt = new Date(this.now()).toISOString();
    // Restoring also cancels any deletion check, so an unfinished check can never delete an active player.
    const change = action === 'archive' ? { archivedAt: recordedAt } : { archivedAt: '', ...clearedClaim };
    const receipt = {
      request: binding, recordedAt, recordedBy: identity,
      before: archived ? 'archived' : 'active', after: archived ? 'active' : 'archived',
    };
    try {
      await this.table.submitTransaction([
        ['update', { partitionKey: playerPartition, rowKey: playerKey(playerId), ...change },
          'Merge', { etag: expected }],
        ['create', { partitionKey: playerPartition, rowKey: receiptKey, kind: `player-${action}`, fingerprint,
          content: canonical(receipt) }],
      ]);
    } catch (error) {
      if (!isConflict(error)) throw error;
      // A lost acknowledgement looks like a conflict on retry; the receipt says whether it landed.
      if (!await replayed()) throw new ApiError(409, 'PLAYER_CHANGED');
    }
    return this.profile(playerId);
  }

  /**
   * Starts or continues deleting an archived player. Send the same request again until the state
   * is `deleted` or `in-use`; each request does a bounded amount of checking.
   */
  async delete(identity: AccountIdentity, playerId: string, expected: string, confirmation: string,
    requestId: string): Promise<PlayerDeletionResult> {
    requireManager(identity, this.allowed);
    const fingerprint = digest({ identity, playerId, expected, confirmation, requestId });
    const finished = await this.finishedDeletion(playerId, requestId, fingerprint);
    if (finished) return finished;
    const row = await this.playerRow(playerId);
    const claim = readClaim(row);
    if (claim?.requestId === requestId) {
      if (claim.fingerprint !== fingerprint) throw new ApiError(409, 'PLAYER_REQUEST_CONFLICT');
      if (claim.state === 'in-use') return this.storedRefusal(row, playerId, claim);
      return this.continueCheck(playerId, requestId, identity);
    }
    await this.claim(row, playerId, expected, confirmation, requestId, fingerprint);
    return this.continueCheck(playerId, requestId, identity);
  }

  /** The outcome of a deletion that already completed under this request. */
  private async finishedDeletion(playerId: string, requestId: string,
    fingerprint: string): Promise<PlayerDeletionResult | undefined> {
    const receipt = await optionalRow(this.table, playerPartition, `player-deletion:${requestId}`);
    if (!receipt) return undefined;
    if (receipt.fingerprint !== fingerprint) throw new ApiError(409, 'PLAYER_REQUEST_CONFLICT');
    const checked = isCount(receipt.checked) ? receipt.checked : 0;
    return { playerId, requestId, state: 'deleted', checked };
  }

  /**
   * Takes over the player row for this deletion. A newer request replaces an older, abandoned one:
   * every later step re-reads the row and writes conditionally, so the older one can only fail.
   */
  private async claim(row: StoredRow, playerId: string, expected: string, confirmation: string,
    requestId: string, fingerprint: string): Promise<void> {
    if (archivedAt(row) === undefined) throw new ApiError(409, 'ARCHIVE_BEFORE_DELETION');
    if (revision(row) !== expected) throw new ApiError(409, 'PLAYER_CHANGED');
    if (confirmation !== player(row, playerId).displayName) throw new ApiError(400, 'PLAYER_NAME_CONFIRMATION_REQUIRED');
    const fresh = {
      ...clearedClaim, deletionRequestId: requestId, deletionFingerprint: fingerprint, deletionState: 'checking',
    };
    await transaction(this.table, [
      ['update', { partitionKey: playerPartition, rowKey: playerKey(playerId), ...fresh }, 'Merge', { etag: expected }],
    ], 'PLAYER_CHANGED');
  }

  /** Runs bounded check steps until the player is deleted, found in use, or the request budget is spent. */
  private async continueCheck(playerId: string, requestId: string,
    identity: AccountIdentity): Promise<PlayerDeletionResult> {
    const started = this.now();
    for (let page = 0; ; page++) {
      // Re-read every step: each step changes the row's revision and position.
      const row = await this.playerRow(playerId);
      const claim = this.activeClaim(row, requestId);
      const waitMs = this.settledAt(row) - this.now();
      if (waitMs > 0) {
        const checkAfterSeconds = Math.ceil(waitMs / 1000);
        return { playerId, requestId, state: 'waiting', checkAfterSeconds, checked: claim.checked };
      }
      if (scanFinished(claim.position)) return this.removePlayer(row, playerId, requestId, claim, identity);
      const budgetUsed = page >= this.budget.maxPages || this.now() - started >= this.budget.maxMilliseconds;
      if (budgetUsed) return { playerId, requestId, state: 'checking', checked: claim.checked };
      const result = await scanReferencePage(this.table, playerId, claim.position);
      const checked = claim.checked + result.rowsChecked;
      const matches = [...result.matches, ...await this.existingEvents(result.stagedOnly)];
      if (matches.length > 0) {
        return this.refuse(row, playerId, requestId, matches, !scanFinished(result.next), checked);
      }
      await transaction(this.table, [
        ['update', { partitionKey: playerPartition, rowKey: playerKey(playerId), deletionRange: result.next.range,
          deletionCursor: result.next.cursor, deletionCarry: result.next.carry ? canonical(result.next.carry) : '',
          deletionChecked: checked }, 'Merge', { etag: revision(row) }],
      ], 'PLAYER_CHANGED');
    }
  }

  /**
   * Of the events where only staged upload parts mention the player, those that exist. Parts in a
   * partition with no event header are left over from a refused first Quick save: nothing reads
   * them, and publishing them would be a first save, which refuses archived players.
   */
  private async existingEvents(eventIds: readonly string[]): Promise<readonly string[]> {
    const existing: string[] = [];
    for (const eventId of eventIds) {
      if (await optionalRow(this.table, eventId, 'event')) existing.push(eventId);
    }
    return existing;
  }

  /** The claim this request owns. A restore or a newer request ends it, which this request reports as a change. */
  private activeClaim(row: StoredRow, requestId: string): DeletionClaim {
    const claim = readClaim(row);
    if (!claim || claim.requestId !== requestId || claim.state !== 'checking' || archivedAt(row) === undefined) {
      throw new ApiError(409, 'PLAYER_CHANGED');
    }
    return claim;
  }

  /** When saves that read the player before it was archived must have finished. */
  private settledAt(row: StoredRow): number {
    return Date.parse(archivedAt(row) ?? '') + this.settleMs;
  }

  /** Records that the player is still used. Nothing is deleted and the player stays archived. */
  private async refuse(row: StoredRow, playerId: string, requestId: string, matches: readonly (string | null)[],
    stoppedEarly: boolean, checked: number): Promise<PlayerDeletionResult> {
    const eventIds = matches.filter((match): match is string => match !== null);
    const usedBy: PlayerUsage[] = [];
    for (const eventId of eventIds.slice(0, maximumReportedUsage)) {
      const usage = await describeEvent(this.table, eventId);
      if (usage) usedBy.push(usage);
    }
    const moreMayExist = stoppedEarly || eventIds.length > maximumReportedUsage;
    await transaction(this.table, [
      ['update', { partitionKey: playerPartition, rowKey: playerKey(playerId), deletionState: 'in-use',
        deletionChecked: checked, deletionUsage: canonical({ usedBy, moreMayExist }) }, 'Merge', { etag: revision(row) }],
    ], 'PLAYER_CHANGED');
    return { playerId, requestId, state: 'in-use', checked, usedBy, moreMayExist };
  }

  private storedRefusal(row: StoredRow, playerId: string, claim: DeletionClaim): PlayerDeletionResult {
    const usage = decode(row.deletionUsage, isStoredUsage);
    return { playerId, requestId: claim.requestId, state: 'in-use', checked: claim.checked, ...usage };
  }

  /**
   * Replaces the player row with a deletion marker and writes the deletion receipt, in one
   * transaction. The marker keeps the stored profile so a reference that raced the check still
   * reads. Handicap history and creation receipts stay as audit records.
   */
  private async removePlayer(row: StoredRow, playerId: string, requestId: string, claim: DeletionClaim,
    identity: AccountIdentity): Promise<PlayerDeletionResult> {
    const before = player(row, playerId);
    const receipt = {
      request: { playerId, requestId }, recordedAt: new Date(this.now()).toISOString(), recordedBy: identity,
      before: { displayName: before.displayName, createdAt: before.createdAt, archivedAt: before.archivedAt ?? null },
      rowsChecked: claim.checked,
    };
    const actions: TransactionAction[] = [
      ['update', { partitionKey: playerPartition, rowKey: playerKey(playerId), kind: deletedPlayerKind, requestId,
        fingerprint: claim.fingerprint, content: row.content, archivedAt: before.archivedAt ?? '' },
      'Replace', { etag: revision(row) }],
      ['create', { partitionKey: playerPartition, rowKey: `player-deletion:${requestId}`, kind: 'player-deletion-receipt',
        fingerprint: claim.fingerprint, checked: claim.checked, content: canonical(receipt) }],
    ];
    await transaction(this.table, actions, 'PLAYER_CHANGED');
    return { playerId, requestId, state: 'deleted', checked: claim.checked };
  }

  private async playerRow(playerId: string): Promise<StoredRow> {
    const row = await optionalRow(this.table, playerPartition, playerKey(playerId));
    if (!row || isDeletedPlayerRow(row)) throw new ApiError(404, 'PLAYER_NOT_FOUND');
    return row;
  }

  private async profile(playerId: string): Promise<PlayerProfile> {
    return player(await this.playerRow(playerId), playerId);
  }
}
