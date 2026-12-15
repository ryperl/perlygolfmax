import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import type { AccountIdentity } from '../../../src/domain/events.js';
import {
  boundedText, isCourseId, isCourseImportManifest, isDateOnly, isHandicapIndex, isManualIndexInput, isTeeProfile, isVersionId,
} from '../../../src/contracts/catalog.js';
import { isEventRevision, isRecord, isUuid } from '../../../src/contracts/events.js';
import { isEventSetupInput } from '../../../src/contracts/setup.js';
import { maximumEventSetupBytes } from '../../../src/domain/setup.js';
import { ApiError, errorBody } from '../errors.js';
import { failureDiagnostics } from '../diagnostics.js';
import { readCursor, readJson, response } from '../http.js';
import type { VerifyIdentity } from '../identity.js';
import type { RequestLimiter } from '../limits.js';
import type { TableWorkspaceStore } from '../setup/store.js';
import { requireManager } from './courses.js';
import type { TableCourseCatalog } from './courses.js';
import type { TablePlayerCatalog } from './players.js';
import { privateReadResponse } from '../private-transport.js';
import { readableObservations, requireObservationActors } from './observation-actors.js';
import { supportsWolfOrders, supportsDotsHighLow, supportsDotsRulesV3 } from '../scoring/murphy-transport.js';
import { DotsRulesV3ClientUpdateRequired } from '../../../src/contracts/dots-rules-v3.js';
import { WolfOrdersClientUpdateRequired } from '../../../src/contracts/wolf-orders.js';
import { DotsHighLowClientUpdateRequired } from '../../../src/contracts/dots-high-low-rules.js';

export interface CatalogSetupApi {
  readonly verify: VerifyIdentity;
  readonly canManageCatalog: (identity: AccountIdentity) => boolean;
  readonly limiter: RequestLimiter;
  readonly courses: TableCourseCatalog;
  readonly players: TablePlayerCatalog;
  readonly workspace: TableWorkspaceStore;
}

export type CatalogAction = 'courses' | 'course-version' | 'imports' | 'import'
  | 'import-profile' | 'import-publish' | 'players' | 'player' | 'indices' | 'workspace' | 'round-indices-refresh'
  | 'event-player-index-refresh';

function uuid(value: unknown): string {
  if (!isUuid(value)) throw new ApiError(400, 'INVALID_REQUEST_ID');
  return value;
}

function etag(request: HttpRequest): string {
  const value = request.headers.get('If-Match');
  if (!isEventRevision(value)) throw new ApiError(400, 'REVISION_REQUIRED');
  return value;
}

const methods: Readonly<Record<CatalogAction, readonly string[]>> = {
  courses: ['GET'], 'course-version': ['GET'], imports: ['POST'], import: ['GET'],
  'import-profile': ['PUT'], 'import-publish': ['POST'], players: ['GET', 'POST'],
  player: ['GET', 'PATCH'], indices: ['GET', 'POST'], workspace: ['GET', 'PUT'], 'round-indices-refresh': ['POST'],
  'event-player-index-refresh': ['POST'],
};

export function createCatalogHandler(resolveApi: () => CatalogSetupApi, action: CatalogAction) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const api = resolveApi();
      const identity = await api.verify(request.headers.get('authorization'));
      const write = request.method !== 'GET';
      const setup = action === 'workspace' || action === 'round-indices-refresh' || action === 'event-player-index-refresh';
      if (!setup || action === 'event-player-index-refresh') requireManager(identity, api.canManageCatalog);
      await api.limiter.check(identity, setup
        ? write ? 'setup-write' : 'setup-read' : write ? 'catalog-write' : 'catalog-read');
      if (!methods[action].includes(request.method)) return response(405, { code: 'METHOD_NOT_ALLOWED' });
      if (action === 'event-player-index-refresh') {
        const id = uuid(request.params.id);
        const playerId = uuid(request.params.playerId);
        const requestId = uuid(request.headers.get('Idempotency-Key'));
        const expected = etag(request);
        const body = await readJson(request);
        if (!isRecord(body) || Object.keys(body).length !== 1 || !isUuid(body.observationId)) {
          throw new ApiError(400, 'INVALID_PLAYER_INDEX_REFRESH');
        }
        return response(200, await api.workspace.refreshPlayerIndex(identity, id, playerId, body.observationId,
          expected, requestId, () => api.limiter.check(identity, 'setup-read'), supportsWolfOrders(request), supportsDotsHighLow(request), supportsDotsRulesV3(request)));
      }
      if (action === 'round-indices-refresh') {
        const id = uuid(request.params.id);
        const roundId = uuid(request.params.roundId);
        const requestId = uuid(request.headers.get('Idempotency-Key'));
        const expected = etag(request);
        const body = await readJson(request);
        if (!isRecord(body) || Object.keys(body).length !== 0) throw new ApiError(400, 'INVALID_INDEX_REFRESH');
        requireObservationActors(request);
        return response(200, await api.workspace.refreshIndices(identity, id, roundId, requestId, expected, supportsWolfOrders(request), supportsDotsHighLow(request), supportsDotsRulesV3(request)));
      }
      if (action === 'workspace') {
        const id = uuid(request.params.id);
        if (!write) {
          const workspace = readableObservations(request, await api.workspace.get(identity, id));
          return response(200, privateReadResponse(request, workspace));
        }
        const expected = etag(request);
        let body = await readJson(request, maximumEventSetupBytes);
        requireObservationActors(request);
        let publication;
        if (isRecord(body) && (Object.hasOwn(body, 'privateUpload') || Object.hasOwn(body, 'privateCommit'))) {
          const received = await api.workspace.receive(identity, id, body, expected);
          if (received.kind === 'part') return response(200, { privateStaged: { id: received.id, index: received.index } });
          body = received.value;
          publication = received.publication;
        }
        if (!isEventSetupInput(body)) throw new ApiError(400, 'INVALID_EVENT_SETUP');
        return response(200, publication
          ? await api.workspace.save(identity, id, body, expected, publication)
          : await api.workspace.save(identity, id, body, expected));
      }
      if (action === 'courses') return response(200, await api.courses.list(identity, readCursor(request)));
      if (action === 'course-version') {
        const { courseId, versionId } = request.params;
        if (!isCourseId(courseId) || !isVersionId(versionId)) throw new ApiError(400, 'INVALID_COURSE_VERSION');
        return response(200, await api.courses.getVersion(identity, courseId, versionId));
      }
      if (action === 'imports') {
        const id = uuid(request.headers.get('Idempotency-Key'));
        const body = await readJson(request);
        if (!isCourseImportManifest(body)) throw new ApiError(400, 'INVALID_COURSE_IMPORT');
        return response(200, await api.courses.start(identity, id, body));
      }
      if (action === 'import') return response(200, await api.courses.session(identity, uuid(request.params.importId)));
      if (action === 'import-profile') {
        const id = uuid(request.params.importId);
        const profileId = Number(request.params.profileId);
        if (!/^[1-9]\d{0,9}$/.test(request.params.profileId ?? '') || !Number.isSafeInteger(profileId)) throw new ApiError(400, 'INVALID_TEE_PROFILE');
        const body = await readJson(request);
        if (!isTeeProfile(body)) throw new ApiError(400, 'INVALID_TEE_PROFILE');
        return response(200, await api.courses.putProfile(identity, id, profileId, body));
      }
      if (action === 'import-publish') {
        const id = uuid(request.params.importId);
        const body = await readJson(request);
        if (!isRecord(body) || body.expectedEtag !== null && !isEventRevision(body.expectedEtag)) throw new ApiError(400, 'REVISION_REQUIRED');
        return response(200, await api.courses.publish(identity, id, body.expectedEtag));
      }
      if (action === 'players') {
        if (!write) return response(200, readableObservations(request, await api.players.list(identity, readCursor(request))));
        const id = uuid(request.headers.get('Idempotency-Key'));
        const body = await readJson(request);
        if (!isRecord(body) || !boundedText(body.displayName)) throw new ApiError(400, 'INVALID_PLAYER_NAME');
        if (body.initialIndex !== undefined && !isManualIndexInput(body.initialIndex)) throw new ApiError(400, 'INVALID_INDEX_OBSERVATION');
        return response(200, await api.players.create(identity, id, body.displayName, body.initialIndex));
      }
      const playerId = uuid(request.params.playerId);
      if (action === 'player') {
        if (!write) return response(200, readableObservations(request, await api.players.get(identity, playerId)));
        const expected = etag(request);
        const body = await readJson(request);
        if (!isRecord(body) || !boundedText(body.displayName)) throw new ApiError(400, 'INVALID_PLAYER_NAME');
        requireObservationActors(request);
        return response(200, await api.players.rename(identity, playerId, body.displayName, expected));
      }
      if (!write) {
        return response(200, readableObservations(request, await api.players.history(identity, playerId, readCursor(request))));
      }
      const observationId = uuid(request.headers.get('Idempotency-Key'));
      const expected = etag(request);
      const body = await readJson(request);
      if (!isRecord(body) || !isHandicapIndex(body.value) || !isDateOnly(body.effectiveDate) || !boundedText(body.source, 200)) {
        throw new ApiError(400, 'INVALID_INDEX_OBSERVATION');
      }
      requireObservationActors(request);
      return response(200, await api.players.observe(identity, playerId, observationId, {
        value: body.value, effectiveDate: body.effectiveDate, source: body.source,
      }, expected));
    } catch (error) {
      const status = error instanceof ApiError || error instanceof WolfOrdersClientUpdateRequired || error instanceof DotsHighLowClientUpdateRequired || error instanceof DotsRulesV3ClientUpdateRequired ? error.status : 503;
      const code = error instanceof ApiError || error instanceof WolfOrdersClientUpdateRequired || error instanceof DotsHighLowClientUpdateRequired || error instanceof DotsRulesV3ClientUpdateRequired ? error.code : 'SERVICE_UNAVAILABLE';
      if (status >= 500) context.error('Catalog/setup API request failed', { code, action, status, invocationId: context.invocationId, ...failureDiagnostics(error) });
      else context.warn('Catalog/setup API request rejected', { code, action, status, invocationId: context.invocationId });
      return response(status, errorBody(error, code));
    }
  };
}
