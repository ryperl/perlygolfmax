import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import type { PublicScoreIdentity } from '../../../src/domain/public-access.js';
import { isEventRevision, isRecord, isUuid } from '../../../src/contracts/events.js';
import { parseScoreWriteBody } from '../scoring/handlers.js';
import { ApiError } from '../errors.js';
import { failureDiagnostics } from '../diagnostics.js';
import { readJson, response } from '../http.js';
import type { RequestLimiter } from '../limits.js';
import { privateReadResponse } from '../private-transport.js';
import type { TableWorkspaceStore } from '../setup/store.js';
import type { TableScoreStore } from '../scoring/store.js';
import type { TablePurseStore } from '../purse/store.js';
import type { TablePublicEventStore } from './store.js';
import { publicPurseSummary } from '../../../src/domain/public-purse.js';
import { publicLeaderboardSummary } from '../../../src/domain/public-leaderboard.js';
import { playerWinningsBreakdown } from '../../../src/domain/winnings-breakdown.js';
import { compactSkinsDetails, compactSkinsSummary } from '../../../src/contracts/compact-event-skins.js';
import type { TableQuickRoundStore } from '../quick-round/store.js';
import { maximumGameConfigurationBytes } from '../../../src/domain/games.js';
import { isKpSelection } from '../../../src/contracts/kp.js';
import { isRoundGameDefinitions } from '../../../src/contracts/games.js';
import { leanRoundScores, leanScoreWriteResult } from '../../../src/contracts/lean-round-scores.js';
import { murphyTransport, supportsMurphyTargets, supportsPareeTargets, supportsStringRules, supportsDotsCalls, supportsCategorySweeps, supportsChurchieNames, supportsSweepRules, supportsDotCoexistence } from '../scoring/murphy-transport.js';
import { requireHoganMurphySupport } from '../game-negotiation.js';
import { DotsCoexistenceClientUpdateRequired } from '../../../src/contracts/dot-coexistence.js';
import { SweepRulesClientUpdateRequired } from '../../../src/contracts/sweep-rules.js';
import { ChurchieNamesClientUpdateRequired } from '../../../src/contracts/churchie-names.js';
import { CategorySweepsClientUpdateRequired } from '../../../src/contracts/category-sweeps.js';
import { StringRulesClientUpdateRequired } from '../../../src/contracts/string-rules.js';
import { DotsCallsClientUpdateRequired } from '../../../src/domain/murphy-transport.js';
import { GameCalculationsClientUpdateRequired } from '../../../src/contracts/game-calculations.js';
import { WolfOrdersClientUpdateRequired, requireWolfOrdersInValue } from '../../../src/contracts/wolf-orders.js';
import { supportsWolfOrders, supportsDotsHighLow, supportsDotsRulesV3 } from '../scoring/murphy-transport.js';
import { DotsRulesV3ClientUpdateRequired, requireDotsRulesV3InValue } from '../../../src/contracts/dots-rules-v3.js';
import { DotsHighLowClientUpdateRequired, requireDotsHighLowInValue } from '../../../src/contracts/dots-high-low-rules.js';
import { PullyMurphyClientUpdateRequired } from '../../../src/contracts/pully-murphy.js';
import { supportsGameCalculations } from '../scoring/murphy-transport.js';
import type { TableGameTemplateStore } from '../game-templates/store.js';

export type PublicAction = 'events' | 'workspace' | 'scores' | 'score-hole' | 'score-game-hole' | 'event-leaderboard' | 'purse' | 'games' | 'kp';
export interface PublicApi {
  readonly quickRounds?: TableQuickRoundStore;
  /** Read-only here: the public API lists shared templates and never writes one. */
  readonly gameTemplates?: TableGameTemplateStore;
  readonly publicEvents: TablePublicEventStore;
  readonly limiter: RequestLimiter;
  readonly workspace: TableWorkspaceStore;
  readonly scores: TableScoreStore;
  readonly purse: TablePurseStore;
}

function uuid(value: unknown): string {
  if (!isUuid(value)) throw new ApiError(400, 'INVALID_REQUEST_ID');
  return value;
}

function scoreRevision(request: HttpRequest): string | null {
  const match = request.headers.get('If-Match');
  const none = request.headers.get('If-None-Match');
  if (none === null && isEventRevision(match) && !match.includes(',')) return match;
  if (match === null && none === '*') return null;
  throw new ApiError(400, 'SCORE_REVISION_REQUIRED');
}

function continuationToken(request: HttpRequest): string | undefined {
  const token = request.query.get('continuationToken');
  if (token === null) return undefined;
  if (!token || token.length > 2048 || !/^[A-Za-z0-9+/_=-]+$/.test(token)) throw new ApiError(400, 'INVALID_PAGE_CURSOR');
  try {
    const decoded: unknown = JSON.parse(Buffer.from(token, 'base64').toString('utf8'));
    if (!isRecord(decoded) || typeof decoded.nextPartitionKey !== 'string' || decoded.nextPartitionKey.length > 1024
      || decoded.nextRowKey !== undefined && (typeof decoded.nextRowKey !== 'string' || decoded.nextRowKey.length > 1024)) {
      throw new Error('Invalid cursor');
    }
  } catch { throw new ApiError(400, 'INVALID_PAGE_CURSOR'); }
  return token;
}

function isPublicWrite(action: PublicAction): boolean {
  return action === 'score-hole' || action === 'score-game-hole' || action === 'games' || action === 'kp';
}

export function createPublicHandler(resolveApi: () => PublicApi, action: PublicAction) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const negotiated = supportsMurphyTargets(request);
    const pareeTargets = supportsPareeTargets(request);
    try {
      const stringRules = supportsStringRules(request);
      const dotsCalls = supportsDotsCalls(request);
      const categorySweeps = supportsCategorySweeps(request);
      const churchieNames = supportsChurchieNames(request);
      const sweepRules = supportsSweepRules(request);
      const gameHandicaps = supportsGameHandicaps(request);
      const gameCalculations = supportsGameCalculations(request);
      const wolfOrders = supportsWolfOrders(request);
      const dotsHighLow = supportsDotsHighLow(request);
      const dotsRulesV3 = supportsDotsRulesV3(request);
      const dotCoexistence = supportsDotCoexistence(request);
      const send = (value: unknown) => response(200, murphyTransport(value, negotiated, pareeTargets, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, dotCoexistence, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3));
      const read = (value: unknown) => privateReadResponse(request, murphyTransport(value, negotiated, pareeTargets, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, dotCoexistence, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3));
      const api = resolveApi();
      if (request.method !== (isPublicWrite(action) ? 'PUT' : 'GET')) return response(405, { code: 'METHOD_NOT_ALLOWED' });
      if (action === 'events') {
        const identity = { kind: 'public-browse' as const };
        await api.limiter.check(identity, 'events-read');
        // Each extra provider page read for this response costs one more unit, as a separate request would.
        const chargeExtraPage = () => api.limiter.check(identity, 'events-read');
        return response(200, await api.publicEvents.list(identity, continuationToken(request), chargeExtraPage));
      }
      if (!isUuid(request.params.id)) throw new ApiError(404, 'PUBLIC_EVENT_NOT_AVAILABLE');
      const eventId = request.params.id;
      const identity: PublicScoreIdentity = { kind: 'public-score', eventId };
      if (action === 'games') await api.limiter.check({ kind: 'public-browse' }, 'setup-write');
      await api.limiter.check(identity, isPublicWrite(action) ? 'scores-write' : action === 'workspace' ? 'setup-read' : 'scores-read');
      if (action === 'workspace') return response(200, privateReadResponse(request, await api.workspace.get(identity, eventId)));
      const chargeRead = (units: number) => api.limiter.check(identity, 'scores-read', units);
      if (action === 'event-leaderboard') {
        const view = request.query.get('view');
        const compact = request.query.get('format') === 'compact';
        if (view === 'event-skins-details') {
          const details = await api.scores.skinsDetails(identity, eventId, chargeRead);
          return response(200, privateReadResponse(request, compact ? compactSkinsDetails(details) : details));
        }
        const value = await api.scores.leaderboard(identity, eventId, chargeRead);
        requireDotsRulesV3InValue(value, dotsRulesV3);
        requireWolfOrdersInValue(value, wolfOrders);
        requireDotsHighLowInValue(value, dotsHighLow);
        const summary = view === 'overall' || view === 'event-skins' ? publicLeaderboardSummary(value, view) : value;
        return response(200, read(compact && 'kind' in summary && summary.kind === 'event-skins' ? compactSkinsSummary(summary) : summary));
      }
      if (action === 'purse') {
        const selectedPlayer = request.query.get('view') === 'player' ? uuid(request.query.get('playerId')) : null;
        const value = await api.purse.get(identity, eventId, chargeRead);
        requireDotsRulesV3InValue(value, dotsRulesV3);
        requireWolfOrdersInValue(value, wolfOrders);
        requireDotsHighLowInValue(value, dotsHighLow);
        if (selectedPlayer) {
          const detail = playerWinningsBreakdown(value, selectedPlayer);
          if (!detail) throw new ApiError(404, 'PLAYER_NOT_FOUND');
          return response(200, privateReadResponse(request, detail));
        }
        return response(200, read(request.query.get('view') === 'summary' ? publicPurseSummary(value) : value));
      }
      const roundId = uuid(request.params.roundId);
      const lean = request.query.get('format') === 'lean';
      if (action === 'scores') {
        const round = await api.scores.get(identity, eventId, roundId);
        requireDotsRulesV3InValue(round, dotsRulesV3);
        requireWolfOrdersInValue(round, wolfOrders);
        requireDotsHighLowInValue(round, dotsHighLow);
        requireHoganMurphySupport(round);
        return response(200, lean ? privateReadResponse(request, leanRoundScores(round, negotiated, pareeTargets, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, dotCoexistence, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3)) : read(round));
      }
      if (action === 'kp') {
        // The store allows a public link only to close or reopen the saved KP.
        const requestId = uuid(request.headers.get('Idempotency-Key'));
        const expectedEtag = scoreRevision(request);
        let body = await readJson(request, maximumGameConfigurationBytes);
        if (isRecord(body) && (Object.hasOwn(body, 'privateUpload') || Object.hasOwn(body, 'privateCommit'))) {
          const received = await api.scores.receiveKp(identity, eventId, roundId, body, expectedEtag, requestId, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3);
          if (received.kind === 'part') return response(200, { privateStaged: { id: received.id, index: received.index } });
          body = received.value;
        }
        if (!isKpSelection(body)) throw new ApiError(400, 'INVALID_KP_SETUP');
        const result = await api.scores.saveKp(identity, eventId, roundId, body, expectedEtag, requestId, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3);
        if (lean) requireHoganMurphySupport(result);
        return lean ? response(200, { ...result, round: leanRoundScores(result.round, negotiated, pareeTargets, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, dotCoexistence, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3) }) : send(result);
      }
      if (action === 'games') {
        const requestId = uuid(request.headers.get('Idempotency-Key'));
        const etag = scoreRevision(request);
        const body = await readJson(request, maximumGameConfigurationBytes);
        const received = await api.scores.receiveGames(identity, eventId, roundId, body, etag, requestId, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3);
        if (received.kind === 'part') return response(200, { privateStaged: { id: received.id, index: received.index } });
        if (!isRecord(received.value) || Object.keys(received.value).length !== 1
          || !isRoundGameDefinitions(received.value.games)) throw new ApiError(400, 'INVALID_GAME_SETUP');
        const result = await api.scores.saveGames(identity, eventId, roundId, received.value.games, etag, requestId, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3);
        if (lean) requireHoganMurphySupport(result);
        return lean ? response(200, { ...result, round: leanRoundScores(result.round, negotiated, pareeTargets, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, dotCoexistence, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3) }) : send(result);
      }
      const playerId = uuid(request.params.playerId);
      const requestId = uuid(request.headers.get('Idempotency-Key'));
      const etag = scoreRevision(request);
      const hole = request.params.holeNumber;
      if (typeof hole !== 'string' || !/^(?:[1-9]|1[0-8])$/.test(hole)) throw new ApiError(400, 'INVALID_HOLE_NUMBER');
      let raw = await readJson(request, action === 'score-game-hole' ? maximumGameConfigurationBytes : undefined);
      if (action === 'score-game-hole') {
        const received = await api.scores.receiveGameScore(identity, eventId, roundId, playerId, Number(hole), raw, etag, requestId, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, dotCoexistence, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3);
        if (received.kind === 'part') return response(200, { privateStaged: { id: received.id, index: received.index } });
        raw = received.value;
      }
      const body = parseScoreWriteBody(raw);
      if (action === 'score-game-hole' && !body.score.nassau?.length && !body.score.wolf?.length
        && !body.score.dots?.length && !body.score.sixes?.length && body.score.churchy?.version !== 3) {
        throw new ApiError(400, 'INVALID_GAME_SCORE');
      }
      const result = await api.scores.write(identity, eventId, roundId, playerId, Number(hole), body.score, etag, requestId, body.inputRevision, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, dotCoexistence, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3);
      if (lean) requireHoganMurphySupport(result);
      return lean ? response(200, leanScoreWriteResult(result, negotiated, pareeTargets, stringRules, dotsCalls, categorySweeps, churchieNames, sweepRules, dotCoexistence, gameHandicaps, gameCalculations, wolfOrders, dotsHighLow, dotsRulesV3)) : send(result);
    } catch (error) {
      if (error instanceof GameCalculationsClientUpdateRequired || error instanceof PullyMurphyClientUpdateRequired || error instanceof WolfOrdersClientUpdateRequired || error instanceof DotsHighLowClientUpdateRequired || error instanceof DotsRulesV3ClientUpdateRequired) {
        context.warn('Public API request rejected', { code: error.code, status: error.status, invocationId: context.invocationId });
        return response(error.status, { code: error.code });
      }
      const status = error instanceof ApiError || error instanceof StringRulesClientUpdateRequired || error instanceof DotsCallsClientUpdateRequired || error instanceof CategorySweepsClientUpdateRequired || error instanceof ChurchieNamesClientUpdateRequired || error instanceof SweepRulesClientUpdateRequired || error instanceof DotsCoexistenceClientUpdateRequired || error instanceof GameHandicapClientUpdateRequired ? error.status : 503;
      const code = error instanceof ApiError || error instanceof StringRulesClientUpdateRequired || error instanceof DotsCallsClientUpdateRequired || error instanceof CategorySweepsClientUpdateRequired || error instanceof ChurchieNamesClientUpdateRequired || error instanceof SweepRulesClientUpdateRequired || error instanceof DotsCoexistenceClientUpdateRequired || error instanceof GameHandicapClientUpdateRequired ? error.code : 'SERVICE_UNAVAILABLE';
      if (status >= 500) context.error('Public API failed', { code, action, status, invocationId: context.invocationId, ...failureDiagnostics(error) });
      else context.warn('Public API rejected', { code, action, status, invocationId: context.invocationId });
      return response(status, { code });
    }
  };
}
import { GameHandicapClientUpdateRequired } from '../../../src/contracts/game-handicaps.js';
import { supportsGameHandicaps } from '../scoring/murphy-transport.js';
