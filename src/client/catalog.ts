import {
  boundedText, isCourseCatalogEntry, isCourseCatalogPage, isCourseId, isCourseImportManifest, isCourseImportSession,
  isCourseVersion, isManualIndexInput, isPlayerCatalogPage, isPlayerIndexHistory,
  isPlayerProfile, isTeeProfile, isVersionId, observationActorsQuery,
} from '../contracts/catalog';
import { isEventRevision, isUuid } from '../contracts/events';
import { isEventHandicapRefreshResult } from '../contracts/player-handicap-update';
import type { EventHandicapRefreshResult } from '../domain/player-handicap-update';
import type {
  CourseCatalogEntry, CourseCatalogPage, CourseImportManifest, CourseImportSession, CourseVersion,
  IndexObservation, ManualIndexInput, PlayerCatalogPage, PlayerIndexHistory, PlayerProfile, TeeProfile,
} from '../domain/catalog';
import { createPrivateRequest, withMarker } from './private-request';
import { isPlayerDeletionResult } from '../contracts/player-removal';
import type { PlayerDeletionResult } from '../domain/player-removal';

export interface CatalogClient {
  readonly courses: (signal: AbortSignal, cursor?: string) => Promise<CourseCatalogPage>;
  readonly version: (courseId: string, versionId: string, signal: AbortSignal) => Promise<CourseVersion>;
  readonly beginImport: (manifest: CourseImportManifest, requestId: string, signal: AbortSignal) => Promise<CourseImportSession>;
  readonly importStatus: (id: string, signal: AbortSignal) => Promise<CourseImportSession>;
  readonly uploadProfile: (id: string, profile: TeeProfile, signal: AbortSignal) => Promise<CourseImportSession>;
  readonly publish: (id: string, expectedEtag: string | null, signal: AbortSignal) => Promise<CourseVersion>;
  /** Hides the course from Quick round and event setup course pickers. Rounds that already use it are unchanged. */
  readonly deactivateCourse: (course: CourseCatalogEntry, requestId: string,
    signal: AbortSignal) => Promise<CourseCatalogEntry>;
  /** Shows an inactive course in course pickers again. */
  readonly reactivateCourse: (course: CourseCatalogEntry, requestId: string,
    signal: AbortSignal) => Promise<CourseCatalogEntry>;
  readonly players: (signal: AbortSignal, cursor?: string) => Promise<PlayerCatalogPage>;
  readonly player: (playerId: string, signal: AbortSignal) => Promise<PlayerProfile>;
  readonly refreshEventIndex: (eventId: string, playerId: string, observationId: string,
    etag: string, requestId: string, signal: AbortSignal) => Promise<EventHandicapRefreshResult>;
  readonly createPlayer: (displayName: string, requestId: string, signal: AbortSignal, initialIndex?: ManualIndexInput) => Promise<PlayerProfile>;
  readonly renamePlayer: (player: PlayerProfile, displayName: string, signal: AbortSignal) => Promise<PlayerProfile>;
  readonly history: (playerId: string, signal: AbortSignal, cursor?: string) => Promise<PlayerIndexHistory>;
  readonly recordIndex: (player: PlayerProfile, observation: ManualIndexInput, requestId: string, signal: AbortSignal) => Promise<PlayerProfile>;
  /** Hides the player from new round selection. Rounds that already use the player are unchanged. */
  readonly archivePlayer: (player: PlayerProfile, requestId: string, signal: AbortSignal) => Promise<PlayerProfile>;
  readonly restorePlayer: (player: PlayerProfile, requestId: string, signal: AbortSignal) => Promise<PlayerProfile>;
  /**
   * Starts or continues deleting an archived player. Send the same player, confirmation and
   * request ID again until the result is `deleted` or `in-use`.
   */
  readonly deletePlayer: (player: PlayerProfile, confirmation: string, requestId: string,
    signal: AbortSignal) => Promise<PlayerDeletionResult>;
}

export type { ManualIndexInput } from '../domain/catalog';

function requireValid(valid: boolean): void {
  if (!valid) throw new Error('Invalid catalog request. Check the supplied fields.');
}

export function createCatalogClient(apiUrl: string, getToken: () => Promise<string>, send: typeof fetch = fetch): CatalogClient {
  const request = createPrivateRequest(apiUrl, getToken, send);
  // Player routes answer with HI observations, so they say this browser can read every observation writer.
  const playerRequest = withMarker(request, observationActorsQuery);
  const path = (id: string) => `catalog/courses/imports/${encodeURIComponent(id)}`;
  const pagePath = (base: string, cursor?: string) => cursor ? `${base}?${new URLSearchParams({ cursor }).toString()}` : base;
  function importResponse(value: unknown, id?: string): CourseImportSession {
    if (!isCourseImportSession(value) || id !== undefined && value.id !== id) throw new Error('Invalid staged import response. Refresh before retrying.');
    return value;
  }
  async function confirmInitialIndex(player: PlayerProfile, initial: ManualIndexInput, requestId: string, signal: AbortSignal) {
    const matches = (observation: IndexObservation | null) => observation?.id === requestId
      && observation.value === initial.value && observation.effectiveDate === initial.effectiveDate && observation.source === initial.source;
    if (matches(player.currentIndex)) return;
    let cursor: string | undefined;
    const seen = new Set<string>();
    do {
      const history = await playerRequest(pagePath(`catalog/players/${encodeURIComponent(player.id)}/indices`, cursor), signal);
      if (!isPlayerIndexHistory(history)) throw new Error('The requested initial observation was not confirmed. Invalid history response; refresh saved data before retrying.');
      if (history.observations.some(matches)) return;
      cursor = history.continuationToken;
      if (cursor && seen.has(cursor)) throw new Error('The requested initial observation was not confirmed. Invalid history paging; refresh saved data before retrying.');
      if (cursor) seen.add(cursor);
    } while (cursor);
    throw new Error('The requested initial observation was not confirmed. Your draft is kept. Refresh saved data before retrying.');
  }
  async function changeArchive(action: 'archive' | 'restore', player: PlayerProfile, requestId: string, signal: AbortSignal) {
    requireValid(isUuid(player.id) && isEventRevision(player.etag) && isUuid(requestId));
    const value = await playerRequest(`organizer/players/${encodeURIComponent(player.id)}/${action}`, signal, {
      method: 'POST', body: {}, etag: player.etag, requestId,
    });
    if (!isPlayerProfile(value) || value.id !== player.id) throw new Error('Invalid player response. Refresh the catalog before retrying.');
    return value;
  }
  async function changeCourseActivity(action: 'deactivate' | 'reactivate', course: CourseCatalogEntry,
    requestId: string, signal: AbortSignal) {
    requireValid(isCourseId(course.id) && isEventRevision(course.etag) && isUuid(requestId));
    const value = await request(`organizer/courses/${encodeURIComponent(course.id)}/${action}`, signal, {
      method: 'POST', body: {}, etag: course.etag, requestId,
    });
    if (!isCourseCatalogEntry(value) || value.id !== course.id) {
      throw new Error('Invalid course response. Refresh the catalog before retrying.');
    }
    return value;
  }
  return {
    deactivateCourse: (course, requestId, signal) => changeCourseActivity('deactivate', course, requestId, signal),
    reactivateCourse: (course, requestId, signal) => changeCourseActivity('reactivate', course, requestId, signal),
    archivePlayer: (player, requestId, signal) => changeArchive('archive', player, requestId, signal),
    restorePlayer: (player, requestId, signal) => changeArchive('restore', player, requestId, signal),
    async deletePlayer(player, confirmation, requestId, signal) {
      requireValid(isUuid(player.id) && isEventRevision(player.etag) && isUuid(requestId) && confirmation === player.displayName);
      const value = await request(`organizer/players/${encodeURIComponent(player.id)}/delete`, signal, {
        method: 'POST', body: { confirmation }, etag: player.etag, requestId,
      });
      if (!isPlayerDeletionResult(value) || value.playerId !== player.id || value.requestId !== requestId) {
        throw new Error('Deletion was not confirmed. Retry the same deletion.');
      }
      return value;
    },
    async courses(signal, cursor) {
      const value = await request(pagePath('catalog/courses', cursor), signal);
      if (!isCourseCatalogPage(value)) throw new Error('Invalid course catalog response.');
      return value;
    },
    async version(courseId, versionId, signal) {
      requireValid(isCourseId(courseId) && isVersionId(versionId));
      const value = await request(`catalog/courses/${encodeURIComponent(courseId)}/versions/${encodeURIComponent(versionId)}`, signal);
      if (!isCourseVersion(value) || value.courseId !== courseId || value.id !== versionId) throw new Error('Invalid course version response.');
      return value;
    },
    async beginImport(manifest, requestId, signal) {
      requireValid(isCourseImportManifest(manifest) && isUuid(requestId));
      return importResponse(await request('catalog/courses/imports', signal, { method: 'POST', body: manifest, requestId }));
    },
    async importStatus(id, signal) {
      requireValid(isUuid(id));
      return importResponse(await request(path(id), signal), id);
    },
    async uploadProfile(id, profile, signal) {
      requireValid(isUuid(id) && isTeeProfile(profile));
      return importResponse(await request(`${path(id)}/profiles/${String(profile.id)}`, signal, { method: 'PUT', body: profile }), id);
    },
    async publish(id, expectedEtag, signal) {
      requireValid(isUuid(id) && (expectedEtag === null || isEventRevision(expectedEtag)));
      const value = await request(`${path(id)}/publish`, signal, { method: 'POST', body: { expectedEtag } });
      if (!isCourseVersion(value)) throw new Error('Invalid published course response. Refresh the catalog.');
      return value;
    },
    async players(signal, cursor) {
      const value = await playerRequest(pagePath('catalog/players', cursor), signal);
      if (!isPlayerCatalogPage(value)) throw new Error('Invalid player catalog response.');
      return value;
    },
    async player(playerId, signal) {
      requireValid(isUuid(playerId));
      const value = await playerRequest(`catalog/players/${encodeURIComponent(playerId)}`, signal);
      if (!isPlayerProfile(value) || value.id !== playerId) throw new Error('Invalid player response. Nothing was loaded.');
      return value;
    },
    async refreshEventIndex(eventId, playerId, observationId, etag, requestId, signal) {
      requireValid(isUuid(eventId) && isUuid(playerId) && isUuid(observationId) && isEventRevision(etag) && isUuid(requestId));
      const value = await request(`events/${encodeURIComponent(eventId)}/players/${encodeURIComponent(playerId)}/handicap-refresh?wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1&sixesOrderChanges=1&rotationOrderChanges=1&nassauTurnPress=1&nassauDots=1&hoganMurphy=1&wolfDecline=1`, signal, {
        method: 'POST', body: { observationId }, etag, requestId,
      });
      if (!isEventHandicapRefreshResult(value) || value.eventId !== eventId || value.playerId !== playerId) {
        throw new Error('Round update was not confirmed. Retry the same operation before making another change.');
      }
      return value;
    },
    async createPlayer(displayName, requestId, signal, initialIndex) {
      requireValid(boundedText(displayName) && isUuid(requestId)
        && (initialIndex === undefined || isManualIndexInput(initialIndex)));
      const value = await playerRequest('catalog/players', signal, {
        method: 'POST', body: { displayName, ...(initialIndex === undefined ? {} : { initialIndex }) }, requestId,
      });
      if (!isPlayerProfile(value) || value.id !== requestId) throw new Error('Invalid saved player response. Your draft is kept. Refresh saved data before retrying.');
      if (initialIndex !== undefined) await confirmInitialIndex(value, initialIndex, requestId, signal);
      return value;
    },
    async renamePlayer(player, displayName, signal) {
      requireValid(isUuid(player.id) && isEventRevision(player.etag) && boundedText(displayName));
      const value = await playerRequest(`catalog/players/${encodeURIComponent(player.id)}`, signal, {
        method: 'PATCH', body: { displayName }, etag: player.etag,
      });
      if (!isPlayerProfile(value) || value.id !== player.id) throw new Error('Invalid updated player response.');
      return value;
    },
    async history(playerId, signal, cursor) {
      requireValid(isUuid(playerId));
      const value = await playerRequest(pagePath(`catalog/players/${encodeURIComponent(playerId)}/indices`, cursor), signal);
      if (!isPlayerIndexHistory(value)) throw new Error('Invalid handicap history response.');
      return value;
    },
    async recordIndex(player, observation, requestId, signal) {
      requireValid(isUuid(player.id) && isEventRevision(player.etag) && isUuid(requestId)
        && isManualIndexInput(observation));
      const value = await playerRequest(`catalog/players/${encodeURIComponent(player.id)}/indices`, signal, {
        method: 'POST', body: observation, requestId, etag: player.etag,
      });
      if (!isPlayerProfile(value) || value.id !== player.id) throw new Error('Invalid saved handicap response. Refresh history.');
      return value;
    },
  };
}
