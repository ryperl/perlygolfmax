import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { isEventRevision, isRecord, isUuid } from '../../../src/contracts/events.js';
import { maximumEventSetupBytes } from '../../../src/domain/setup.js';
import { ApiError, errorBody } from '../errors.js';
import { failureDiagnostics } from '../diagnostics.js';
import { readCursor, readJson, response } from '../http.js';
import { privateReadResponse } from '../private-transport.js';
import type { RequestLimiter } from '../limits.js';
import type { TableQuickRoundStore } from './store.js';
import type { TableGameTemplateStore } from '../game-templates/store.js';
import { requireMarker, requireTemplateTurnPressSupport } from '../game-templates/handlers.js';
import { supportsDotsHighLow, supportsDotsRulesV3, supportsWolfOrders } from '../scoring/murphy-transport.js';
import { clientSupportsAllNegotiatedGames } from '../game-negotiation.js';

export type QuickRoundAction = 'courses' | 'players' | 'create-player' | 'version' | 'create' | 'workspace' | 'archive'
  | 'game-templates' | 'fix-index';
export interface QuickRoundApi {
  readonly limiter: RequestLimiter;
  readonly quickRounds?: TableQuickRoundStore;
  readonly gameTemplates?: TableGameTemplateStore;
}

/** The templates organizers share with Quick rounds: one public read, charged to the shared browse budget. */
async function sharedTemplates(api: QuickRoundApi, request: HttpRequest): Promise<HttpResponseInit> {
  if (request.method !== 'GET') return response(405, { code: 'METHOD_NOT_ALLOWED' });
  if (!api.gameTemplates) throw new ApiError(503, 'SERVICE_NOT_CONFIGURED');
  await api.limiter.check({ kind: 'public-browse' }, 'setup-read');
  const list = await api.gameTemplates.quickRoundList();
  requireTemplateTurnPressSupport(request, list);
  return response(200, list);
}

/** An API error, or a game-rule 426 telling an older client to update, keeps its status; anything else is a 503. */
function failure(error: unknown): { readonly status: number; readonly code: string } {
  if (error instanceof ApiError) return { status: error.status, code: error.code };
  if (error instanceof Error && 'status' in error && error.status === 426 && 'code' in error
    && typeof error.code === 'string') return { status: 426, code: error.code };
  return { status: 503, code: 'SERVICE_UNAVAILABLE' };
}

/**
 * Only current browsers call the HI fix, and a started round's games, deleted-game records and empty game lists all
 * shape what a corrected round means. So instead of scanning them, require every scoring marker and refuse any older
 * client with 426 before anything is written.
 */
function requireCurrentScoringClient(request: HttpRequest): void {
  const current = clientSupportsAllNegotiatedGames() && supportsWolfOrders(request) && supportsDotsHighLow(request)
    && supportsDotsRulesV3(request);
  if (!current) throw new ApiError(426, 'QUICK_HANDICAP_FIX_CLIENT_UPDATE_REQUIRED');
}

/**
 * Anyone with the round link may fix a golfer's HI. It is charged to both the site catalog-write budget, since the
 * golfer's saved HI changes, and the round's own setup-write budget.
 */
async function fixIndex(
  store: TableQuickRoundStore, limiter: RequestLimiter, request: HttpRequest,
): Promise<HttpResponseInit> {
  if (request.method !== 'POST') return response(405, { code: 'METHOD_NOT_ALLOWED' });
  const id = request.params.id;
  if (!isUuid(id)) throw new ApiError(400, 'INVALID_REQUEST_ID');
  await limiter.check({ kind: 'public-browse' }, 'catalog-write');
  await limiter.check({ kind: 'public-score', eventId: id }, 'setup-write');
  const requestId = request.headers.get('Idempotency-Key');
  const etag = request.headers.get('If-Match');
  if (!isUuid(requestId)) throw new ApiError(400, 'INVALID_REQUEST_ID');
  if (!isEventRevision(etag) || etag.includes(',')) throw new ApiError(400, 'EVENT_REVISION_REQUIRED');
  requireCurrentScoringClient(request);
  const body = await readJson(request);
  return response(200, await store.fixIndex(id, request.params.playerId ?? '', requestId, etag, body));
}

export function createQuickRoundHandler(resolve: () => QuickRoundApi, action: QuickRoundAction) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      // An older client gets 426 before the API is resolved, as on the organizer template routes.
      if (action === 'game-templates') requireMarker(request);
      const api = resolve();
      if (action === 'game-templates') return await sharedTemplates(api, request);
      const { limiter, quickRounds: store } = api;
      if (!store) throw new ApiError(503, 'SERVICE_NOT_CONFIGURED');
      if (action === 'create-player') {
        if (request.method !== 'POST') return response(405, { code: 'METHOD_NOT_ALLOWED' });
        await limiter.check({ kind: 'public-browse' }, 'catalog-write');
        const requestId = request.headers.get('Idempotency-Key');
        if (!isUuid(requestId) || request.headers.get('If-Match') !== null
          || request.headers.get('If-None-Match') !== null) throw new ApiError(400, 'INVALID_REQUEST_ID');
        return response(200, await store.createPlayer(requestId, await readJson(request)));
      }
      if (action === 'fix-index') return await fixIndex(store, limiter, request);
      const writing = action === 'create' || action === 'archive' || action === 'workspace' && request.method === 'PUT';
      if (request.method !== (writing ? 'PUT' : 'GET')) return response(405, { code: 'METHOD_NOT_ALLOWED' });
      await limiter.check({ kind: 'public-browse' }, action === 'archive' ? 'events-manage'
        : writing ? action === 'create' ? 'events-create' : 'setup-write' : 'setup-read');
      if (action === 'courses') return response(200, await store.courses(readCursor(request)));
      if (action === 'players') {
        const offerFix = request.query.getAll('quickHandicapFix').join(',') === '1';
        return response(200, await store.players(readCursor(request), offerFix));
      }
      if (action === 'version') return response(200, privateReadResponse(request,
        await store.version(request.params.courseId ?? '', request.params.versionId ?? '')));
      const id = request.params.id;
      if (!isUuid(id)) throw new ApiError(400, 'INVALID_REQUEST_ID');
      await limiter.check({ kind: 'public-score', eventId: id }, action === 'archive' ? 'events-manage' : writing ? 'setup-write' : 'setup-read');
      if (!writing) return response(200, privateReadResponse(request, await store.load(id)));
      const requestId = request.headers.get('Idempotency-Key');
      if (!isUuid(requestId) || action === 'create' && requestId !== id) throw new ApiError(400, 'INVALID_REQUEST_ID');
      const match = request.headers.get('If-Match');
      const none = request.headers.get('If-None-Match');
      if (action === 'create' ? match !== null || none !== '*' : !isEventRevision(match) || match.includes(',') || none !== null) {
        throw new ApiError(400, 'EVENT_REVISION_REQUIRED');
      }
      if (action === 'archive') {
        const body = await readJson(request);
        if (!isRecord(body) || Object.keys(body).length) throw new ApiError(400, 'INVALID_ARCHIVE_REQUEST');
        return response(200, await store.archive(id, match ?? '', requestId));
      }
      const body = await store.receive(id, match, requestId, await readJson(request, maximumEventSetupBytes));
      if (body.kind === 'part') return response(200, { privateStaged: { id: body.id, index: body.index } });
      const value = action === 'create' ? await store.create(id, body.value) : await store.save(id, match ?? '', requestId, body.value);
      return response(200, { eventId: value.event.id, requestId, workspaceEtag: value.etag });
    } catch (error) {
      const { status, code } = failure(error);
      if (status >= 500) context.error('Quick round API failed', { code, action, status, invocationId: context.invocationId, ...failureDiagnostics(error) });
      else context.warn('Quick round API rejected', { code, action, status, invocationId: context.invocationId });
      return response(status, errorBody(error, code));
    }
  };
}
