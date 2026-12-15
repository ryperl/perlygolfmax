import { app } from '@azure/functions';
import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import type { AccountIdentity } from '../../../src/domain/events.js';
import { isEventRevision, isRecord, isUuid } from '../../../src/contracts/events.js';
import { requireObservationActors } from './observation-actors.js';
import { ApiError } from '../errors.js';
import { failureDiagnostics } from '../diagnostics.js';
import { readJson, response } from '../http.js';
import type { VerifyIdentity } from '../identity.js';
import type { RequestLimiter } from '../limits.js';
import { requireManager } from './courses.js';
import type { TablePlayerRemoval } from './player-removal.js';

export interface PlayerRemovalApi {
  readonly verify: VerifyIdentity;
  readonly limiter: RequestLimiter;
  readonly canManageCatalog: (identity: AccountIdentity) => boolean;
  readonly playerRemoval: TablePlayerRemoval;
}

export type PlayerRemovalAction = 'archive' | 'restore' | 'delete';

interface RemovalRequest {
  readonly playerId: string;
  readonly requestId: string;
  readonly expected: string;
  readonly body: Record<string, unknown>;
}

async function readRemovalRequest(request: HttpRequest): Promise<RemovalRequest> {
  const playerId = request.params.playerId;
  const requestId = request.headers.get('Idempotency-Key');
  if (!isUuid(playerId) || !isUuid(requestId)) throw new ApiError(400, 'INVALID_REQUEST_ID');
  const expected = request.headers.get('If-Match');
  if (!isEventRevision(expected) || expected.includes(',')) throw new ApiError(400, 'REVISION_REQUIRED');
  const body = await readJson(request);
  if (!isRecord(body)) throw new ApiError(400, 'INVALID_PLAYER_REMOVAL');
  return { playerId, requestId, expected, body };
}

/** Archive and restore take an empty body; delete takes only the exact player name. */
function readConfirmation(action: PlayerRemovalAction, body: Record<string, unknown>): string {
  const fields = Object.keys(body);
  if (action !== 'delete') {
    if (fields.length) throw new ApiError(400, 'INVALID_PLAYER_REMOVAL');
    return '';
  }
  if (fields.some((key) => key !== 'confirmation')) throw new ApiError(400, 'INVALID_PLAYER_REMOVAL');
  const confirmation = body.confirmation;
  if (typeof confirmation !== 'string' || confirmation.length > 100) {
    throw new ApiError(400, 'PLAYER_NAME_CONFIRMATION_REQUIRED');
  }
  return confirmation;
}

export function createPlayerRemovalHandler(resolve: () => PlayerRemovalApi, action: PlayerRemovalAction) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const api = resolve();
      const identity = await api.verify(request.headers.get('authorization'));
      requireManager(identity, api.canManageCatalog);
      await api.limiter.check(identity, 'catalog-write');
      if (request.method !== 'POST') return response(405, { code: 'METHOD_NOT_ALLOWED' });
      const input = await readRemovalRequest(request);
      const confirmation = readConfirmation(action, input.body);
      const removal = api.playerRemoval;
      const { playerId, expected, requestId } = input;
      // Archive and restore answer with the player's profile and current HI observation.
      if (action !== 'delete') requireObservationActors(request);
      if (action === 'archive') return response(200, await removal.archive(identity, playerId, expected, requestId));
      if (action === 'restore') return response(200, await removal.restore(identity, playerId, expected, requestId));
      return response(200, await removal.delete(identity, playerId, expected, confirmation, requestId));
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 503;
      const code = error instanceof ApiError ? error.code : 'SERVICE_UNAVAILABLE';
      const details = { code, action, status, invocationId: context.invocationId };
      if (status >= 500) context.error('Player removal failed', { ...details, ...failureDiagnostics(error) });
      else context.warn('Player removal rejected', details);
      return response(status, { code });
    }
  };
}

export function registerPlayerRemoval(resolve: () => PlayerRemovalApi): void {
  const actions: readonly PlayerRemovalAction[] = ['archive', 'restore', 'delete'];
  for (const action of actions) app.http(`player-removal-${action}`, {
    route: `organizer/players/{playerId}/${action}`, methods: ['POST'], authLevel: 'anonymous',
    handler: createPlayerRemovalHandler(resolve, action),
  });
}
