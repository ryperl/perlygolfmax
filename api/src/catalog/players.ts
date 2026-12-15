import { odata } from '@azure/data-tables';
import { randomUUID } from 'node:crypto';
import type { TableClient, TransactionAction } from '@azure/data-tables';
import type { IndexObservation, ManualIndexInput, PlayerCatalogPage, PlayerIndexHistory, PlayerProfile } from '../../../src/domain/catalog.js';
import type { AccountIdentity } from '../../../src/domain/events.js';
import type { EventRosterPlayer } from '../../../src/domain/setup.js';
import { isIndexObservation, isManualIndexInput, isPlayerProfile } from '../../../src/contracts/catalog.js';
import { isUuid } from '../../../src/contracts/events.js';
import { isPublicPlayerInput, isQuickPlayer } from '../../../src/contracts/quick-round.js';
import type { QuickPlayer } from '../../../src/domain/quick-round.js';
import { defaultManualIndex } from '../../../src/domain/manual-index.js';
import { ApiError, ArchivedPlayersError } from '../errors.js';
import { canonical, decode, digest, isConflict, optionalRow, page, revision, transaction } from './entities.js';
import type { StoredRow } from './entities.js';
import { requireManager } from './courses.js';
import type { CatalogPermission } from './courses.js';

export const playerPartition = 'catalog:players';
const partitionKey = playerPartition;
export const playerKey = (id: string) => `player:${id}`;
const observationKey = (id: string, observationId: string) => `index:${id}:${observationId}`;

/**
 * A deleted player's row is replaced by this marker. It keeps the ID reserved, so a delayed
 * retry of the original creation cannot bring the player back. It also keeps the stored
 * profile: a round save that read the player before the archive can, in rare cases, finish
 * after the deletion check, and that round must still read a name instead of breaking.
 */
export const deletedPlayerKind = 'player-deletion';

export function isDeletedPlayerRow(row: StoredRow): boolean {
  return row.kind === deletedPlayerKind;
}

/**
 * Deletion bookkeeping reset to "no deletion in progress". Merge cannot remove columns, so this
 * writes empty values. Renames and index changes write it too: a deletion confirmed against the
 * old profile must not go on to delete the changed one.
 */
export const clearedClaim = {
  deletionRequestId: '', deletionFingerprint: '', deletionState: '', deletionRange: 0,
  deletionCursor: '', deletionCarry: '', deletionChecked: 0, deletionUsage: '',
};

/** When the organizer archived the player, or undefined while the player is active. */
export function archivedAt(row: StoredRow): string | undefined {
  if (row.archivedAt === undefined || row.archivedAt === '') return undefined;
  if (typeof row.archivedAt !== 'string' || !Number.isFinite(Date.parse(row.archivedAt))) {
    throw new ApiError(503, 'INVALID_STORED_CATALOG');
  }
  return row.archivedAt;
}

/** Decodes a stored player row. Deleted players read as not found. */
export function player(row: StoredRow, id: string): PlayerProfile {
  if (isDeletedPlayerRow(row)) throw new ApiError(404, 'PLAYER_NOT_FOUND');
  const result = decode(row.content, isPlayerProfile);
  if (result.id !== id || row.partitionKey !== partitionKey || row.rowKey !== playerKey(id)) {
    throw new ApiError(503, 'INVALID_STORED_CATALOG');
  }
  const archived = archivedAt(row);
  return {
    id: result.id, displayName: result.displayName, createdAt: result.createdAt,
    currentIndex: result.currentIndex, etag: revision(row),
    ...(archived === undefined ? {} : { archivedAt: archived }),
  };
}

/**
 * The profile of a player an event already lists. Unlike `player`, a deleted player still
 * reads here (from the profile its marker keeps), marked archived so it cannot be newly
 * selected. Server-only: never return it from catalog routes.
 */
export function rosterProfile(row: StoredRow, id: string): PlayerProfile {
  if (!isDeletedPlayerRow(row)) return player(row, id);
  const kept = decode(row.content, isPlayerProfile);
  const archived = archivedAt(row);
  if (kept.id !== id || archived === undefined) throw new ApiError(503, 'INVALID_STORED_CATALOG');
  return { ...storedProfile(kept), etag: revision(row), archivedAt: archived };
}

/** The profile fields kept in the row's content. Archive state lives in its own column. */
function storedProfile(profile: PlayerProfile): PlayerProfile {
  return {
    id: profile.id, displayName: profile.displayName, createdAt: profile.createdAt,
    currentIndex: profile.currentIndex, etag: profile.etag,
  };
}

/**
 * Rejects players that may not be added to a round: archived ones (hidden from selection)
 * and deleted ones. Players already on the roster stay valid, so their events keep working.
 */
export function requireSelectablePlayers(profiles: readonly PlayerProfile[], alreadyOnRoster: ReadonlySet<string>): void {
  const archived = profiles.filter((profile) => profile.archivedAt !== undefined && !alreadyOnRoster.has(profile.id));
  if (archived.length) throw new ArchivedPlayersError(archived.map((profile) => profile.id));
}

/** Resolve only already-authorized roster identities; this never exposes catalog profiles. */
export async function currentRosterDisplay(table: TableClient, roster: readonly EventRosterPlayer[]): Promise<readonly EventRosterPlayer[]> {
  const profiles = await currentRosterProfiles(table, roster.map((entry) => entry.playerId));
  return profiles.map((current) => ({
    playerId: current.id, displayName: current.displayName, handicapIndexValue: current.currentIndex?.value ?? null,
  }));
}

/** Server-only resolution after event access checks; never return these profiles to public readers. */
export async function currentRosterProfiles(table: TableClient, playerIds: readonly string[]): Promise<readonly PlayerProfile[]> {
  const profiles: PlayerProfile[] = [];
  for (let index = 0; index < playerIds.length; index += 16) {
    profiles.push(...await Promise.all(playerIds.slice(index, index + 16).map(async (id) => {
      const row = await optionalRow(table, partitionKey, playerKey(id));
      if (!row) throw new ApiError(503, 'INVALID_STORED_PLAYER_NAME');
      return rosterProfile(row, id);
    })));
  }
  return profiles;
}

export interface IndexInput {
  readonly value: string;
  readonly effectiveDate: string;
  readonly source: string;
}

/** The whole Quick round HI fix request a catalog receipt is bound to, preconditions included. */
export interface PublicIndexFixRequest {
  readonly eventId: string;
  readonly playerId: string;
  readonly handicapIndexValue: string;
  readonly expectedHandicapIndexValue: string | null;
  readonly expectedEtag: string;
}

export class TablePlayerCatalog {
  constructor(private readonly table: TableClient, private readonly allowed: CatalogPermission) {}

  async createPublic(requestId: string, input: unknown): Promise<QuickPlayer> {
    if (!isUuid(requestId) || !isPublicPlayerInput(input)) throw new ApiError(400, 'INVALID_PUBLIC_PLAYER');
    const rowKey = `public-create:${requestId}`;
    const requestDigest = digest(input);
    const replay = async (): Promise<QuickPlayer | undefined> => {
      const receipt = await optionalRow(this.table, partitionKey, rowKey);
      if (!receipt) return undefined;
      if (receipt.requestDigest !== requestDigest) throw new ApiError(409, 'PLAYER_REQUEST_CONFLICT');
      return decode(receipt.content, isQuickPlayer);
    };
    const existing = await replay();
    if (existing) return this.stillSaved(existing);
    const id = randomUUID();
    const observationId = randomUUID();
    const now = new Date();
    const createdAt = now.toISOString();
    const currentIndex: IndexObservation = {
      id: observationId, ...defaultManualIndex(input.handicapIndexValue, now),
      recordedAt: createdAt, recordedBy: { kind: 'public-player-creation', verified: false }, previousObservationId: null,
    };
    const profile: PlayerProfile = { id, displayName: input.displayName, createdAt, currentIndex, etag: 'stored-revision' };
    const result: QuickPlayer = { id, displayName: input.displayName, handicapIndexValue: input.handicapIndexValue };
    try {
      await this.table.submitTransaction([
        ['create', { partitionKey, rowKey: playerKey(id), content: canonical(profile), lastObservationId: observationId }],
        ['create', { partitionKey, rowKey: observationKey(id, observationId), content: canonical(currentIndex) }],
        ['create', { partitionKey, rowKey, requestDigest, content: canonical(result), actor: canonical(currentIndex.recordedBy),
          observationId, createdAt }],
      ]);
    } catch (error) {
      if (!isConflict(error)) throw error;
      const saved = await replay();
      if (!saved) throw new ApiError(409, 'PLAYER_REQUEST_CONFLICT');
      return this.stillSaved(saved);
    }
    return result;
  }

  /**
   * Records an HI fixed from a Quick round as the golfer's current index, so later rounds use it. The server authors
   * the observation. It is conditional on `expectedObservationId`, the saved HI read during the round checks, so a
   * fix from another phone in between is refused, never silently replaced. A retry with the same request ID and the
   * same whole request replays; anything else under that ID conflicts. The fix always becomes current: it is an
   * explicit correction, not a dated GHIN history entry.
   */
  async fixPublicIndex(requestId: string, request: PublicIndexFixRequest,
    expectedObservationId: string | null): Promise<IndexObservation> {
    const rowKey = `public-index-fix:${requestId}`;
    const requestDigest = digest(request);
    const replay = async (): Promise<IndexObservation | undefined> => {
      const receipt = await optionalRow(this.table, partitionKey, rowKey);
      if (!receipt) return undefined;
      if (receipt.requestDigest !== requestDigest) throw new ApiError(409, 'PLAYER_REQUEST_CONFLICT');
      return decode(receipt.content, isIndexObservation);
    };
    const existing = await replay();
    if (existing) return existing;
    const { eventId, playerId, handicapIndexValue: value } = request;
    const row = await this.row(playerId);
    const current = player(row, playerId);
    // Nothing to record: the golfer's saved HI already has this value, for example after another phone's fix.
    if (current.currentIndex?.value === value) return current.currentIndex;
    if ((current.currentIndex?.id ?? null) !== expectedObservationId) throw new ApiError(409, 'HANDICAP_INDEX_CHANGED');
    if (typeof row.lastObservationId !== 'string' || row.lastObservationId !== '' && !isUuid(row.lastObservationId)) {
      throw new ApiError(503, 'INVALID_STORED_CATALOG');
    }
    const now = new Date();
    const observation: IndexObservation = {
      id: randomUUID(), ...defaultManualIndex(value, now), recordedAt: now.toISOString(),
      recordedBy: { kind: 'public-quick-round-fix', eventId, verified: false },
      previousObservationId: row.lastObservationId || null,
    };
    try {
      await this.table.submitTransaction([
        ['update', { partitionKey, rowKey: playerKey(playerId),
          content: canonical({ ...storedProfile(current), currentIndex: observation }),
          lastObservationId: observation.id }, 'Merge', { etag: current.etag }],
        ['create', { partitionKey, rowKey: observationKey(playerId, observation.id), content: canonical(observation) }],
        ['create', { partitionKey, rowKey, requestDigest, content: canonical(observation),
          actor: canonical(observation.recordedBy), createdAt: observation.recordedAt }],
      ]);
    } catch (error) {
      if (!isConflict(error)) throw error;
      const saved = await replay();
      if (!saved) throw new ApiError(409, 'HANDICAP_INDEX_CHANGED');
      return saved;
    }
    return observation;
  }

  /** A replayed creation must not hand out the ID of a player the organizer has since deleted. */
  private async stillSaved(created: QuickPlayer): Promise<QuickPlayer> {
    const row = await optionalRow(this.table, partitionKey, playerKey(created.id));
    if (!row || isDeletedPlayerRow(row)) throw new ApiError(409, 'PLAYER_DELETED');
    return created;
  }

  async list(identity: AccountIdentity, cursor?: string): Promise<PlayerCatalogPage> {
    requireManager(identity, this.allowed);
    const result = await page(this.table, odata`PartitionKey eq ${partitionKey} and RowKey ge ${'player:'} and RowKey lt ${'player;'}`, cursor);
    // Deleted players keep only an ID marker; leave them out. Archived players stay listed for the organizer.
    const players = result.rows.filter((row) => !isDeletedPlayerRow(row)).map((row) => {
      const value = decode(row.content, isPlayerProfile);
      return player(row, value.id);
    });
    return { players, ...(result.continuationToken ? { continuationToken: result.continuationToken } : {}) };
  }

  private async row(id: string): Promise<StoredRow> {
    const row = await optionalRow(this.table, partitionKey, playerKey(id));
    if (!row || isDeletedPlayerRow(row)) throw new ApiError(404, 'PLAYER_NOT_FOUND');
    return row;
  }

  async get(identity: AccountIdentity, id: string): Promise<PlayerProfile> {
    requireManager(identity, this.allowed);
    return player(await this.row(id), id);
  }

  async create(identity: AccountIdentity, id: string, displayName: string, initialIndex?: ManualIndexInput): Promise<PlayerProfile> {
    requireManager(identity, this.allowed);
    if (initialIndex !== undefined && !isManualIndexInput(initialIndex)) throw new ApiError(400, 'INVALID_INDEX_OBSERVATION');
    const index = initialIndex === undefined ? null : {
      value: initialIndex.value, effectiveDate: initialIndex.effectiveDate, source: initialIndex.source,
    };
    const requestPayload = canonical({ displayName, initialIndex: index });
    const createdAt = new Date().toISOString();
    const currentIndex: IndexObservation | null = index === null ? null : {
      id, value: index.value, effectiveDate: index.effectiveDate, source: index.source,
      recordedAt: createdAt, recordedBy: { tenantId: identity.tenantId, objectId: identity.objectId }, previousObservationId: null,
    };
    const content: PlayerProfile = { id, displayName, createdAt, currentIndex, etag: 'stored-revision' };
    const entity = {
      partitionKey, rowKey: playerKey(id), content: canonical(content), requestPayload,
      requestName: displayName, lastObservationId: currentIndex ? id : '',
    };
    try {
      if (currentIndex === null) await this.table.createEntity(entity);
      else {
        const actions: TransactionAction[] = [
          ['create', entity],
          ['create', { partitionKey, rowKey: observationKey(id, id), content: canonical(currentIndex) }],
        ];
        await this.table.submitTransaction(actions);
      }
    } catch (error) {
      if (!isConflict(error)) throw error;
      const existing = await optionalRow(this.table, partitionKey, playerKey(id));
      if (!existing) throw new ApiError(409, 'PLAYER_REQUEST_CONFLICT');
      if (isDeletedPlayerRow(existing)) throw new ApiError(409, 'PLAYER_DELETED');
      if (existing.requestPayload === undefined) {
        if (index !== null || existing.requestName !== displayName) throw new ApiError(409, 'PLAYER_REQUEST_CONFLICT');
      } else {
        if (typeof existing.requestPayload !== 'string') throw new ApiError(503, 'INVALID_STORED_CATALOG');
        if (existing.requestPayload !== requestPayload) throw new ApiError(409, 'PLAYER_REQUEST_CONFLICT');
      }
      if (index !== null) {
        const audit = await optionalRow(this.table, partitionKey, observationKey(id, id));
        if (!audit) throw new ApiError(503, 'INVALID_STORED_CATALOG');
        const observation = decode(audit.content, isIndexObservation);
        if (observation.id !== id || observation.previousObservationId !== null || observation.value !== index.value
          || observation.effectiveDate !== index.effectiveDate || observation.source !== index.source) throw new ApiError(503, 'INVALID_STORED_CATALOG');
      }
    }
    return this.get(identity, id);
  }

  async rename(identity: AccountIdentity, id: string, displayName: string, etag: string): Promise<PlayerProfile> {
    requireManager(identity, this.allowed);
    const row = await this.row(id);
    const current = player(row, id);
    if (current.etag !== etag) throw new ApiError(409, 'PLAYER_CHANGED');
    await transaction(this.table, [
      ['update', { partitionKey, rowKey: playerKey(id), content: canonical({ ...storedProfile(current), displayName }),
        ...clearedClaim }, 'Merge', { etag }],
    ], 'PLAYER_CHANGED');
    return this.get(identity, id);
  }

  async history(identity: AccountIdentity, id: string, cursor?: string): Promise<PlayerIndexHistory> {
    requireManager(identity, this.allowed);
    await this.get(identity, id);
    const prefix = `index:${id}:`;
    const result = await page(this.table, odata`PartitionKey eq ${partitionKey} and RowKey ge ${prefix} and RowKey lt ${`index:${id};`}`, cursor);
    const observations = result.rows.map((row) => {
      const observation = decode(row.content, isIndexObservation);
      if (row.rowKey !== observationKey(id, observation.id)) throw new ApiError(503, 'INVALID_STORED_CATALOG');
      return observation;
    });
    return { observations, ...(result.continuationToken ? { continuationToken: result.continuationToken } : {}) };
  }

  private async replay(identity: AccountIdentity, id: string, observationId: string, input: IndexInput): Promise<boolean> {
    const row = await optionalRow(this.table, partitionKey, observationKey(id, observationId));
    if (!row) return false;
    const observation = decode(row.content, isIndexObservation);
    if (observation.id !== observationId || observation.value !== input.value || observation.effectiveDate !== input.effectiveDate
      || observation.source !== input.source || !('tenantId' in observation.recordedBy) || observation.recordedBy.tenantId !== identity.tenantId
      || observation.recordedBy.objectId !== identity.objectId) throw new ApiError(409, 'INDEX_REQUEST_CONFLICT');
    return true;
  }

  async observe(identity: AccountIdentity, id: string, observationId: string, input: IndexInput, etag: string): Promise<PlayerProfile> {
    requireManager(identity, this.allowed);
    if (await this.replay(identity, id, observationId, input)) return this.get(identity, id);
    const row = await this.row(id);
    const current = player(row, id);
    if (current.etag !== etag) throw new ApiError(409, 'PLAYER_CHANGED');
    if (typeof row.lastObservationId !== 'string' || row.lastObservationId !== '' && !isUuid(row.lastObservationId)) {
      throw new ApiError(503, 'INVALID_STORED_CATALOG');
    }
    const observation: IndexObservation = {
      id: observationId, value: input.value, effectiveDate: input.effectiveDate, source: input.source,
      recordedAt: new Date().toISOString(), recordedBy: { tenantId: identity.tenantId, objectId: identity.objectId },
      previousObservationId: row.lastObservationId || null,
    };
    const currentIndex = !current.currentIndex || input.effectiveDate >= current.currentIndex.effectiveDate ? observation : current.currentIndex;
    try {
      await this.table.submitTransaction([
        ['update', { partitionKey, rowKey: playerKey(id), content: canonical({ ...storedProfile(current), currentIndex }),
          ...clearedClaim, lastObservationId: observationId }, 'Merge', { etag }],
        ['create', { partitionKey, rowKey: observationKey(id, observationId), content: canonical(observation) }],
      ]);
    } catch (error) {
      if (!isConflict(error)) throw error;
      if (!await this.replay(identity, id, observationId, input)) throw new ApiError(409, 'PLAYER_CHANGED');
    }
    return this.get(identity, id);
  }
}
