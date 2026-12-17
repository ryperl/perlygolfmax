import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { isEventRevision, isUuid } from '../../../src/contracts/events.js';
import {
  gameTemplatesClientUpdateCode, gameTemplatesMarker, gameTemplatesVersion, isGameTemplateInput,
} from '../../../src/contracts/game-templates.js';
import { maximumGameTemplateBytes } from '../../../src/domain/game-templates.js';
import {
  containsNassauTurnPress, nassauTurnPressClientUpdateCode, nassauTurnPressMarker, nassauTurnPressVersion,
} from '../../../src/contracts/nassau-turn-press-negotiation.js';
import { failureDiagnostics } from '../diagnostics.js';
import { ApiError, errorBody } from '../errors.js';
import { readJson, response } from '../http.js';
import type { VerifyIdentity } from '../identity.js';
import type { RequestLimiter } from '../limits.js';
import type { TableGameTemplateStore } from './store.js';

export interface GameTemplateApi {
  readonly verify: VerifyIdentity;
  readonly limiter: RequestLimiter;
  readonly gameTemplates: TableGameTemplateStore;
}

/** `templates`: list and create. `template`: replace or delete one template. */
export type GameTemplateAction = 'templates' | 'template';

const methods: Readonly<Record<GameTemplateAction, readonly string[]>> = {
  templates: ['GET', 'POST'],
  template: ['PUT', 'DELETE'],
};

/** Fails closed: a missing, repeated or other marker version gets 426 before anything else happens. */
/** Template routes negotiate only `gameTemplates=1`; anything else is an older or newer client. */
export function requireMarker(request: HttpRequest): void {
  const versions = request.query.getAll(gameTemplatesMarker);
  if (versions.length !== 1 || versions[0] !== gameTemplatesVersion) throw new ApiError(426, gameTemplatesClientUpdateCode);
}

function supportsTurnPress(request: HttpRequest): boolean {
  const versions = request.query.getAll(nassauTurnPressMarker);
  return versions.length === 1 && versions[0] === nassauTurnPressVersion;
}

/**
 * Template routes run outside the round game negotiation, so they check the Nassau turn press themselves: an
 * older browser decodes Nassau settings with fixed keys and would reject a whole template list holding one.
 * It gets 426 for a template list or write with a turn-press Nassau; other template lists read as before.
 */
export function requireTemplateTurnPressSupport(request: HttpRequest, value: unknown): void {
  if (supportsTurnPress(request) || !containsNassauTurnPress(value)) return;
  throw new ApiError(426, nassauTurnPressClientUpdateCode);
}

function requestId(request: HttpRequest): string {
  const value = request.headers.get('Idempotency-Key');
  if (!isUuid(value)) throw new ApiError(400, 'INVALID_REQUEST_ID');
  return value;
}

function expectedRevision(request: HttpRequest): string {
  const value = request.headers.get('If-Match');
  if (!isEventRevision(value)) throw new ApiError(400, 'REVISION_REQUIRED');
  return value;
}

/** The event a write comes from (`?event=`), which proves an event owner's authority. Optional for managers. */
function sourceEvent(request: HttpRequest): string | undefined {
  const values = request.query.getAll('event');
  if (values.length === 0) return undefined;
  const value = values[0];
  if (values.length !== 1 || !isUuid(value)) throw new ApiError(400, 'INVALID_EVENT_ID');
  return value;
}

function templateId(request: HttpRequest): string {
  const value = request.params.templateId;
  if (!isUuid(value)) throw new ApiError(400, 'INVALID_GAME_TEMPLATE_ID');
  return value;
}

async function templateInput(request: HttpRequest) {
  const body = await readJson(request, maximumGameTemplateBytes);
  if (!isGameTemplateInput(body)) throw new ApiError(400, 'INVALID_GAME_TEMPLATE');
  requireTemplateTurnPressSupport(request, body);
  return body;
}

async function handle(api: GameTemplateApi, request: HttpRequest, action: GameTemplateAction): Promise<HttpResponseInit> {
  const identity = await api.verify(request.headers.get('authorization'));
  const write = request.method !== 'GET';
  await api.limiter.check(identity, write ? 'catalog-write' : 'catalog-read');
  if (!methods[action].includes(request.method)) return response(405, { code: 'METHOD_NOT_ALLOWED' });
  if (action === 'templates') {
    if (!write) {
      const list = await api.gameTemplates.list(identity);
      requireTemplateTurnPressSupport(request, list);
      return response(200, list);
    }
    const id = requestId(request);
    const input = await templateInput(request);
    return response(200, await api.gameTemplates.create(identity, sourceEvent(request), id, input));
  }
  const id = templateId(request);
  const retryId = requestId(request);
  const expected = expectedRevision(request);
  if (request.method === 'DELETE') {
    return response(200, await api.gameTemplates.remove(identity, sourceEvent(request), id, retryId, expected));
  }
  const input = await templateInput(request);
  return response(200, await api.gameTemplates.replace(identity, sourceEvent(request), id, retryId, expected, input));
}

export function createGameTemplateHandler(resolveApi: () => GameTemplateApi, action: GameTemplateAction) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      // An older client gets 426 before anything else, even when the API itself is not configured.
      requireMarker(request);
      return await handle(resolveApi(), request, action);
    } catch (error) {
      const known = error instanceof ApiError;
      const status = known ? error.status : 503;
      const code = known ? error.code : 'SERVICE_UNAVAILABLE';
      const fields = { code, action, status, invocationId: context.invocationId };
      if (status >= 500) context.error('Game template API request failed', { ...fields, ...failureDiagnostics(error) });
      else context.warn('Game template API request rejected', fields);
      return response(status, errorBody(error, code));
    }
  };
}
