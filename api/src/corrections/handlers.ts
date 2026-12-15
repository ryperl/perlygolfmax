import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { isUuid } from '../../../src/contracts/events.js';
import { isRoundCorrectionWriteRequest } from '../../../src/contracts/round-corrections.js';
import { ApiError } from '../errors.js';
import { failureDiagnostics } from '../diagnostics.js';
import { readJson, response } from '../http.js';
import type { VerifyIdentity } from '../identity.js';
import type { RequestLimiter } from '../limits.js';
import { privateReadResponse } from '../private-transport.js';
import { readableObservations, requireObservationActors } from '../catalog/observation-actors.js';
import type { TableWorkspaceStore } from '../setup/store.js';
import { supportsGameCalculations } from '../scoring/murphy-transport.js';
import { GameCalculationsClientUpdateRequired } from '../../../src/contracts/game-calculations.js';
import { WolfOrdersClientUpdateRequired } from '../../../src/contracts/wolf-orders.js';
import { supportsWolfOrders, supportsDotsHighLow, supportsDotsRulesV3 } from '../scoring/murphy-transport.js';
import { DotsRulesV3ClientUpdateRequired } from '../../../src/contracts/dots-rules-v3.js';
import { DotsHighLowClientUpdateRequired } from '../../../src/contracts/dots-high-low-rules.js';

export interface CorrectionsApi {
  readonly verify: VerifyIdentity;
  readonly limiter: RequestLimiter;
  readonly workspace: TableWorkspaceStore;
}

function uuid(value: unknown): string {
  if (!isUuid(value)) throw new ApiError(400, 'INVALID_REQUEST_ID');
  return value;
}

export function createCorrectionsHandler(resolveApi: () => CorrectionsApi, action: 'model' | 'write') {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const gameCalculations = supportsGameCalculations(request);
      const wolfOrders = supportsWolfOrders(request);
      const dotsHighLow = supportsDotsHighLow(request);
      const dotsRulesV3 = supportsDotsRulesV3(request);
      const api = resolveApi();
      const identity = await api.verify(request.headers.get('authorization'));
      await api.limiter.check(identity, action === 'write' ? 'setup-write' : 'setup-read');
      const eventId = uuid(request.params.id);
      const roundId = uuid(request.params.roundId);
      if (request.method !== (action === 'write' ? 'PUT' : 'GET')) return response(405, { code: 'METHOD_NOT_ALLOWED' });
      if (action === 'model') {
        const model = readableObservations(request, await api.workspace.correctionModel(identity, eventId, roundId));
        return response(200, privateReadResponse(request, model));
      }
      const requestId = uuid(request.headers.get('Idempotency-Key'));
      const body = await readJson(request, 12 * 1024);
      if (!isRoundCorrectionWriteRequest(body)) throw new ApiError(400, 'INVALID_ROUND_CORRECTION');
      requireObservationActors(request);
      const value = await api.workspace.correctRound(identity, eventId, roundId, requestId, body, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3);
      return response(200, privateReadResponse(request, value));
    } catch (error) {
      const status = error instanceof ApiError || error instanceof GameCalculationsClientUpdateRequired || error instanceof WolfOrdersClientUpdateRequired || error instanceof DotsHighLowClientUpdateRequired || error instanceof DotsRulesV3ClientUpdateRequired ? error.status : 503;
      const code = error instanceof ApiError || error instanceof GameCalculationsClientUpdateRequired || error instanceof WolfOrdersClientUpdateRequired || error instanceof DotsHighLowClientUpdateRequired || error instanceof DotsRulesV3ClientUpdateRequired ? error.code : 'SERVICE_UNAVAILABLE';
      if (status >= 500) context.error('Corrections API request failed', { code, action, status, invocationId: context.invocationId, ...failureDiagnostics(error) });
      else context.warn('Corrections API request rejected', { code, action, status, invocationId: context.invocationId });
      return response(status, { code });
    }
  };
}
