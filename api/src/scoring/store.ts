import type { TableClient, TransactionAction } from '@azure/data-tables';
import { linkedNassauGame, nassauDotsContexts } from '../../../src/domain/nassau-dots.js';
import { linkedNinesGame, linkedSixesGame, ninesDotsContexts, sixesDotsContexts } from '../../../src/domain/linked-dots.js';
import type { DotHoleContext } from '../../../src/domain/dot-context.js';
import { clientSupportsAllNegotiatedGames, clientSupportsGameRemoval, clientSupportsGameSettings, clientSupportsGameSides,
  clientSupportsNassauStakes, clientSupportsNines, clientSupportsSixes, requireGameRemovalClient, requireGameSettingsSupport,
  requireGameSidesSupport, requireGameSupport, clientSupportsWolfOrderChanges, requireWolfOrderChangesSupport,
  clientSupportsSixesOrderChanges, requireSixesOrderChangesSupport, clientSupportsRotationOrderChanges,
  requireRotationOrderChangesSupport, clientSupportsNassauTurnPress, requireNassauTurnPressSupport,
  requireNassauDotsSupport, clientSupportsHoganMurphy, requireHoganMurphySupport,
  clientSupportsWolfDecline, requireWolfDeclineSupport }
  from '../game-negotiation.js';
import type { PublicScoreIdentity } from '../../../src/domain/public-access.js';
import type { AccountIdentity } from '../../../src/domain/events.js';
import type { ScoreActor } from '../../../src/domain/test-access.js';
import type { EventWorkspace, OverallCompetition, RoundPlayerSnapshot, RoundSnapshot } from '../../../src/domain/setup.js';
import type { GameWriteResult, HoleScore, RoundScores, Scorecard, ScoreChange, ScoreHistoryPage, ScoreWriteResult } from '../../../src/domain/scoring.js';
import { createHash } from 'node:crypto';
import { retainMurphyTargets } from './murphy-write.js';
import type { GameChange, GameConfiguration, RoundGameDefinition, RoundGameResult } from '../../../src/domain/games.js';
import type { DotsGameDefinition } from '../../../src/domain/dots.js';
import { gameTeamsMatchRoster, isStablefordGame, sameGameDefinitions, roundGameKinds } from '../../../src/domain/games.js';
import { changeAllowedAfterScoring, changesEarnedWolfOrder, changesSixesOrder, changesHandicap, changesMatchSides, hasEditableHandicapAfterScoring,
  identicalGameDefinitions } from '../../../src/domain/game-money.js';
import { maximumPrivateWriteBytes } from '../../../src/contracts/private-values.js';
import { calculateGameResults } from '../../../src/domain/stableford.js';
import { isGameChange, isRoundGameDefinitions } from '../../../src/contracts/games.js';
import { isEventRevision, isRecord, isUuid } from '../../../src/contracts/events.js';
import { isHoleScore, isScorecard, isScoreChange } from '../../../src/contracts/scoring.js';
import { preserveScoreExtras, sameHoleScore, sameScoreActor, scoreActor } from '../../../src/domain/scoring.js';
import { canonical, decode, isConflict, optionalRow, page, revision } from '../catalog/entities.js';
import { ApiError } from '../errors.js';
import type { TableWorkspaceStore } from '../setup/store.js';
import { scoringLock } from './lock.js';
import { calculateEventSkins, calculateEventSkinsDetails } from '../../../src/domain/event-skins.js';
import type { EventSkinsConfiguration } from '../../../src/domain/event-skins.js';
import type { ScoringLock, StoredScoringLock } from './lock.js';
import { configuredGameRounds, gameChangeKey, gameConfigurationContent, gameConfigurationKey, readGameConfiguration } from './games.js';
import type { EventLeaderboardView } from '../../../src/domain/event-leaderboard.js';
import { calculateEventStandings } from '../../../src/domain/event-leaderboard.js';
import { privateContent, stagePrivateContent } from '../private-values.js';
import { isReservedPrivateUpload, isStagedPrivateWrite, receivePrivateWrite } from '../private-transport.js';
import { assertEventAccessUnchanged, readEventAccess } from '../event-access.js';
import type { EventAccess } from '../event-access.js';
import { publishedCourseHandicaps, publishedPlayingHandicaps } from '../../../src/domain/playing-handicaps.js';
import { activeTesterLink, testerLinkKey } from '../test-access/authority.js';
import { churchieSpecialsMatchGame, countedChurchieSpecials, keepsUncountedChurchieClaims, sameChurchieSpecials, churchyV3Records,
  churchyV3RecordsMatchGame } from '../../../src/domain/churchie.js';
import type { KpSelection, KpWriteResult } from '../../../src/domain/kp.js';
import { calculateKp, calculateKpPayout, canReplaceStaleKp, isKpEntriesToggle, kpContext, sameKpEntry } from '../../../src/domain/kp.js';
import { isKpSelection } from '../../../src/contracts/kp.js';
import { configuredKpRounds, readKpPot } from './kp.js';
import { GameDeclarationConflictError, dotsRecordsFor, gameAnchorPlayerId, nassauRecordsFor, sameDotsRecords, sameNassauRecords,
  sameWolfRecords, scoreMatchesIntent, wolfRecordsFor } from '../../../src/domain/game-declarations.js';
import { expectedNassauSidesVersion, hasCurrentNassauPress, nassauConfigurationIssues, validateNassauManualPress,
  validateNassauTurnPress } from '../../../src/domain/nassau.js';
import type { NassauHoleRecord, NassauTurnPress, PressMatchGameDefinition } from '../../../src/domain/nassau.js';
import { nassauRecordsMatchGame } from '../../../src/contracts/nassau.js';
import { isEarlierOrderChoice, wolfForHole, wolfGroupMatchesRound, wolfOrder, wolfOrderProblem, wolfOrderVersion }
  from '../../../src/domain/wolf.js';
import { namesInvalidPartner } from '../../../src/domain/wolf.js';
import type { WolfGameDefinition, WolfHoleRecord } from '../../../src/domain/wolf.js';
import { ninesGroupMatches } from '../../../src/domain/nines.js';
import { sixesGroupMatches, sixesOrderProblem } from '../../../src/domain/sixes.js';
import type { SixesGameDefinition } from '../../../src/domain/sixes.js';
import { sameOrderHistory } from '../../../src/domain/order-history.js';
import { changesRotationOrder, hasRotationOrder, rotationOrderProblem } from '../../../src/domain/rotation-order.js';
import type { RotationOrderGame } from '../../../src/domain/rotation-order.js';
import type { OrderChangeProblem } from '../../../src/domain/order-history.js';
import { applySixesWrite } from './sixes-write.js';
import { requireWolfOrders, requireWolfOrdersInValue } from '../../../src/contracts/wolf-orders.js';
import { requireDotsHighLow, requireDotsHighLowInValue } from '../../../src/contracts/dots-high-low-rules.js';
import { requireDotsRulesV3, requireDotsRulesV3InValue } from '../../../src/contracts/dots-rules-v3.js';
import { dotsDefinitionMatchesRound, dotsRecordsMatchGame } from '../../../src/contracts/dots.js';
import { countedDotsRecord, dotsAutomaticWriteConflicts, dotsCoexistenceWriteConflicts, dotsDeclarationIssues, dotsDeclarationWriteIssues,
  dotsFirstPlayedHole, dotsSpecialCatalog, keepsUncountedDotsClaims } from '../../../src/domain/dots.js';
import { specialsChangeRestoresConflict } from '../../../src/domain/scored-claims.js';
import { DotsCoexistenceClientUpdateRequired } from '../../../src/contracts/dot-coexistence.js';
import { dotRound, definitionCards, validateInternalGameChanges } from './internal-games.js';
import { buildDotAwardAudit } from './dot-audit.js';
import { requireStringRules } from './string-rules.js';
import { requireCategorySweeps } from './category-sweeps.js';
import { hasCategorySweeps } from '../../../src/contracts/category-sweeps.js';
import { hasCustomChurchieName, requireChurchieNames } from '../../../src/contracts/churchie-names.js';
import { hasIndependentSweep, requireSweepRules, requireSweepRulesInValue } from '../../../src/contracts/sweep-rules.js';
import { GameHandicapClientUpdateRequired, requireGameHandicapRules, requireGameHandicapRulesInValue } from '../../../src/contracts/game-handicaps.js';
import { requireGameCalculations } from '../../../src/contracts/game-calculations.js';
import { requirePullyMurphyTargets } from '../../../src/contracts/pully-murphy.js';
import { skinsCarryCircuit } from '../../../src/domain/round-navigation.js';
import { changesSkinsCarryRules } from '../../../src/domain/games.js';
import { DotsCallsClientUpdateRequired, murphyRoundScores, requireLegacyDotsCalls } from '../../../src/domain/murphy-transport.js';
import { groupStartingHole } from '../../../src/domain/round-navigation.js';
import { calculateInternalSettlements } from '../../../src/domain/internal-games.js';
import { calculateRoundDifferentials } from '../../../src/domain/round-differential.js';

function withoutMatchDeclarations(score: HoleScore): HoleScore {
  const raw: HoleScore = score.kind === 'strokes' ? { kind: score.kind, strokes: score.strokes }
    : score.kind === 'picked-up' ? { kind: score.kind, ...(score.reportedStrokes !== undefined ? { reportedStrokes: score.reportedStrokes } : {}) }
      : { kind: score.kind };
  return { ...raw, ...(score.churchy && !('version' in score.churchy) ? { churchy: score.churchy } : {}),
    ...(score.kp !== undefined ? { kp: score.kp } : {}) };
}

function matchesScoreIntent(saved: HoleScore, intent: HoleScore): boolean {
  if (!scoreMatchesIntent(saved, intent)) return false;
  return sameHoleScore(saved, preserveScoreExtras(intent, saved));
}

function cardKey(roundId: string, playerId: string): string {
  return `score-card:${roundId}:${playerId}`;
}
function roundKpContext(round: RoundSnapshot): string {
  return kpContext(round.teeProfile.holes, round.players.map((player) => player.playerId),
    kpCaptureIdentity(round));
}
function hasDotsCallPolicy(cards: readonly Scorecard[]): boolean {
  return cards.some((card) => card.holes.some((hole) => hole.score.dots?.some((record) =>
    record.players.some((player) => player.calls.some((call) =>
      call.murphyTarget !== undefined || call.pareeTarget !== undefined || call.murphyPresses !== undefined)))));
}
const kpCaptureIdentity = (round: RoundSnapshot) => `${round.id}:${round.courseId}:${round.courseVersionId}:${String(round.teeProfile.id)}`;

type StoredCard = Omit<Scorecard, 'etag'>;

function isStoredCard(value: unknown): value is StoredCard {
  return isRecord(value) && !('etag' in value) && isScorecard({ ...value, etag: 'validation-only' });
}

function projectChange(change: ScoreChange, includeAudit = true): ScoreChange {
  return {
    id: change.id, eventId: change.eventId, roundId: change.roundId, playerId: change.playerId,
    holeNumber: change.holeNumber, before: change.before, after: change.after, expectedEtag: change.expectedEtag,
    recordedAt: change.recordedAt, ...(change.expectedInputRevision ? { expectedInputRevision: change.expectedInputRevision } : {}),
    ...(includeAudit && change.dotAwardAudit ? { dotAwardAudit: change.dotAwardAudit } : {}),
    recordedBy: scoreActor(change.recordedBy),
  };
}

/**
 * The sides a linked Dots declaration is checked against: Wolf's saved pairs (unchanged); for
 * Nines, every golfer alone; for Sixes, the current partners from the saved order on these cards; for a
 * Nassau, its current sides. Unlinked Dots needs none.
 */
function linkedDotsWriteContexts(game: DotsGameDefinition, games: readonly RoundGameDefinition[],
  results: readonly RoundGameResult[], round: RoundSnapshot, cards: readonly Scorecard[]): readonly DotHoleContext[] {
  if (game.mode !== 'linked') return [];
  const layoutNumbers = round.teeProfile.holes.map((hole) => hole.number);
  const nines = linkedNinesGame(game, games, round.groups);
  if (nines) return ninesDotsContexts(nines, layoutNumbers);
  const sixes = linkedSixesGame(game, games, round.groups);
  if (sixes) return sixesDotsContexts(sixes, { layoutNumbers, groups: round.groups, cards });
  const nassau = linkedNassauGame(game, games, round.groups);
  if (nassau) return nassauDotsContexts(nassau, layoutNumbers);
  return results.find((result) => result.gameId === game.linkedGameId)?.wolf?.contexts ?? [];
}

/**
 * The revision published with a round's games. Legacy testers whose filtered view is empty keep seeing
 * none, as before. Everyone else sees the saved revision, even after every game was deleted, because
 * the next save must build on it.
 */
function projectedGamesEtag(etag: string | null, visible: readonly RoundGameDefinition[], testerView: boolean): string | null {
  if (testerView && visible.length === 0) return null;
  return etag;
}

/** The game a round contributes to the overall Stableford competition, if one is selected. */
function overallStablefordBinding(competition: OverallCompetition | undefined, roundId: string) {
  if (competition?.kind !== 'stableford') return undefined;
  return competition.roundGames.find((binding) => binding.roundId === roundId);
}

/** Game kinds a legacy tester link never sees, so their negotiation never blocks a tester's raw score. */
const testerHiddenKinds: readonly string[] = ['nines', 'sixes', 'dots', 'nassau', 'match-play', 'wolf'];

/**
 * True when a Wolf declaration is made under the game's current order: a choice carries the current order
 * version, and a first-tee order is chosen only while the order never changed after scoring.
 */
function madeUnderCurrentOrder(game: WolfGameDefinition, record: WolfHoleRecord): boolean {
  const version = wolfOrderVersion(game);
  if (version > 0 && (record.order !== undefined || record.choice.mode === 'order')) return false;
  if (record.choice.mode === 'order') return true;
  return (record.choice.orderVersion ?? 0) === version;
}

/**
 * Checks a turn press sent with a hole write. A receipt already saved is kept as it is, so a resend or retry
 * passes; a new one must fit the saved first nine, which the server replays instead of trusting the client.
 */
function requireNewTurnPressValid(game: PressMatchGameDefinition, round: RoundSnapshot, cards: readonly Scorecard[],
  records: readonly NassauHoleRecord[], press: NassauTurnPress): void {
  const saved = records.flatMap((record) => record.turnPresses ?? []).find((entry) => entry.id === press.id);
  if (saved) {
    if (canonical(saved) !== canonical(press)) throw new ApiError(409, 'NASSAU_TURN_PRESS_CONFLICT');
    return;
  }
  const validation = validateNassauTurnPress(game, round, cards, records, press);
  if (validation.valid) return;
  // A match presses at the turn once; anything else no longer fits the saved scores.
  if (validation.reason === 'ineligible-or-stale') throw new ApiError(409, 'NASSAU_TURN_PRESS_CHANGED');
  throw new ApiError(409, 'NASSAU_TURN_PRESS_CONFLICT');
}

/** A game whose partner order may change after scoring: earned Wolf, Sixes, rotating Dots or Churchie version 3. */
type OrderedDefinition = WolfGameDefinition | SixesGameDefinition | RotationOrderGame;

function isOrderedDefinition(game: RoundGameDefinition): game is OrderedDefinition {
  return game.kind === 'wolf' || game.kind === 'sixes' || hasRotationOrder(game);
}

/** The API error code for an order problem of a partner-order game, such as `WOLF_ORDER_PENDING`. */
function orderErrorCode(kind: OrderedDefinition['kind'], problem: OrderChangeProblem): string {
  const game = kind.toUpperCase();
  if (problem === 'order-pending') return `${game}_ORDER_PENDING`;
  return `INVALID_${game}_ORDER_HISTORY`;
}

/**
 * Refuses a Nassau or Match Play game saved with the wrong `sidesVersion`. It must stay as saved, and go up by
 * one exactly when the sides change after scoring, so decisions and presses for earlier sides are never reused.
 */
function requireExpectedSidesVersion(previous: RoundGameDefinition | undefined, game: RoundGameDefinition,
  scoringStarted: boolean): void {
  if (game.kind !== 'nassau' && game.kind !== 'match-play') return;
  const samePressMatch = previous?.kind === 'nassau' || previous?.kind === 'match-play';
  const expected = previous && samePressMatch ? expectedNassauSidesVersion(previous, game, scoringStarted) : undefined;
  if (game.sidesVersion !== expected) throw new ApiError(400, 'INVALID_MATCH_SIDES_VERSION');
}

function isPublicKpActor(identity: AccountIdentity | PublicScoreIdentity): identity is PublicScoreIdentity {
  return 'kind' in identity;
}

/** KP receipts record who changed KP: the organizer account, or the public event link that has no identity. */
function kpActor(identity: AccountIdentity | PublicScoreIdentity) {
  if (isPublicKpActor(identity)) return { kind: 'public-score' as const, eventId: identity.eventId };
  return { tenantId: identity.tenantId, objectId: identity.objectId };
}

export class TableScoreStore {
  constructor(private readonly table: TableClient, private readonly workspace: TableWorkspaceStore,
    private readonly churchieEnabled: () => boolean = () => true) {}

  private async requireDotsCalls(eventId: string, state: Awaited<ReturnType<TableScoreStore['snapshot']>>, supported: boolean): Promise<void> {
    if (supported || state.testerLink || !state.games?.games.some((game) => game.kind === 'dots')) return;
    const cards = await this.cards(eventId, state.round, state.lock);
    if (!hasDotsCallPolicy(cards)) return;
    requireLegacyDotsCalls(cards.flatMap((card) => card.holes.map((hole) => hole.score)));
    murphyRoundScores(await this.projection(state.workspace, state.round, cards, state, state.games), true, true, false);
  }

private async kpProjection(eventId: string, roundId: string, configured: unknown) {
  const row = await optionalRow(this.table, eventId, `round-kp:${roundId}`);
  if (Boolean(row) !== configuredKpRounds(configured).includes(roundId)) throw new ApiError(503, 'INVALID_STORED_KP');
  return row ? { kp: { ...decode(await privateContent(this.table, eventId, `round-kp:${roundId}`, row.content), isKpSelection), etag: revision(row) } } : {};
}

async receiveKp(identity: AccountIdentity | PublicScoreIdentity, eventId: string, roundId: string, body: unknown, expected: string | null, requestId: string, stringRules = true, dotsCalls = true, categorySweeps = true, churchieNames = true, sweepRules = true, gameHandicaps = true, gameCalculations = true, wolfOrders = true, dotsHighLow = true, dotsRulesV3 = true) {
  await this.requireCalculationWriter(identity, eventId, roundId, gameCalculations);
  const state = await this.snapshot(identity, eventId, roundId, !isPublicKpActor(identity));
  requireWolfOrders(state.games?.games ?? [], wolfOrders);
  requireWolfOrdersInValue(body, wolfOrders);
  requireDotsRulesV3(state.games?.games ?? [], dotsRulesV3);
  requireGameSupport(state.games?.games ?? []);
  requireDotsHighLow(state.games?.games ?? [], dotsHighLow);
  requireDotsRulesV3InValue(body, dotsRulesV3);
  requireDotsHighLowInValue(body, dotsHighLow);
  if (state.summary.status !== 'active') throw new ApiError(409, 'EVENT_ARCHIVED');
  await this.requireScoredEditSupport(eventId, state);
  requireStringRules(state.games?.games ?? [], stringRules);
  requireCategorySweeps(state.games?.games ?? [], categorySweeps);
  requireChurchieNames(state.games?.games ?? [], churchieNames);
  requireSweepRules(state.games?.games ?? [], sweepRules);
  requireGameHandicapRules(state.games?.games ?? [], gameHandicaps);
  await this.requireDotsCalls(eventId, state, dotsCalls);
  if (isPublicKpActor(identity)) {
    await this.requirePublicKpToggleTarget(identity, eventId, roundId, state.event.kpRoundIds, expected, requestId, body);
  }
  return receivePrivateWrite(this.table, identity, eventId, `round-kp:${roundId}`, expected, requestId, body);
}

/**
 * A public link may only close or reopen KP that is already set up, so it never stages parts for setup it cannot
 * save. New parts must also target the current saved KP, the same precondition saveKp checks. A retry after a
 * committed change cannot meet that check, because its own change moved the revision, so it may pass only with the
 * exact upload already reserved for this round, actor, precondition and request: that stores nothing new, and
 * saveKp's replay then verifies the receipt. A plain retry body stores nothing and goes straight to that replay.
 */
private async requirePublicKpToggleTarget(identity: PublicScoreIdentity, eventId: string, roundId: string,
  configured: unknown, expected: string | null, requestId: string, body: unknown) {
  const committed = await optionalRow(this.table, eventId, `kp-change:${requestId}`);
  if (committed && await this.isPublicKpReplay(identity, eventId, roundId, expected, requestId, body)) return;
  const saved = await this.kpProjection(eventId, roundId, configured);
  if (!saved.kp || expected === null) throw new ApiError(403, 'KP_OWNER_REQUIRED');
  if (saved.kp.etag !== expected) throw new ApiError(409, 'KP_CHANGED');
}

private async isPublicKpReplay(identity: PublicScoreIdentity, eventId: string, roundId: string, expected: string | null,
  requestId: string, body: unknown): Promise<boolean> {
  if (!isStagedPrivateWrite(body)) return true;
  return isReservedPrivateUpload(this.table, identity, eventId, `round-kp:${roundId}`, expected, requestId, body);
}

async saveKp(identity: AccountIdentity | PublicScoreIdentity, eventId: string, roundId: string, selection: KpSelection,
  expectedEtag: string | null, requestId: string, stringRules = true, dotsCalls = true, categorySweeps = true, churchieNames = true, sweepRules = true, gameHandicaps = true, gameCalculations = true, wolfOrders = true, dotsHighLow = true, dotsRulesV3 = true): Promise<KpWriteResult> {
  await this.requireCalculationWriter(identity, eventId, roundId, gameCalculations);
  if (!isUuid(requestId) || !isKpSelection(selection)
    || expectedEtag !== null && !isEventRevision(expectedEtag)) throw new ApiError(400, 'INVALID_KP_SETUP');
  const publicActor = isPublicKpActor(identity);
  const state = await this.snapshot(identity, eventId, roundId, !publicActor);
  requireWolfOrders(state.games?.games ?? [], wolfOrders);
  requireDotsRulesV3(state.games?.games ?? [], dotsRulesV3);
  requireGameSupport(state.games?.games ?? []);
  requireDotsHighLow(state.games?.games ?? [], dotsHighLow);
  await this.requireScoredEditSupport(eventId, state);
  requireStringRules(state.games?.games ?? [], stringRules);
  requireCategorySweeps(state.games?.games ?? [], categorySweeps);
  requireChurchieNames(state.games?.games ?? [], churchieNames);
  requireSweepRules(state.games?.games ?? [], sweepRules);
  requireGameHandicapRules(state.games?.games ?? [], gameHandicaps);
  await this.requireDotsCalls(eventId, state, dotsCalls);
  // A public link has no scoring grant row; the event revision below still guards the write.
  const grant = publicActor ? null : this.writer(state);
  if (state.summary.status !== 'active') throw new ApiError(409, 'EVENT_ARCHIVED');
  const receiptKey = `kp-change:${requestId}`;
  const actor = kpActor(identity);
  const request = canonical({ roundId, selection, expectedEtag, actor });
  const replay = async () => {
    const receipt = await optionalRow(this.table, eventId, receiptKey);
    if (!receipt) return undefined;
    const stored = decode(await privateContent(this.table, eventId, receiptKey, receipt.content), isRecord);
    if (stored.request !== request) throw new ApiError(409, 'KP_REQUEST_CONFLICT');
    return { round: await this.get(identity, eventId, roundId), requestId, expectedEtag, selection };
  };
  const previous = await replay();
  if (previous) return previous;
  const row = await optionalRow(this.table, eventId, `round-kp:${roundId}`);
  const configuredRounds = configuredKpRounds(state.event.kpRoundIds);
  if (Boolean(row) !== configuredRounds.includes(roundId)) throw new ApiError(503, 'INVALID_STORED_KP');
  const before = row ? decode(await privateContent(this.table, eventId, `round-kp:${roundId}`, row.content), isKpSelection) : null;
  if ((row ? revision(row) : null) !== expectedEtag) throw new ApiError(409, 'KP_CHANGED');
  if (publicActor && !isKpEntriesToggle(before, selection)) throw new ApiError(403, 'KP_OWNER_REQUIRED');
  if (!state.round.teeProfile.holes.some((hole) => hole.par === 3)
    || selection.context !== roundKpContext(state.round)) {
    throw new ApiError(409, 'KP_CONTEXT_CHANGED');
  }
  const cards = await this.cards(eventId, state.round, state.lock);
  // Never rebind measurements to a changed saved layout or roster. A stale KP that never collected an
  // entry or tie decision has nothing to rebind, so the owner may set it up again for the saved course.
  if (before && before.context !== selection.context && !canReplaceStaleKp(before, cards)) {
    throw new ApiError(409, 'KP_CONTEXT_CHANGED');
  }
  const result = calculateKp({ layout: state.round.teeProfile.holes, cards, kpCaptureIdentity: kpCaptureIdentity(state.round), kp: { ...selection, etag: 'validation' } });
  const pot = await readKpPot(this.table, eventId, roundId, state.event.purseConfigured);
  const payout = pot ? calculateKpPayout({ layout: state.round.teeProfile.holes, cards, kpCaptureIdentity: kpCaptureIdentity(state.round),
    kp: { ...selection, status: 'closed', etag: 'validation' } }, pot.amountMinor) : null;
  if (selection.decisions.some((decision) => {
    const hole = result.holes.find((entry) => entry.number === decision.holeNumber);
    return !hole || hole.closestPlayerIds.length < 2 || hole.proof !== decision.proof
      || decision.holeAmountMinor !== payout?.holes.find((entry) => entry.number === hole.number)?.amountMinor
      || decision.playerIds.some((id) => !hole.closestPlayerIds.includes(id))
      || decision.kind === 'split' && decision.playerIds.length !== hole.closestPlayerIds.length
      || decision.kind === 'winner' && decision.extraCentPlayerIds.length > 0
      || decision.extraCentPlayerIds.some((id) => !decision.playerIds.includes(id))
      || decision.extraCentPlayerIds.length !== decision.holeAmountMinor % decision.playerIds.length;
  })) throw new ApiError(409, 'KP_DECISION_CHANGED');
  const entity = { partitionKey: eventId, rowKey: `round-kp:${roundId}`,
    content: await stagePrivateContent(this.table, eventId, `round-kp:${roundId}`, identity, canonical(selection)) };
  const recordedAt = new Date().toISOString();
  const receiptContent = await stagePrivateContent(this.table, eventId, receiptKey, identity,
    canonical({ request, before, after: selection, recordedAt, recordedBy: actor, requestId }));
  try {
    await this.table.submitTransaction([
      ['update', { partitionKey: eventId, rowKey: 'event', kpUpdatedAt: recordedAt,
        kpRoundIds: canonical(configuredRounds.includes(roundId) ? configuredRounds : [...configuredRounds, roundId]) }, 'Merge', { etag: state.summary.etag }],
      ...(grant && !isPublicKpActor(identity) ? [[
        'update', { partitionKey: eventId, rowKey: `member:${identity.objectId}`, ...actor, role: 'owner' },
        'Merge', { etag: grant.etag },
      ] satisfies TransactionAction] : []),
      row ? ['update', entity, 'Replace', { etag: revision(row) }] : ['create', entity],
      ['create', { partitionKey: eventId, rowKey: receiptKey, content: receiptContent }],
    ]);
  } catch (error) {
    const committed = await replay();
    if (committed) return committed;
    if (isConflict(error)) throw new ApiError(409, 'KP_CHANGED');
    throw error;
  }
  return { round: await this.get(identity, eventId, roundId), requestId, expectedEtag, selection };
}

  private async access(identity: ScoreActor, eventId: string, ownerOnly = false) {
    if (!isUuid(eventId)) throw new ApiError(400, 'INVALID_REQUEST_ID');
    const access = await readEventAccess(this.table, identity, eventId);
    if (access.summary.role !== 'owner' && (ownerOnly || !access.admittedPlayer && !access.testerLink && !access.publicAccess)) throw new ApiError(403, 'SCORES_OWNER_REQUIRED');
    return { ...access, gameRoundIds: configuredGameRounds(access.event.gameRoundIds) };
  }

  private async snapshot(identity: ScoreActor, eventId: string, roundId: string, ownerOnly = false) {
    if (!isUuid(roundId)) throw new ApiError(400, 'INVALID_REQUEST_ID');
    const access = await this.access(identity, eventId, ownerOnly);
    const workspace = await this.workspace.getForScoring(identity, eventId);
    if (access.summary.etag !== workspace.etag) throw new ApiError(409, 'EVENT_CHANGED');
    const round = workspace.rounds.find((entry) => entry.id === roundId);
    if (!round) throw new ApiError(404, 'ROUND_NOT_FOUND');
    if (access.gameRoundIds.some((id) => !workspace.rounds.some((entry) => entry.id === id))) throw new ApiError(503, 'INVALID_STORED_GAMES');
    if (configuredKpRounds(access.event.kpRoundIds).some((id) => !workspace.rounds.some((entry) => entry.id === id))) throw new ApiError(503, 'INVALID_STORED_KP');
    const lock = await scoringLock(this.table, eventId, roundId);
    if ((round.scoringStarted === true) !== (lock !== undefined)) throw new ApiError(409, 'EVENT_CHANGED');
    const games = await readGameConfiguration(this.table, eventId, roundId, access.gameRoundIds);
    return { ...access, workspace, round, lock, games };
  }

  private async unchanged(identity: ScoreActor, eventId: string, before: EventAccess): Promise<void> {
    await assertEventAccessUnchanged(this.table, identity, eventId, before);
  }

  /**
   * Older browsers reject a round that a later change has made them read differently: a Nassau or Match
   * Play press repriced by a stake change, a saved claim for a special switched off, or scorecard records
   * of a deleted game (or no games left at all). They are refused before anything is saved, not only on
   * the reply. Clients sending `nassauStakes=1`, `gameSettings=1` and `gameRemoval=1` skip the extra
   * scorecard read, as do legacy testers (their projections omit match ledgers and versioned declarations).
   * The scorecards are read at most once.
   */
  private async requireScoredEditSupport(eventId: string,
    state: Awaited<ReturnType<TableScoreStore['snapshot']>>, cards?: readonly Scorecard[],
    proposed: readonly RoundGameDefinition[] = []): Promise<void> {
    // Proposed games count too: the first change on a round with a press or a saved claim must be refused as well.
    const games = [...state.games?.games ?? [], ...proposed];
    // Changed sides and Wolf orders live in the game definitions, so no scorecards are needed for them.
    // Tester projections omit Nassau and Wolf.
    if (!state.testerLink) {
      requireGameSidesSupport(games);
      requireWolfOrderChangesSupport(games);
      requireSixesOrderChangesSupport(games);
      requireNassauTurnPressSupport(games);
      requireNassauDotsSupport(games);
    }
    // Testers may see Churchie, so a changed Dots or Churchie order is checked for every client.
    requireRotationOrderChangesSupport(games);
    const pressScan = !clientSupportsNassauStakes() && !state.testerLink
      && games.some((game) => game.kind === 'nassau' || game.kind === 'match-play');
    // Legacy tester projections omit Dots and Churchie declarations, so their claims never reach a tester.
    const claimScan = !clientSupportsGameSettings() && !state.testerLink
      && games.some((game) => game.kind === 'dots' || game.kind === 'churchy');
    // A deleted game's records, or a round with every game deleted. Tester projections omit versioned records.
    const removalScan = !clientSupportsGameRemoval() && !state.testerLink;
    // A deleted Wolf game can leave choices made under a changed order on the cards.
    const orderScan = !clientSupportsWolfOrderChanges() && !state.testerLink;
    // A deleted turn-press Nassau can leave its receipts on the cards.
    const turnPressScan = !clientSupportsNassauTurnPress() && !state.testerLink;
    const hoganMurphyScan = !clientSupportsHoganMurphy() && !state.testerLink;
    const declineScan = !clientSupportsWolfDecline() && !state.testerLink;
    if (!pressScan && !claimScan && !removalScan && !orderScan && !turnPressScan && !hoganMurphyScan
      && !declineScan) return;
    const value = { games, cards: cards ?? await this.cards(eventId, state.round, state.lock) };
    if (pressScan) requireGameSupport(value);
    if (claimScan) requireGameSettingsSupport(value);
    if (orderScan) requireWolfOrderChangesSupport(value);
    if (turnPressScan) requireNassauTurnPressSupport(value);
    if (hoganMurphyScan) requireHoganMurphySupport(value);
    if (declineScan) requireWolfDeclineSupport(value);
    // The saved configuration goes in whole, so an emptied one (no games, a revision) is caught too.
    if (removalScan) requireGameSupport({ ...value, saved: { etag: state.games?.etag ?? null, games: state.games?.games ?? [] } });
  }

  /**
   * A manual press is proved by the match position under the handicap rule it was declared with, so a
   * Nassau or Match Play game with a manual press on its current sides keeps its score basis and handicap
   * rule. Changing them would leave the press stale and the whole game unavailable. Reads scorecards only
   * for such a change.
   */
  private async requireHandicapChangeWithoutPresses(eventId: string,
    state: Awaited<ReturnType<TableScoreStore['snapshot']>>, games: readonly RoundGameDefinition[]): Promise<void> {
    const changed = games.filter((game): game is PressMatchGameDefinition =>
      (game.kind === 'nassau' || game.kind === 'match-play')
      && (state.games?.games ?? []).some((previous) => previous.id === game.id && changesHandicap(previous, game)));
    if (changed.length === 0) return;
    const cards = await this.cards(eventId, state.round, state.lock);
    // Presses saved for earlier sides are already left uncounted, so only the new sides' presses lock the rule.
    const pressed = changed.some((game) => hasCurrentNassauPress(game, nassauRecordsFor(game, state.round.groups, cards)));
    if (pressed) throw new ApiError(409, 'NASSAU_PRESS_HANDICAP_LOCKED');
  }

  /**
   * Checks the order history of each earned Wolf and Sixes game against its saved version (see
   * `orderChangeProblem`). A new order needs the order in use until now, which a first-tee Wolf or Sixes game
   * keeps on its scorecard, so scorecards are read only when a history changes.
   */
  private async requireOrderHistory(eventId: string,
    state: Awaited<ReturnType<TableScoreStore['snapshot']>>, games: readonly RoundGameDefinition[]): Promise<void> {
    const changed: { readonly previous: OrderedDefinition; readonly game: RoundGameDefinition }[] = [];
    for (const game of games) {
      if (!isOrderedDefinition(game)) continue;
      const previous = state.games?.games.find((entry) => entry.id === game.id);
      // A new game, or one that was another kind or mode, has no order to have changed.
      if (!previous || previous.kind !== game.kind || !isOrderedDefinition(previous)) {
        if (game.earlierOrders !== undefined) throw new ApiError(400, orderErrorCode(game.kind, 'invalid-order-history'));
        continue;
      }
      if (changesEarnedWolfOrder(previous, game) || changesSixesOrder(previous, game) || changesRotationOrder(previous, game)) {
        changed.push({ previous, game });
      }
    }
    if (changed.length === 0) return;
    const historyChanged = changed.some(({ previous, game }) =>
      'earlierOrders' in game && !sameOrderHistory(previous.earlierOrders, game.earlierOrders));
    const cards = historyChanged ? await this.cards(eventId, state.round, state.lock) : [];
    for (const { previous, game } of changed) {
      const problem = this.orderProblem(previous, game, state.round, cards);
      if (problem === 'order-pending') throw new ApiError(409, orderErrorCode(previous.kind, problem));
      if (problem === 'invalid-order-history') throw new ApiError(400, orderErrorCode(previous.kind, problem));
    }
  }

  /** The order problem of one changed partner-order game, read from the saved round and scorecards. */
  private orderProblem(previous: OrderedDefinition, game: RoundGameDefinition,
    round: RoundSnapshot, cards: readonly Scorecard[]): OrderChangeProblem | null {
    const started = round.scoringStarted === true;
    if (previous.kind === 'wolf' && game.kind === 'wolf') {
      const wolfRound = { layout: round.teeProfile.holes, groups: round.groups };
      return wolfOrderProblem(previous, game, wolfRound, wolfRecordsFor(previous, round.groups, cards), started);
    }
    if (previous.kind === 'sixes' && game.kind === 'sixes') {
      const sixesRound = { layoutNumbers: round.teeProfile.holes.map((hole) => hole.number), groups: round.groups, cards };
      return sixesOrderProblem(previous, game, sixesRound, started);
    }
    if (hasRotationOrder(previous) && hasRotationOrder(game) && previous.kind === game.kind) {
      return rotationOrderProblem(previous, game, dotRound(round, cards), started);
    }
    return null;
  }

  /**
   * Switching a special back on counts its saved claims again. When one would then conflict with another
   * claim on the same golfer's hole, the whole game would become unavailable, so the change is refused
   * until the claims are repaired. Reads scorecards only when a Dots or Churchie game's specials change.
   */
  private async requireReenabledClaimsCompatible(eventId: string,
    state: Awaited<ReturnType<TableScoreStore['snapshot']>>, games: readonly RoundGameDefinition[]): Promise<void> {
    const changed = games.flatMap((game) => {
      const previous = state.games?.games.find((entry) => entry.id === game.id);
      const specialsGame = game.kind === 'dots' || game.kind === 'churchy';
      return previous && specialsGame && !identicalGameDefinitions(previous, game) ? [{ previous, game }] : [];
    });
    if (changed.length === 0) return;
    const cards = await this.cards(eventId, state.round, state.lock);
    const conflict = changed.some(({ previous, game }) =>
      specialsChangeRestoresConflict(previous, game, dotRound(state.round, cards)));
    if (conflict) throw new ApiError(409, 'SPECIAL_CLAIMS_CONFLICT');
  }

  private async requireCalculationWriter(identity: ScoreActor, eventId: string, roundId: string,
    supported: boolean, games?: readonly RoundGameDefinition[]): Promise<void> {
    if (supported) return;
    const round = await this.get(identity, eventId, roundId);
    requireGameCalculations(round, false, games, true);
  }

  private writer(state: EventAccess & { readonly round: RoundSnapshot }, playerId?: string, manageGames = false,
    validatedInternalGames = false) {
    if (state.publicAccess) {
      if (!playerId && !(manageGames && (state.event.quickRound === true || validatedInternalGames))) throw new ApiError(403, 'SCORES_OWNER_REQUIRED');
      return { etag: state.summary.etag, role: 'public' as const };
    }
    if (state.testerLink) {
      if (!playerId) throw new ApiError(403, 'SCORES_OWNER_REQUIRED');
      return { etag: revision(state.testerLink), role: 'tester' as const };
    }
    if (state.summary.role !== 'owner') {
      const group = state.round.groups.find((entry) => state.viewerPlayerId && entry.playerIds.includes(state.viewerPlayerId));
      if (!playerId || !state.viewerPlayerId || state.summary.role !== 'member' || !group?.playerIds.includes(playerId)) {
        throw new ApiError(403, 'GROUP_SCORE_PERMISSION_REQUIRED');
      }
    }
    if (!state.member || !state.memberEtag || (state.member.role !== 'owner' && state.member.role !== 'member')) {
      throw new ApiError(503, 'INVALID_SCORING_GRANT');
    }
    return { etag: state.memberEtag, role: state.summary.role };
  }

  private async card(eventId: string, round: RoundSnapshot, player: RoundPlayerSnapshot, writtenIds: ReadonlySet<string>): Promise<Scorecard> {
    const playerId = player.playerId;
    const row = await optionalRow(this.table, eventId, cardKey(round.id, playerId));
    const written = writtenIds.has(playerId);
    if (!row && written || row && !written) throw new ApiError(503, 'INVALID_STORED_SCORECARD');
    if (!row) return {
      playerId, displayName: player.displayName, etag: null, updatedAt: null,
      holes: round.teeProfile.holes.map((hole) => ({ number: hole.number, score: { kind: 'unplayed' } })),
    };
    const stored = decode(await privateContent(this.table, eventId, cardKey(round.id, playerId), row.content), isStoredCard);
    const card: Scorecard = {
      playerId: stored.playerId, displayName: stored.displayName, etag: revision(row), updatedAt: stored.updatedAt,
      holes: stored.holes.map((hole) => ({ number: hole.number, score: hole.score })),
    };
    if (!round.scoringStarted || card.playerId !== playerId || card.displayName !== player.displayName
      || card.holes.length !== round.teeProfile.holes.length
      || !round.teeProfile.holes.every((hole) => card.holes.some((entry) => entry.number === hole.number))) {
      throw new ApiError(503, 'INVALID_STORED_SCORECARD');
    }
    return card;
  }

  private async projection(capturedWorkspace: EventWorkspace, capturedRound: RoundSnapshot, capturedCards: readonly Scorecard[], access: EventAccess, games?: GameConfiguration): Promise<RoundScores> {
    const workspace = await this.workspace.forDisplay(capturedWorkspace);
    const round = workspace.rounds.find((item) => item.id === capturedRound.id);
    if (!round) throw new ApiError(503, 'INVALID_STORED_WORKSPACE');
    const names = new Map(round.players.map((player) => [player.playerId, player.displayName]));
    const cards = capturedCards.map((card) => {
      const displayName = names.get(card.playerId);
      if (displayName === undefined) throw new ApiError(503, 'INVALID_STORED_SCORECARD');
      return { ...card, displayName, ...(access.testerLink
        ? { holes: card.holes.map((hole) => ({ ...hole, score: withoutMatchDeclarations(hole.score) })) } : {}) };
    });
    const timestamps = cards.flatMap((card) => card.updatedAt === null ? [] : [card.updatedAt]).sort();
    const owner = access.summary.role === 'owner';
    const viewerPlayerId = round.players.some((player) => player.playerId === access.viewerPlayerId) ? access.viewerPlayerId : undefined;
    const ownGroup = round.groups.find((group) => viewerPlayerId && group.playerIds.includes(viewerPlayerId));
    const active = workspace.event.status === 'active';
    const competition = workspace.overallCompetition;
    const kpProjection = await this.kpProjection(workspace.event.id, round.id, access.event.kpRoundIds);
    const kpPot = access.testerLink || !kpProjection.kp ? undefined : await readKpPot(this.table, workspace.event.id, round.id, access.event.purseConfigured);
    const visibleGames = access.testerLink && games ? games.games.filter((game) =>
      game.kind !== 'wolf' && game.kind !== 'nassau' && game.kind !== 'match-play' && game.kind !== 'dots'
      && game.kind !== 'nines' && game.kind !== 'sixes' && game.kind !== 'churchy') : games?.games;
    const projection: RoundScores = {
      gameHandicapRules: 1,
      gameCalculationsVersion: 2,
      ...(!access.testerLink ? { dotsCoexistenceRulesVersion: 2 as const } : {}),
      ...(visibleGames?.some(hasCustomChurchieName) ? { churchyCustomNames: true as const } : {}),
      ...(visibleGames?.some(hasIndependentSweep) ? { sweepRulesVersion: 2 as const } : {}),
      stringRulesVersion: 2,
      ...(hasCategorySweeps(visibleGames ?? []) ? { dotsCategorySweepsVersion: 1 as const } : {}),
      ...(access.event.quickRound === true ? { quickRound: true as const } : {}),
      // Quick rounds may read the templates organizers share with them (`public/quick-rounds/game-templates`).
      ...(access.event.quickRound === true && !access.testerLink ? { quickRoundGameTemplates: true as const } : {}),
      kpEnabled: true,
      kpStaleReplacement: true,
      kpPublicEntryToggle: true,
      kpCaptureIdentity: kpCaptureIdentity(capturedRound),
      ...(access.testerLink && kpProjection.kp ? { kp: { ...kpProjection.kp, decisions: [] } } : kpProjection),
      ...(kpPot ? { kpPot } : {}),
      churchyEnabled: this.churchieEnabled(),
      ...(!access.testerLink && this.churchieEnabled() ? { churchyRulesVersions: [3] as const } : {}),
      ...(!access.testerLink ? { wolfRulesVersions: [1, 2] as const, dotsRulesVersions: [1, 2, 3] as const,
        wolfOrderVersion: 1 as const,
        dotsHighLowVersion: 2 as const,
        dotsIndividualPlayerCounts: [1, 2, 3, 4] as const,
        dotsManualSweep: true as const, wolfHighLowSweep: true as const, ninesLinkedDots: true as const,
        sixesLinkedDots: true as const,
        ballDropThreeNet: true as const,
        gameRemoval: true as const,
        scoredGameSettings: true as const,
        scoredGameSides: true as const,
        nassauTurnPress: true as const,
        nassauDots: true as const,
        hoganBirdieMurphy: true as const,
        wolfPartnerDecline: true as const,
        scoredWolfOrder: true as const,
        scoredSixesOrder: true as const,
        scoredRotationOrder: true as const,
        dotsSpecialKinds: dotsSpecialCatalog.map((entry) => entry.kind),
        internalGamesSupported: true, pullyMurphyTargets: true as const } : {}),
      supportedGameKinds: roundGameKinds.filter((kind) => (kind !== 'churchy' || this.churchieEnabled())
        && (kind !== 'nines' || clientSupportsNines() && !access.testerLink)
        && (kind !== 'sixes' || clientSupportsSixes() && !access.testerLink)
        && (!access.testerLink || kind !== 'wolf' && kind !== 'nassau' && kind !== 'match-play' && kind !== 'dots')),
      gameInputContext: { courseVersionId: capturedRound.courseVersionId, teeProfileId: capturedRound.teeProfile.id },
      teeStrokeAllocation: round.teeProfile.strokeAllocation,
      eventId: workspace.event.id, eventName: workspace.event.name, eventStatus: workspace.event.status,
      roundId: round.id, roundName: round.name, courseName: round.course.name,
      teeName: round.teeProfile.name, teeCategory: round.teeProfile.category, layout: round.teeProfile.holes,
      ...(round.playerTees?.length ? { playerTees: round.playerTees } : {}),
      teeRatings: round.teeProfile.ratings.map((rating) => ({
        type: rating.type, course: rating.course, slope: rating.slope, bogey: rating.bogey,
      })),
      groups: round.groups, cards, setupLocked: round.scoringStarted === true,
      ...(capturedRound.inputRevision ? { inputRevision: capturedRound.inputRevision } : {}),
      ...(capturedRound.reviewWarnings?.length ? { reviewWarnings: capturedRound.reviewWarnings } : {}),
      courseHandicaps: publishedCourseHandicaps(capturedRound),
      ...(!access.testerLink && capturedRound.teeProfile.holes.length === 18
        ? { roundDifferentials: calculateRoundDifferentials(capturedRound, capturedCards) } : {}),
      permissions: { role: access.publicAccess ? 'public' : access.testerLink ? 'tester' : owner ? 'owner' : viewerPlayerId ? 'player' : 'viewer',
        ...(viewerPlayerId ? { viewerPlayerId } : {}),
        writePlayerIds: !active ? [] : owner || access.testerLink || access.publicAccess ? round.players.map((player) => player.playerId) : ownGroup?.playerIds ?? [],
        canManageGames: active && (owner || access.publicAccess === true && access.event.quickRound === true),
        ...(!access.testerLink ? { canManageInternalGames: active && !round.scoringStarted && (owner || access.publicAccess === true) } : {}) },
      ...(competition?.kind === 'stroke-play' && competition.basis === 'net'
        ? { overallHandicaps: publishedPlayingHandicaps(round, competition.handicapAllowancePercent) } : {}),
      lastUpdatedAt: timestamps.at(-1) ?? null,
      ...(games && visibleGames ? { games: { configuration: { ...games, games: visibleGames,
        etag: projectedGamesEtag(games.etag, visibleGames, access.testerLink !== undefined) },
        results: calculateGameResults(visibleGames, round, cards) } } : {}),
    };
    return visibleGames && projection.games && !access.testerLink
      ? { ...projection, internalSettlements: calculateInternalSettlements(visibleGames, projection.games.results, projection) }
      : projection;
  }

  private async cards(eventId: string, round: RoundSnapshot, lock: StoredScoringLock | undefined): Promise<readonly Scorecard[]> {
    const cards: Scorecard[] = [];
    const written = new Set(lock?.writtenPlayerIds);
    for (let index = 0; index < round.players.length; index += 16) {
      cards.push(...await Promise.all(round.players.slice(index, index + 16).map((player) => this.card(eventId, round, player, written))));
    }
    return cards;
  }

  async get(identity: ScoreActor, eventId: string, roundId: string): Promise<RoundScores> {
    const state = await this.snapshot(identity, eventId, roundId);
    const cards = await this.cards(eventId, state.round, state.lock);
    const projection = await this.projection(state.workspace, state.round, cards, state, state.games);
    await this.unchanged(identity, eventId, state);
    return projection;
  }

  private async leaderboardSources(identity: ScoreActor, eventId: string, chargeRead: (units: number) => Promise<void>,
    skinsOnly = false): Promise<Pick<EventLeaderboardView, 'workspace' | 'roundScores'>> {
    const access = await this.access(identity, eventId);
    if (access.testerLink) throw new ApiError(403, 'SCORES_OWNER_REQUIRED');
    const workspace = await this.workspace.get(identity, eventId);
    if (workspace.etag !== access.summary.etag) throw new ApiError(409, 'EVENT_CHANGED');
    const roundScores: RoundScores[] = [];
    if (workspace.eventSkins || !skinsOnly && workspace.overallCompetition) {
      if (workspace.rounds.length > 0) await chargeRead(workspace.rounds.length);
      for (let index = 0; index < workspace.rounds.length; index += 3) {
        const batch = await Promise.all(workspace.rounds.slice(index, index + 3).map((round) => this.get(identity, eventId, round.id)));
        roundScores.push(...batch);
      }
    }
    await this.unchanged(identity, eventId, access);
    return { workspace, roundScores };
  }

  async skinsDetails(identity: ScoreActor, eventId: string, chargeRead: (units: number) => Promise<void>) {
    const { workspace, roundScores } = await this.leaderboardSources(identity, eventId, chargeRead, true);
    return calculateEventSkinsDetails(workspace, roundScores);
  }

  async leaderboard(identity: ScoreActor, eventId: string, chargeRead: (units: number) => Promise<void>): Promise<EventLeaderboardView> {
    const { workspace, roundScores } = await this.leaderboardSources(identity, eventId, chargeRead);
    return { workspace, roundScores, standings: calculateEventStandings(workspace, roundScores),
      ...(workspace.eventSkins ? { eventSkins: calculateEventSkins(workspace, roundScores) } : {}) };
  }

  async saveEventSkins(identity: AccountIdentity, eventId: string,
    selection: EventSkinsConfiguration | null, etag: string, requestId: string) {
    return this.workspace.saveEventSkins(identity, eventId, selection, etag, requestId);
  }

  private async gameReceipt(eventId: string, roundId: string, requestId: string): Promise<GameChange | undefined> {
    const row = await optionalRow(this.table, eventId, gameChangeKey(roundId, requestId));
    if (!row) return undefined;
    const change = decode(await privateContent(this.table, eventId, gameChangeKey(roundId, requestId), row.content), isGameChange);
    if (row.kind !== 'game-change' || row.roundId !== roundId || change.eventId !== eventId
      || change.roundId !== roundId || change.id !== requestId) throw new ApiError(503, 'INVALID_STORED_GAMES');
    return change;
  }

  private async gameAcknowledgement(identity: AccountIdentity | PublicScoreIdentity, change: GameChange): Promise<GameWriteResult> {
    for (let attempt = 0; ; attempt++) {
      try {
        const round = await this.get(identity, change.eventId, change.roundId);
        if (!round.games) throw new ApiError(503, 'INVALID_STORED_GAMES');
        return { round, change };
      } catch (error) {
        if (attempt < 2 && error instanceof ApiError && error.code === 'EVENT_CHANGED') continue;
        throw error;
      }
    }
  }

  private async replayGames(identity: AccountIdentity | PublicScoreIdentity, eventId: string, roundId: string,
    games: readonly RoundGameDefinition[], expectedEtag: string | null, requestId: string): Promise<GameWriteResult | undefined> {
    const change = await this.gameReceipt(eventId, roundId, requestId);
    if (!change) return undefined;
    if (change.expectedEtag !== expectedEtag || !sameScoreActor(change.recordedBy, identity)
      || canonical(change.after) !== canonical(games)) {
      throw new ApiError(409, 'GAME_REQUEST_CONFLICT');
    }
    const result = await this.gameAcknowledgement(identity, change);
    if (result.round.eventStatus !== 'active') throw new ApiError(409, 'EVENT_ARCHIVED');
    return result;
  }

  async saveGames(identity: AccountIdentity | PublicScoreIdentity, eventId: string, roundId: string, games: readonly RoundGameDefinition[],
    expectedEtag: string | null, requestId: string, stringRules = true, dotsCalls = true, categorySweeps = true, churchieNames = true, sweepRules = true, gameHandicaps = true, gameCalculations = true, wolfOrders = true, dotsHighLow = true, dotsRulesV3 = true): Promise<GameWriteResult> {
    // An empty list is only a deletion of every saved game, so it needs a saved revision.
    if (!isUuid(requestId) || !isRoundGameDefinitions(games) || games.length === 0 && expectedEtag === null
      || expectedEtag !== null && !isEventRevision(expectedEtag)) throw new ApiError(400, 'INVALID_GAME_SETUP');
    if (Buffer.byteLength(JSON.stringify({ games }), 'utf8') > maximumPrivateWriteBytes) {
      throw new ApiError(413, 'REQUEST_TOO_LARGE');
    }
    const state = await this.snapshot(identity, eventId, roundId);
    // The response guard sees only the final games, so an older client's deletion is refused here, before writing.
    if (state.games?.games.some((saved) => !games.some((game) => game.id === saved.id))) requireGameRemovalClient();
    await this.requireCalculationWriter(identity, eventId, roundId, gameCalculations,
      [...state.games?.games ?? [], ...games]);
    requireStringRules([...state.games?.games ?? [], ...games], stringRules);
    requireWolfOrders([...state.games?.games ?? [], ...games], wolfOrders);
    requireDotsRulesV3([...state.games?.games ?? [], ...games], dotsRulesV3);
    requireGameSupport([...state.games?.games ?? [], ...games]);
    await this.requireScoredEditSupport(eventId, state, undefined, games);
    requireDotsHighLow([...state.games?.games ?? [], ...games], dotsHighLow);
    requireCategorySweeps([...state.games?.games ?? [], ...games], categorySweeps);
    requireChurchieNames([...state.games?.games ?? [], ...games], churchieNames);
    requireSweepRules([...state.games?.games ?? [], ...games], sweepRules);
    requireGameHandicapRules([...state.games?.games ?? [], ...games], gameHandicaps);
    await this.requireDotsCalls(eventId, state, dotsCalls);
    if (state.summary.role !== 'owner' && !state.publicAccess) throw new ApiError(403, 'SCORES_OWNER_REQUIRED');
    if (state.summary.status !== 'active') throw new ApiError(409, 'EVENT_ARCHIVED');
    const replay = await this.replayGames(identity, eventId, roundId, games, expectedEtag, requestId);
    if (replay) return replay;
    // An empty list deletes the saved games; with none saved there is nothing to delete or audit.
    if (games.length === 0 && (state.games?.games.length ?? 0) === 0) throw new ApiError(400, 'INVALID_GAME_SETUP');
    for (const game of games) {
      const previous = state.games?.games.find((entry) => entry.id === game.id);
      const rule = 'handicapRule' in game ? game.handicapRule : undefined;
      const previousRule = previous && 'handicapRule' in previous ? previous.handicapRule : undefined;
      const order = game.kind === 'skins' ? game.carryOrder : game.kind === 'nassau' ? game.playOrder : undefined;
      const previousOrder = previous?.kind === 'skins' ? previous.carryOrder : previous?.kind === 'nassau' ? previous.playOrder : undefined;
      // Money games may change their handicap rule after scoring; the setup lock below checks everything else.
      const ruleEditable = previous !== undefined && hasEditableHandicapAfterScoring(previous)
        && hasEditableHandicapAfterScoring(game);
      if (state.round.scoringStarted && (rule !== previousRule && !ruleEditable || order !== previousOrder)) {
        throw new ApiError(409, 'GAME_HANDICAP_SETUP_LOCKED');
      }
      if (changesSkinsCarryRules(game, previous) && game.kind === 'skins'
        && game.carryOrder === undefined) throw new GameHandicapClientUpdateRequired();
      if (game.kind === 'skins' && game.carryovers && game.carryOrder === 'shared-group-v1'
        && !skinsCarryCircuit(state.round.teeProfile.holes.map((hole) => hole.number), state.round.groups,
          state.round.players.map((player) => player.playerId))) throw new ApiError(400, 'SKINS_FOURSOME_REQUIRED');
    }
    validateInternalGameChanges(state.games?.games ?? [], games, state.round,
      state.publicAccess === true && state.event.quickRound !== true);
    const grant = this.writer(state, undefined, true, true);
    // Money games lock once scoring starts, so golfers, sides and order cannot change mid-round.
    // Their stakes, specials and handicap rule stay editable: results are recalculated from the saved
    // setup on every read.
    const lockedKinds: readonly string[] = ['nassau', 'match-play', 'wolf', 'dots', 'nines', 'sixes'];
    const previousMatches = state.games?.games.filter((game) => lockedKinds.includes(game.kind ?? 'stableford')) ?? [];
    if (state.round.scoringStarted) {
      // A deleted game is gone, not changed; a kept one may change only what stays editable after scoring.
      const previousMatchKept = (previous: RoundGameDefinition) => !games.some((game) => game.id === previous.id)
        || games.some((game) => changeAllowedAfterScoring(previous, game));
      const nextMatchAllowed = (game: RoundGameDefinition) => !lockedKinds.includes(game.kind ?? 'stableford')
        || previousMatches.some((previous) => changeAllowedAfterScoring(previous, game));
      if (!previousMatches.every(previousMatchKept) || !games.every(nextMatchAllowed)) {
        throw new ApiError(409, 'MATCH_SETUP_LOCKED');
      }
      // A client that predates changed sides keeps the old lock rather than learning a new refusal.
      if (!clientSupportsGameSides() && games.some((game) => previousMatches.some((previous) =>
        previous.id === game.id && changesMatchSides(previous, game)))) throw new ApiError(409, 'MATCH_SETUP_LOCKED');
      if (!clientSupportsWolfOrderChanges() && games.some((game) => previousMatches.some((previous) =>
        previous.id === game.id && changesEarnedWolfOrder(previous, game)))) throw new ApiError(409, 'MATCH_SETUP_LOCKED');
      if (!clientSupportsSixesOrderChanges() && games.some((game) => previousMatches.some((previous) =>
        previous.id === game.id && changesSixesOrder(previous, game)))) throw new ApiError(409, 'MATCH_SETUP_LOCKED');
      if (!clientSupportsRotationOrderChanges() && games.some((game) => previousMatches.some((previous) =>
        previous.id === game.id && changesRotationOrder(previous, game)))) throw new ApiError(409, 'MATCH_SETUP_LOCKED');
      await this.requireHandicapChangeWithoutPresses(eventId, state, games);
      await this.requireReenabledClaimsCompatible(eventId, state, games);
    }
    for (const game of games) {
      const previous = state.games?.games.find((entry) => entry.id === game.id);
      if (previous && previous.kind !== game.kind && (previous.kind === 'match-play'
        || game.kind === 'match-play')) throw new ApiError(400, 'MATCH_KIND_FIXED');
      requireExpectedSidesVersion(previous, game, state.round.scoringStarted === true);
      if (previous && sameGameDefinitions([game], [previous])) continue;
      if ((game.kind === 'nassau' || game.kind === 'match-play') && nassauConfigurationIssues(game, state.round).length) throw new ApiError(400, 'INVALID_NASSAU_GROUP');
      if (game.kind === 'wolf' && !wolfGroupMatchesRound(game, { layout: state.round.teeProfile.holes, groups: state.round.groups })) {
        throw new ApiError(400, 'INVALID_WOLF_GROUP');
      }
      if (game.kind === 'nines' && !ninesGroupMatches(game, state.round.groups)) throw new ApiError(400, 'INVALID_NINES_GROUP');
      if (game.kind === 'sixes' && !sixesGroupMatches(game, state.round.groups)) throw new ApiError(400, 'INVALID_SIXES_GROUP');
    }
    const savedChurchie = state.games?.games.filter((game) => game.kind === 'churchy') ?? [];
    const nextChurchie = games.filter((game) => game.kind === 'churchy');
    // A saved Churchie game may be deleted, but never resaved under its ID as another kind.
    if (savedChurchie.some((previous) => games.some((game) => game.id === previous.id && game.kind !== 'churchy'))) {
      throw new ApiError(400, 'CHURCHY_REQUIRES_NEW_GAME');
    }
    if (!this.churchieEnabled() && !sameGameDefinitions(savedChurchie, nextChurchie)) {
      throw new ApiError(403, 'CHURCHY_DISABLED');
    }
    for (const game of nextChurchie) {
      const previous = savedChurchie.find((entry) => entry.id === game.id);
      if (state.round.scoringStarted
        && (!previous || !changeAllowedAfterScoring(previous, game))) throw new ApiError(409, 'CHURCHY_SETUP_LOCKED');
      if (!previous && state.games?.games.some((saved) => saved.id === game.id)) {
        throw new ApiError(400, 'CHURCHY_REQUIRES_NEW_GAME');
      }
      const group = state.round.groups.find((entry) => entry.number === game.groupNumber);
      if (!group || group.playerIds.length !== 4 || !group.playerIds.every((id) => game.playerIds.includes(id))) {
        if (!previous || !sameGameDefinitions([game], [previous])) throw new ApiError(400, 'INVALID_CHURCHY_GROUP');
      }
      // A version 3 order may change after scoring for clients that understand it; its history is checked below.
      const orderEditable = previous !== undefined && clientSupportsRotationOrderChanges();
      const orderChanged = previous !== undefined && previous.playerIds.some((id, index) => id !== game.playerIds[index]);
      if (state.round.scoringStarted && previous
        && (previous.name !== game.name || previous.groupNumber !== game.groupNumber || orderChanged && !orderEditable)) {
        throw new ApiError(409, 'CHURCHY_SETUP_LOCKED');
      }
      if (state.round.scoringStarted && previous && !clientSupportsRotationOrderChanges()
        && changesRotationOrder(previous, game)) throw new ApiError(409, 'CHURCHY_SETUP_LOCKED');
      if (state.round.scoringStarted && !previous) {
        throw new ApiError(409, 'CHURCHY_SETUP_LOCKED');
      }
    }
    // After the locks above, so an older client keeps its familiar lock code instead of a history error.
    await this.requireOrderHistory(eventId, state, games);
    const overallBinding = overallStablefordBinding(state.workspace.overallCompetition, roundId);
    // Deleting the selected game unbinds the round; converting it to another kind is still refused.
    const overallGameDeleted = overallBinding !== undefined && !games.some((game) => game.id === overallBinding.gameId);
    if (overallBinding && !overallGameDeleted
      && !games.some((game) => game.id === overallBinding.gameId && isStablefordGame(game))) {
      throw new ApiError(400, 'INVALID_OVERALL_GAME');
    }
    // Unchanged stale peers must survive while their assignments are repaired one game at a time.
    if (games.some((game) => {
      const previous = state.games?.games.find((saved) => saved.id === game.id);
      return !gameTeamsMatchRoster(game, state.round.players.map((player) => player.playerId))
        && (!previous || !sameGameDefinitions([game], [previous]));
    })) {
      throw new ApiError(400, 'INVALID_GAME_TEAMS');
    }
    const before = state.games;
    if ((before?.etag ?? null) !== expectedEtag) throw new ApiError(409, 'GAMES_CHANGED');
    const recordedAt = new Date().toISOString();
    const actor: GameChange['recordedBy'] = 'kind' in identity
      ? { kind: 'public-score', eventId: identity.eventId } : { tenantId: identity.tenantId, objectId: identity.objectId };
    const change: GameChange = {
      id: requestId, eventId, roundId, expectedEtag, before: before?.games ?? [], after: games,
      recordedAt, recordedBy: actor,
    };
    const configuredRounds = state.gameRoundIds.includes(roundId) ? state.gameRoundIds : [...state.gameRoundIds, roundId];
    const entity = {
      partitionKey: eventId, rowKey: gameConfigurationKey(roundId), kind: 'round-games', schemaVersion: 1,
      content: await stagePrivateContent(this.table, eventId, gameConfigurationKey(roundId), identity, canonical(gameConfigurationContent(eventId, roundId, games))),
    };
    const changeContent = await stagePrivateContent(this.table, eventId, gameChangeKey(roundId, requestId), identity, canonical(change));
    const unbinding = overallGameDeleted ? [await this.workspace.overallGameUnbinding(identity, eventId, roundId)] : [];
    try {
      await this.table.submitTransaction([
        ['update', { partitionKey: eventId, rowKey: 'event', gameRoundIds: canonical(configuredRounds) }, 'Merge', { etag: state.summary.etag }],
        ...(!('kind' in identity) ? [[
          'update', { partitionKey: eventId, rowKey: `member:${identity.objectId}`, ...actor, role: 'owner' },
          'Merge', { etag: grant.etag },
        ] satisfies TransactionAction] : []),
        expectedEtag === null ? ['create', entity] : ['update', entity, 'Replace', { etag: expectedEtag }],
        ['create', { partitionKey: eventId, rowKey: gameChangeKey(roundId, requestId), kind: 'game-change', roundId, content: changeContent }],
        ...unbinding,
      ]);
    } catch (error) {
      const committed = await this.replayGames(identity, eventId, roundId, games, expectedEtag, requestId);
      if (committed) return committed;
      if (isConflict(error)) throw new ApiError(409, 'GAMES_CHANGED');
      throw error;
    }
    return this.gameAcknowledgement(identity, change);
  }

  async receiveGames(identity: AccountIdentity | PublicScoreIdentity,
    eventId: string, roundId: string, body: unknown, expected: string | null, requestId: string, stringRules = true, dotsCalls = true, categorySweeps = true, churchieNames = true, sweepRules = true, gameHandicaps = true, gameCalculations = true, wolfOrders = true, dotsHighLow = true, dotsRulesV3 = true) {
    await this.requireCalculationWriter(identity, eventId, roundId, gameCalculations);
    if (!isUuid(roundId) || !isUuid(requestId)) throw new ApiError(400, 'INVALID_REQUEST_ID');
    const state = await this.access(identity, eventId);
    if (state.summary.role !== 'owner' && !state.publicAccess) throw new ApiError(403, 'SCORES_OWNER_REQUIRED');
    if (state.summary.status !== 'active') throw new ApiError(409, 'EVENT_ARCHIVED');
    if (!await optionalRow(this.table, eventId, `round:${roundId}`)) throw new ApiError(404, 'ROUND_NOT_FOUND');
    if (!dotsCalls) await this.requireDotsCalls(eventId, await this.snapshot(identity, eventId, roundId), false);
    if (state.publicAccess && state.event.quickRound !== true) {
      const current = await this.snapshot(identity, eventId, roundId);
      if (!current.round.groups.some((group) => group.playerIds.length >= 1 && group.playerIds.length <= 4)) {
        throw new ApiError(403, 'SCORES_OWNER_REQUIRED');
      }
    }
    // Parts are inactive. Check the head revision without repeatedly decoding a large configuration.
    // The final save validates the complete captured workspace and games again.
    const head = await optionalRow(this.table, eventId, gameConfigurationKey(roundId));
    // Today's live site sends every earlier flag, so clients that did not ask for Nines or Ball Drop 3 Net must enter this check too.
    if ((!stringRules || !categorySweeps || !churchieNames || !sweepRules || !gameHandicaps || !wolfOrders || !dotsHighLow || !dotsRulesV3
      || !clientSupportsAllNegotiatedGames()) && head) {
      const current = await readGameConfiguration(this.table, eventId, roundId,
        configuredGameRounds(state.event.gameRoundIds), { row: head });
      requireStringRules(current?.games ?? [], stringRules);
      requireCategorySweeps(current?.games ?? [], categorySweeps);
      requireChurchieNames(current?.games ?? [], churchieNames);
      requireSweepRules(current?.games ?? [], sweepRules);
      requireGameHandicapRules(current?.games ?? [], gameHandicaps);
      requireWolfOrders(current?.games ?? [], wolfOrders);
      requireDotsRulesV3(current?.games ?? [], dotsRulesV3);
      requireGameSupport(current?.games ?? []);
      requireDotsHighLow(current?.games ?? [], dotsHighLow);
    }
    // A deleted Wolf game can leave versioned choices on the cards, and a deleted turn-press Nassau its receipts,
    // so a client without changed Wolf orders or the turn press is scanned too.
    if ((!clientSupportsNassauStakes() || !clientSupportsGameSettings() || !clientSupportsGameRemoval()
      || !clientSupportsWolfOrderChanges() || !clientSupportsNassauTurnPress() || !clientSupportsHoganMurphy()
      || !clientSupportsWolfDecline()) && head) {
      const proposed = isRecord(body) && isRoundGameDefinitions(body.games) ? body.games : [];
      await this.requireScoredEditSupport(eventId, await this.snapshot(identity, eventId, roundId), undefined, proposed);
    }
    if (isRecord(body) && isRoundGameDefinitions(body.games)) requireChurchieNames(body.games, churchieNames);
    if (!sweepRules) requireSweepRulesInValue(body);
    if (!gameHandicaps) requireGameHandicapRulesInValue(body);
    requireWolfOrdersInValue(body, wolfOrders);
    requireDotsRulesV3InValue(body, dotsRulesV3);
    requireDotsHighLowInValue(body, dotsHighLow);
    if ((head ? revision(head) : null) !== expected) {
      const receipt = await this.gameReceipt(eventId, roundId, requestId);
      if (!receipt || receipt.expectedEtag !== expected || !sameScoreActor(receipt.recordedBy, identity)) throw new ApiError(409, 'GAMES_CHANGED');
    }
    return receivePrivateWrite(this.table, identity, eventId, `round-games:${roundId}`, expected, requestId, body);
  }

  private async receipt(eventId: string, requestId: string): Promise<(ScoreChange & { readonly requestHash?: string }) | undefined> {
    const row = await optionalRow(this.table, eventId, `score-change:${requestId}`);
    if (!row) return undefined;
    const change = decode(await privateContent(this.table, eventId, `score-change:${requestId}`, row.content), isScoreChange);
    if (row.kind !== 'score-change' || row.roundId !== change.roundId || row.playerId !== change.playerId
      || change.eventId !== eventId || change.id !== requestId) throw new ApiError(503, 'INVALID_STORED_SCORE_CHANGE');
    return { ...projectChange(change), ...(typeof row.requestHash === 'string' ? { requestHash: row.requestHash } : {}) };
  }

  private async acknowledgement(identity: ScoreActor, change: ScoreChange): Promise<ScoreWriteResult> {
    // A later valid edit must not turn an acknowledged write into a stale-create failure.
    for (let attempt = 0; ; attempt++) {
      try {
        const round = await this.get(identity, change.eventId, change.roundId);
        const target = round.cards.find((card) => card.playerId === change.playerId);
        if (!target || target.etag === null || !round.setupLocked) throw new ApiError(503, 'INVALID_STORED_SCORECARD');
        const publicChange = projectChange(change, false);
        return { round, change: round.permissions?.role === 'tester'
          ? { ...publicChange, before: withoutMatchDeclarations(change.before), after: withoutMatchDeclarations(change.after) }
          : round.permissions?.role === 'owner' ? change : publicChange };
      } catch (error) {
        if (attempt < 2 && error instanceof ApiError && error.code === 'EVENT_CHANGED') continue;
        throw error;
      }
    }
  }

  private async replay(identity: ScoreActor, eventId: string, roundId: string, playerId: string,
    holeNumber: number, score: HoleScore, expectedEtag: string | null, requestId: string,
    inputRevision?: string | null): Promise<ScoreWriteResult | undefined> {
    const change = await this.receipt(eventId, requestId);
    if (!change) return undefined;
    if (change.roundId !== roundId || change.playerId !== playerId || change.holeNumber !== holeNumber
      || change.expectedEtag !== expectedEtag || !sameScoreActor(change.recordedBy, identity)
      || (change.expectedInputRevision ?? null) !== (inputRevision ?? null)
      || (change.requestHash !== undefined ? change.requestHash !== createHash('sha256').update(canonical(score)).digest('hex')
        : !matchesScoreIntent(change.after, score))) {
      throw new ApiError(409, 'SCORE_REQUEST_CONFLICT');
    }
    const result = await this.acknowledgement(identity, projectChange(change));
    if (result.round.eventStatus !== 'active') throw new ApiError(409, 'EVENT_ARCHIVED');
    return result;
  }

  async write(identity: ScoreActor, eventId: string, roundId: string, playerId: string, holeNumber: number,
    score: HoleScore, expectedEtag: string | null, requestId: string, inputRevision?: string | null, stringRules = true, dotsCalls = true, categorySweeps = true, churchieNames = true, sweepRules = true, dotCoexistence = true, gameHandicaps = true, gameCalculations = true, wolfOrders = true, dotsHighLow = true, dotsRulesV3 = true): Promise<ScoreWriteResult> {
    if (!isUuid(requestId) || !isUuid(playerId) || !isHoleScore(score) || !Number.isSafeInteger(holeNumber)
      || expectedEtag !== null && !isEventRevision(expectedEtag)
      || inputRevision !== undefined && inputRevision !== null && !isUuid(inputRevision)) throw new ApiError(400, 'INVALID_SCORE_WRITE');
    const state = await this.snapshot(identity, eventId, roundId);
    await this.requireCalculationWriter(identity, eventId, roundId, gameCalculations);
    requirePullyMurphyTargets(score, gameCalculations);
    requireWolfOrders((state.games?.games ?? []).filter((game) => !state.testerLink || game.kind !== 'wolf'), wolfOrders);
    requireWolfOrdersInValue(score, wolfOrders);
    requireDotsRulesV3((state.games?.games ?? []).filter((game) => !state.testerLink || game.kind !== 'dots'), dotsRulesV3);
    // Legacy tester links never see Nines, Sixes, Dots (including Dots linked to Nines), Nassau, Match Play or
    // Wolf, so their raw score writes stay available, also after Nassau sides or a Wolf order change.
    requireGameSupport((state.games?.games ?? []).filter((game) =>
      !state.testerLink || !testerHiddenKinds.includes(game.kind ?? 'stableford')));
    requireDotsHighLow((state.games?.games ?? []).filter((game) => !state.testerLink || game.kind !== 'dots'), dotsHighLow);
    requireDotsRulesV3InValue(score, dotsRulesV3);
    requireDotsHighLowInValue(score, dotsHighLow);
    requireHoganMurphySupport(score);
    requireWolfDeclineSupport(score);
    requireGameHandicapRules(state.games?.games ?? [], gameHandicaps);
    if (state.summary.status !== 'active') throw new ApiError(409, 'EVENT_ARCHIVED');
    requireStringRules(state.games?.games ?? [], stringRules);
    requireCategorySweeps(state.games?.games ?? [], categorySweeps);
    // Tester projections omit every Churchie game, so only other links need these client updates.
    const projectedGames = state.testerLink ? [] : state.games?.games ?? [];
    requireChurchieNames(projectedGames, churchieNames);
    requireSweepRules(projectedGames, sweepRules);
    if (!sweepRules) requireSweepRulesInValue(score);
    if (!dotsCalls) requireLegacyDotsCalls([score]);
    await this.requireDotsCalls(eventId, state, dotsCalls);
    if (!state.round.teeProfile.holes.some((hole) => hole.number === holeNumber)) throw new ApiError(400, 'ROUND_HOLE_NOT_FOUND');
    if (!state.round.players.some((player) => player.playerId === playerId)) throw new ApiError(404, 'ROUND_PLAYER_NOT_FOUND');
    const grant = this.writer(state, playerId);
    if (state.round.inputRevision && state.round.inputRevision !== inputRevision) throw new ApiError(409, 'SCORE_INPUTS_CHANGED');
    const replay = await this.replay(identity, eventId, roundId, playerId, holeNumber, score, expectedEtag, requestId, inputRevision);
    if (replay) return replay;
    const requestHash = createHash('sha256').update(canonical(score)).digest('hex');
    const originalScore = score;
    const cards = await this.cards(eventId, state.round, state.lock);
    await this.requireScoredEditSupport(eventId, state, cards);
    const card = cards.find((entry) => entry.playerId === playerId);
    if (!card) throw new ApiError(503, 'INVALID_STORED_SCORECARD');
    if (card.etag !== expectedEtag) throw new ApiError(409, 'SCORECARD_CHANGED');
    const before = card.holes.find((hole) => hole.number === holeNumber);
    if (!before) throw new ApiError(503, 'INVALID_STORED_SCORECARD');
    score = retainMurphyTargets(score, before.score, dotRound(state.round, cards));
    // Legacy/raw-only clients never erase hidden specials.
    if (state.testerLink && score.churchy) throw new ApiError(403, 'MATCH_DECLARATIONS_NOT_ALLOWED');
    let savedScore: HoleScore;
    try { savedScore = preserveScoreExtras(score, before.score); }
    catch (error) {
      if (error instanceof GameDeclarationConflictError) throw new ApiError(409, error.code);
      throw error;
    }
    // Checked again after merging: an older client can echo a saved birdie Murphy without the target restored here.
    // A tester never sees these records, so a kept pair does not stop its raw score.
    if (!state.testerLink) requireHoganMurphySupport(savedScore);
    if (!state.lock && state.games?.games.some((game) => game.kind === 'nassau' || game.kind === 'match-play'
      ? nassauConfigurationIssues(game, state.round).length > 0
      : game.kind === 'dots' ? !dotsDefinitionMatchesRound(game, dotRound(state.round, definitionCards(state.round)))
        : game.kind === 'wolf' && !wolfGroupMatchesRound(game, { layout: state.round.teeProfile.holes, groups: state.round.groups })
          // A stale Sixes foursome must be repaired before the first score locks setup.
          || game.kind === 'sixes' && !sixesGroupMatches(game, state.round.groups))) {
      throw new ApiError(409, 'MATCH_SETUP_CHANGED');
    }
    const nassauChanged = !sameNassauRecords(savedScore.nassau, before.score.nassau);
    const wolfChanged = !sameWolfRecords(savedScore.wolf, before.score.wolf);
    const dotsChanged = !sameDotsRecords(savedScore.dots, before.score.dots);
    if (score.dots !== undefined && state.testerLink) throw new ApiError(403, 'MATCH_DECLARATIONS_NOT_ALLOWED');
    if (score.sixes !== undefined && state.testerLink) throw new ApiError(403, 'MATCH_DECLARATIONS_NOT_ALLOWED');
    savedScore = applySixesWrite({ games: state.games?.games ?? [], gameEtag: state.games?.etag ?? undefined,
      groups: state.round.groups, layoutNumbers: state.round.teeProfile.holes.map((hole) => hole.number),
      cards, playerId, holeNumber, sent: score, before: before.score, next: savedScore });
    if ((nassauChanged || wolfChanged) && state.testerLink) throw new ApiError(403, 'MATCH_DECLARATIONS_NOT_ALLOWED');
    this.requireCoexistence(state, cards, playerId, holeNumber, savedScore, dotCoexistence && !state.testerLink);
    for (const record of nassauChanged ? score.nassau ?? [] : []) {
      const game = state.games?.games.find((entry) => entry.id === record.gameId);
      if (game?.kind !== 'nassau' && game?.kind !== 'match-play' || record.gameEtag !== state.games?.etag || record.number !== holeNumber
        || gameAnchorPlayerId(game, state.round.groups) !== playerId
        || nassauConfigurationIssues(game, state.round).length || !nassauRecordsMatchGame([record], game)) {
        throw new ApiError(409, 'MATCH_SETUP_CHANGED');
      }
      const records = nassauRecordsFor(game, state.round.groups, cards);
      const oldPresses = records.flatMap((entry) => entry.presses);
      for (const press of record.presses) {
        const old = oldPresses.find((entry) => entry.id === press.id);
        if (old) {
          if (canonical(old) !== canonical(press)) throw new ApiError(409, 'NASSAU_PRESS_CONFLICT');
          continue;
        }
        if (!validateNassauManualPress(game, state.round, cards, records, press).valid) throw new ApiError(409, 'NASSAU_PRESS_CHANGED');
      }
      for (const press of record.turnPresses ?? []) requireNewTurnPressValid(game, state.round, cards, records, press);
    }
    if (wolfChanged) {
      const wolf = [...(savedScore.wolf ?? [])];
      for (const record of score.wolf ?? []) {
        const game = state.games?.games.find((entry) => entry.id === record.choice.gameId);
        const previous = before.score.wolf?.find((entry) => entry.choice.gameId === record.choice.gameId);
        const results = game?.kind === 'wolf' && game.version === 2
          ? calculateGameResults(state.games?.games ?? [], state.round, cards) : [];
        const currentWolf = results.find((result) => result.gameId === game?.id)?.wolf;
        const orderRecords = cards.find((card) => card.playerId === playerId)?.holes
          .flatMap((hole) => hole.number === holeNumber ? savedScore.wolf ?? [] : hole.score.wolf ?? [])
          .filter((entry) => entry.choice.gameId === record.choice.gameId) ?? [];
        const wolfRound = { layout: state.round.teeProfile.holes, groups: state.round.groups };
        const layout = [...wolfRound.layout].sort((a, b) => a.number - b.number);
        const startingHole = game?.kind === 'wolf'
          ? groupStartingHole(state.round.groups.find((entry) => entry.number === game.groupNumber), layout) : undefined;
        const playedIndex = (layout.findIndex((hole) => hole.number === holeNumber)
          - layout.findIndex((hole) => hole.number === startingHole) + layout.length) % layout.length;
        const wolfId = game?.kind === 'wolf' && game.orderMode && (game.version === 1 || playedIndex < layout.length - 2)
          ? wolfForHole(game, wolfRound, holeNumber, orderRecords) : game?.kind === 'wolf' && game.version === 2
          ? currentWolf?.holes.find((hole) => hole.number === holeNumber)?.wolfId
          : game?.kind === 'wolf' ? wolfForHole(game, wolfRound, holeNumber, orderRecords) : null;
        if (game?.kind !== 'wolf' || record.choice.gameEtag !== state.games?.etag || record.number !== holeNumber
          || gameAnchorPlayerId(game, state.round.groups) !== playerId
          || !wolfGroupMatchesRound(game, { layout: state.round.teeProfile.holes, groups: state.round.groups })
          || record.choice.mode === 'pig' && !game.allowPig
          || !madeUnderCurrentOrder(game, record)
          || game.version === 1 && (record.comeback !== undefined || record.choice.mode === 'declined')
          || game.version === 2 && record.outcome !== undefined && record.outcome !== 'scores'
          || record.order && (!game.orderMode || !wolfOrder(game, wolfRound, orderRecords))
          || record.choice.mode === 'order' && (!game.orderMode || !record.order)
          || game.orderMode && record.choice.mode !== 'order' && !wolfId
          || (record.choice.mode === 'partner' || record.choice.mode === 'declined')
            && (!wolfId || namesInvalidPartner(game, wolfId, record.choice))) {
          throw new ApiError(409, 'MATCH_SETUP_CHANGED');
        }
        if (game.version === 2 && record.choice.mode !== 'order') {
          const layout = [...state.round.teeProfile.holes].sort((a, b) => a.number - b.number);
          const group = state.round.groups.find((entry) => entry.number === game.groupNumber);
          const start = layout.findIndex((hole) => hole.number === groupStartingHole(group, layout));
          const prefix = [...layout.slice(start), ...layout.slice(0, start)].slice(0, -2).map((hole) => hole.number);
          const comeback = currentWolf?.comeback;
          if (record.comeback !== undefined && (prefix.includes(holeNumber) || !comeback?.receipt
            || canonical(record.comeback) !== canonical(comeback.receipt))
            || !prefix.includes(holeNumber) && comeback?.status !== 'saved'
              && (comeback?.status !== 'available' || record.comeback === undefined)) {
            throw new ApiError(409, 'WOLF_COMEBACK_CHANGED');
          }
        }
        // A choice made for another Wolf under an earlier order no longer counts, so the hole may be declared again.
        const replaceable = previous !== undefined && isEarlierOrderChoice(game, wolfRound, orderRecords, previous);
        if (previous && previous.choice.mode !== 'order' && !replaceable
          && (previous.choice.mode !== record.choice.mode || previous.choice.partnerId !== record.choice.partnerId)) {
          throw new ApiError(409, 'WOLF_CHOICE_LOCKED');
        }
        const index = wolf.findIndex((entry) => entry.choice.gameId === game.id);
        const stored = wolf[index];
        const keepsSavedChoice = previous !== undefined && previous.choice.mode !== 'order' && !replaceable;
        const late = keepsSavedChoice ? previous.recordedLate === true : game.playerIds.some((id) => cards.find((entry) => entry.playerId === id)?.holes
          .some((hole) => hole.number === holeNumber && hole.score.kind !== 'unplayed'));
        if (stored) {
          wolf[index] = { number: stored.number, choice: stored.choice, ...(stored.outcome ? { outcome: stored.outcome } : {}),
            ...(stored.order ? { order: previous?.order ?? { playerIds: stored.order.playerIds,
              ...(game.playerIds.some((id) => cards.find((entry) => entry.playerId === id)?.holes
                .some((hole) => hole.score.kind !== 'unplayed')) ? { recordedLate: true as const } : {}) } } : {}),
            ...(stored.comeback ? { comeback: stored.comeback } : {}),
            ...(late && stored.choice.mode !== 'order' ? { recordedLate: true as const } : {}) };
        }
      }
      savedScore = { ...savedScore, wolf };
    }
    if (dotsChanged) {
      const dots = [...(savedScore.dots ?? [])];
      for (const record of score.dots ?? []) {
        const previous = before.score.dots?.find((entry) => entry.gameId === record.gameId);
        if (previous && sameDotsRecords([record], [previous])) continue;
        const game = state.games?.games.find((entry) => entry.id === record.gameId);
        if (game?.kind !== 'dots' || record.gameEtag !== state.games?.etag || record.number !== holeNumber
          || state.round.groups.find((group) => group.number === game.groupNumber)?.playerIds[0] !== playerId) {
          throw new ApiError(409, 'DOTS_SETUP_CHANGED');
        }
        if (!keepsUncountedDotsClaims(record, previous, game)) throw new ApiError(409, 'DOTS_SETUP_CHANGED');
        // Claims for a switched-off special are kept as saved but not counted, so only counted claims can conflict.
        const counted = countedDotsRecord(record, game);
        const countedPrevious = previous && countedDotsRecord(previous, game);
        for (const declaration of counted.players) {
          const prior = countedPrevious?.players.find((entry) => entry.playerId === declaration.playerId);
          if (canonical(declaration) !== canonical(prior ?? null)
            && dotsDeclarationIssues(declaration).conflicts.length) throw new ApiError(409, 'DOTS_SETUP_CHANGED');
          if (canonical(declaration) !== canonical(prior ?? null)
            && dotsDeclarationWriteIssues(declaration).conflicts.length) throw new ApiError(409, 'DOTS_SETUP_CHANGED');
        }
        if (record.rotation) {
          const receipt = dotsRecordsFor(game, state.round.groups, cards).find((entry) => entry.rotation);
          if (receipt && receipt.number !== holeNumber) throw new ApiError(409, 'DOTS_ROTATION_CONFLICT');
          if (!receipt) {
            const firstPlayed = dotsFirstPlayedHole(dotRound(state.round, cards), game.groupNumber);
            if (firstPlayed !== null && firstPlayed !== holeNumber) throw new ApiError(409, 'DOTS_SETUP_CHANGED');
            const index = dots.findIndex((entry) => entry.gameId === game.id);
            dots[index] = { ...record, rotation: { playerIds: record.rotation.playerIds,
              ...(firstPlayed !== null ? { recordedLate: true as const } : {}) } };
          }
        }
      }
      savedScore = { ...savedScore, dots };
      const nextCards = cards.map((entry) => entry.playerId === playerId ? { ...entry,
        holes: entry.holes.map((hole) => hole.number === holeNumber ? { ...hole, score: savedScore } : hole) } : entry);
      this.requireCoexistence(state, cards, playerId, holeNumber, savedScore, dotCoexistence && !state.testerLink);
      const results = calculateGameResults(state.games?.games ?? [], state.round, nextCards);
      for (const record of score.dots ?? []) {
        const previous = before.score.dots?.find((entry) => entry.gameId === record.gameId);
        if (previous && sameDotsRecords([record], [previous])) continue;
        const game = state.games?.games.find((entry) => entry.id === record.gameId);
        if (game?.kind !== 'dots') throw new ApiError(409, 'DOTS_SETUP_CHANGED');
        const records = nextCards.find((entry) => entry.playerId === playerId)?.holes
          .flatMap((hole) => hole.score.dots?.filter((item) => item.gameId === game.id) ?? []) ?? [];
        const contexts = linkedDotsWriteContexts(game, state.games?.games ?? [], results, state.round, nextCards);
        const countedRecords = records.map((item) => countedDotsRecord(item, game));
        const savedRecords = dotsRecordsFor(game, state.round.groups, cards).map((item) => countedDotsRecord(item, game));
        if (!dotsRecordsMatchGame(countedRecords, game, dotRound(state.round, nextCards), contexts,
          { records: savedRecords, round: dotRound(state.round, cards) })) {
          throw new ApiError(409, 'DOTS_SETUP_CHANGED');
        }
      }
    }
    if (!sameKpEntry(savedScore.kp, before.score.kp)) {
      const { kp } = await this.kpProjection(eventId, roundId, state.event.kpRoundIds);
      if (!kp || kp.status !== 'open') throw new ApiError(409, 'KP_ENTRIES_CLOSED');
      if (kp.context !== roundKpContext(state.round)
        || !state.round.teeProfile.holes.some((hole) => hole.number === holeNumber && hole.par === 3)) {
        throw new ApiError(409, 'KP_CONTEXT_CHANGED');
      }
    }
    if (!sameChurchieSpecials(savedScore.churchy, before.score.churchy)) {
      if (!this.churchieEnabled()) throw new ApiError(403, 'CHURCHY_DISABLED');
      const extras = savedScore.churchy;
      const game = state.games?.games.find((entry) => entry.kind === 'churchy' && entry.id === extras?.gameId);
      if (!extras || game?.kind !== 'churchy' || state.games?.etag !== extras.gameEtag
        || !game.playerIds.includes(playerId) || !churchieSpecialsMatchGame(countedChurchieSpecials(extras, game), game)
        || !keepsUncountedChurchieClaims(extras, before.score.churchy, game)) {
        throw new ApiError(409, 'CHURCHY_SETUP_CHANGED');
      }
      const group = state.round.groups.find((entry) => entry.number === game.groupNumber);
      if (!group || group.playerIds.length !== 4 || !group.playerIds.every((id) => game.playerIds.includes(id))) {
        throw new ApiError(409, 'CHURCHY_SETUP_CHANGED');
      }
      if (extras.number !== holeNumber || group.playerIds[0] !== playerId) {
        throw new ApiError(409, 'CHURCHY_SETUP_CHANGED');
      }
      const previous = before.score.churchy;
      // Claims for a switched-off special are kept as saved but not counted, so only counted claims can conflict.
      const countedPrevious = previous && countedChurchieSpecials(previous, game);
      for (const declaration of countedChurchieSpecials(extras, game).players) {
        const prior = countedPrevious?.version === 3
          ? countedPrevious.players.find((entry) => entry.playerId === declaration.playerId) : undefined;
        if (canonical(declaration) !== canonical(prior ?? null)
          && dotsDeclarationWriteIssues(declaration, {
            score: declaration.playerId === playerId ? savedScore
              : cards.find((card) => card.playerId === declaration.playerId)?.holes.find((hole) => hole.number === holeNumber)?.score,
            par: (state.round.playerTees?.find((entry) => entry.playerId === declaration.playerId)?.profile.holes ?? state.round.teeProfile.holes)
              .find((hole) => hole.number === holeNumber)?.par,
          }).conflicts.length) throw new ApiError(409, 'CHURCHY_SETUP_CHANGED');
      }
      const receipts = churchyV3Records(game, state.round.groups, cards);
      const receipt = receipts.find((record) => record.rotation);
      if (extras.rotation && receipt && receipt.number !== holeNumber) throw new ApiError(409, 'CHURCHY_ORDER_CONFLICT');
      if (extras.rotation && !receipt) {
        if (holeNumber !== groupStartingHole(group, state.round.teeProfile.holes)) throw new ApiError(409, 'CHURCHY_SETUP_CHANGED');
        const late = game.playerIds.some((id) => cards.find((card) => card.playerId === id)?.holes.some((hole) => hole.score.kind !== 'unplayed'));
        savedScore = { ...savedScore, churchy: { ...extras, rotation: { playerIds: extras.rotation.playerIds,
          ...(late ? { recordedLate: true as const } : {}) } } };
      } else if (previous?.rotation && savedScore.churchy) {
        savedScore = { ...savedScore, churchy: { ...savedScore.churchy, rotation: previous.rotation } };
      }
      const nextCards = cards.map((card) => card.playerId === playerId ? { ...card,
        holes: card.holes.map((hole) => hole.number === holeNumber ? { ...hole, score: savedScore } : hole) } : card);
      const countedRecords = (from: readonly Scorecard[]) => churchyV3Records(game, state.round.groups, from)
        .map((record) => countedChurchieSpecials(record, game));
      if (!churchyV3RecordsMatchGame(countedRecords(nextCards), game, dotRound(state.round, nextCards),
        { records: countedRecords(cards), round: dotRound(state.round, cards) })) {
        throw new ApiError(409, 'CHURCHY_SETUP_CHANGED');
      }
    }
    const nextCards = cards.map((entry) => entry.playerId === playerId ? { ...entry,
      holes: entry.holes.map((hole) => hole.number === holeNumber ? { ...hole, score: savedScore } : hole) } : entry);
    if (!dotsCalls && hasDotsCallPolicy(nextCards)) {
      murphyRoundScores(await this.projection(state.workspace, state.round, nextCards, state, state.games), true, true, false);
    }
    for (const game of state.games?.games ?? []) {
      if (game.kind !== 'dots' && game.kind !== 'churchy') continue;
      if (game.kind === 'churchy' && !this.churchieEnabled()) continue;
      const previous = game.kind === 'dots' ? dotsRecordsFor(game, state.round.groups, cards)
        : churchyV3Records(game, state.round.groups, cards);
      const records = game.kind === 'dots' ? dotsRecordsFor(game, state.round.groups, nextCards)
        : churchyV3Records(game, state.round.groups, nextCards);
      if (dotsAutomaticWriteConflicts(game, dotRound(state.round, cards), dotRound(state.round, nextCards), previous, records).length) {
        throw new ApiError(409, game.kind === 'dots' ? 'DOTS_SETUP_CHANGED' : 'CHURCHY_SETUP_CHANGED');
      }
    }
    const recordedAt = new Date().toISOString();
    const actor = scoreActor(identity);
    const dotAwardAudit = buildDotAwardAudit(state.games?.games ?? [], state.round, state.round,
      cards, nextCards, state.games?.etag ?? null);
    const change: ScoreChange = {
      id: requestId, eventId, roundId, playerId, holeNumber, before: before.score, after: savedScore,
      expectedEtag, ...(state.round.inputRevision ? { expectedInputRevision: state.round.inputRevision } : {}), recordedAt, recordedBy: actor,
      ...(dotAwardAudit.length ? { dotAwardAudit } : {}),
    };
    const updated: StoredCard = {
      playerId: card.playerId, displayName: card.displayName, updatedAt: recordedAt,
      holes: card.holes.map((hole) => hole.number === holeNumber ? { number: holeNumber, score: savedScore } : hole),
    };
    const entity = { partitionKey: eventId, rowKey: cardKey(roundId, playerId),
      content: await stagePrivateContent(this.table, eventId, cardKey(roundId, playerId), identity, canonical(updated)) };
    const changeContent = await stagePrivateContent(this.table, eventId, `score-change:${requestId}`, identity, canonical(change));
    const actions: TransactionAction[] = [
      ['update', { partitionKey: eventId, rowKey: 'event', scoresUpdatedAt: recordedAt }, 'Merge', { etag: state.summary.etag }],
      expectedEtag === null ? ['create', entity] : ['update', entity, 'Replace', { etag: expectedEtag }],
      ['create', {
        partitionKey: eventId, rowKey: `score-change:${requestId}`, kind: 'score-change', roundId, playerId, requestHash, content: changeContent,
      }],
    ];
    if (!sameKpEntry(savedScore.kp, before.score.kp) && savedScore.kp?.kind === 'measured') {
      // A measurement identity is single-use, even after clearing/restoring its old value.
      // This prevents a caller from resurrecting an earlier tie proof.
      actions.push(['create', { partitionKey: eventId, rowKey: `kp-measurement:${savedScore.kp.measurementId}`,
        roundId, playerId, holeNumber, requestId }]);
    }
    // Public authority is the active event itself, already conditionally updated above.
    // Account and tester writes still check their actual independent grant in this transaction.
    if (!('kind' in identity) || identity.kind === 'tester-link') {
      actions.splice(1, 0, ['update', 'kind' in identity
        ? { partitionKey: eventId, rowKey: testerLinkKey(identity.linkId), scoreRevision: requestId }
        : { partitionKey: eventId, rowKey: `member:${identity.objectId}`, ...actor, role: grant.role },
      'Merge', { etag: grant.etag }]);
    }
    if (!state.lock) {
      const savedRound = await optionalRow(this.table, eventId, `round:${roundId}`);
      if (!savedRound) throw new ApiError(409, 'SCORECARD_CHANGED');
      const captureKey = `index-capture:${roundId}`;
      const capture = {
        kind: 'index-capture', version: 1, eventId, roundId, requestId, recordedAt, recordedBy: actor,
        players: state.round.players.map((entry) => ({ playerId: entry.playerId, handicapIndex: entry.handicapIndex ?? null })),
      };
      const roundContent = await stagePrivateContent(this.table, eventId, `round:${roundId}`, identity, canonical(state.round));
      const captureContent = await stagePrivateContent(this.table, eventId, captureKey, identity, canonical(capture));
      actions.push(
        ['update', { partitionKey: eventId, rowKey: `round:${roundId}`, content: roundContent }, 'Merge', { etag: revision(savedRound) }],
        ['create', { partitionKey: eventId, rowKey: captureKey, content: captureContent }],
      );
      const lock: ScoringLock = {
        kind: 'score-lock', eventId, roundId, requestId, startedAt: recordedAt, startedBy: actor, writtenPlayerIds: [playerId],
      };
      actions.push(['create', { partitionKey: eventId, rowKey: `score-lock:${roundId}`,
        content: await stagePrivateContent(this.table, eventId, `score-lock:${roundId}`, identity, canonical(lock)) }]);
    } else if (!state.lock.writtenPlayerIds.includes(playerId)) {
      const lock: ScoringLock = {
        kind: state.lock.kind, eventId, roundId, requestId: state.lock.requestId,
        startedAt: state.lock.startedAt, startedBy: state.lock.startedBy,
        writtenPlayerIds: [...state.lock.writtenPlayerIds, playerId],
      };
      actions.push(['update', {
        partitionKey: eventId, rowKey: `score-lock:${roundId}`,
        content: await stagePrivateContent(this.table, eventId, `score-lock:${roundId}`, identity, canonical(lock)),
      }, 'Replace', { etag: state.lock.etag }]);
    }
    // Staging a large lock may take time. Expiry is rechecked at the publication boundary.
    if ('kind' in identity && identity.kind === 'tester-link' && (!state.testerLink || !activeTesterLink(state.testerLink, identity))) {
      throw new ApiError(403, 'TESTER_ACCESS_ENDED');
    }
    try { await this.table.submitTransaction(actions); }
    catch (error) {
      // Transport failures may occur after commit; the immutable receipt is the authoritative acknowledgement.
      const committed = await this.replay(identity, eventId, roundId, playerId, holeNumber, originalScore, expectedEtag, requestId, inputRevision);
      if (committed) return committed;
      if (isConflict(error)) throw new ApiError(409, 'SCORECARD_CHANGED');
      throw error;
    }
    return this.acknowledgement(identity, change);
  }

  private requireCoexistence(state: Awaited<ReturnType<TableScoreStore['snapshot']>>, cards: readonly Scorecard[],
    playerId: string, holeNumber: number, score: HoleScore, supported: boolean): void {
    const next = cards.map((card) => card.playerId === playerId ? { ...card,
      holes: card.holes.map((hole) => hole.number === holeNumber ? { ...hole, score } : hole) } : card);
    for (const game of state.games?.games ?? []) {
      if (game.kind !== 'dots' && game.kind !== 'churchy') continue;
      if (game.kind === 'churchy' && !this.churchieEnabled()) continue;
      const previous = game.kind === 'dots' ? dotsRecordsFor(game, state.round.groups, cards)
        : churchyV3Records(game, state.round.groups, cards);
      const records = game.kind === 'dots' ? dotsRecordsFor(game, state.round.groups, next)
        : churchyV3Records(game, state.round.groups, next);
      if (dotsCoexistenceWriteConflicts(game, dotRound(state.round, cards), dotRound(state.round, next), previous, records).length) {
        if (!supported) throw new DotsCoexistenceClientUpdateRequired();
        throw new ApiError(409, game.kind === 'dots' ? 'DOTS_SETUP_CHANGED' : 'CHURCHY_SETUP_CHANGED');
      }
    }
  }

  async receiveGameScore(identity: ScoreActor, eventId: string, roundId: string, playerId: string, holeNumber: number,
    body: unknown, expected: string | null, requestId: string, stringRules = true, dotsCalls = true, categorySweeps = true, churchieNames = true, sweepRules = true, dotCoexistence = true, gameHandicaps = true, gameCalculations = true, wolfOrders = true, dotsHighLow = true, dotsRulesV3 = true) {
    await this.requireCalculationWriter(identity, eventId, roundId, gameCalculations);
    requirePullyMurphyTargets(body, gameCalculations);
    if (!isUuid(requestId) || !isUuid(playerId) || !Number.isInteger(holeNumber)
      || expected !== null && !isEventRevision(expected)) throw new ApiError(400, 'INVALID_SCORE_WRITE');
    const state = await this.snapshot(identity, eventId, roundId);
    requireWolfOrders(state.games?.games ?? [], wolfOrders);
    requireWolfOrdersInValue(body, wolfOrders);
    requireDotsRulesV3(state.games?.games ?? [], dotsRulesV3);
    requireGameSupport(state.games?.games ?? []);
    requireDotsHighLow(state.games?.games ?? [], dotsHighLow);
    requireDotsRulesV3InValue(body, dotsRulesV3);
    requireDotsHighLowInValue(body, dotsHighLow);
    requireHoganMurphySupport(body);
    requireWolfDeclineSupport(body);
    if (state.summary.status !== 'active') throw new ApiError(409, 'EVENT_ARCHIVED');
    await this.requireScoredEditSupport(eventId, state);
    requireStringRules(state.games?.games ?? [], stringRules);
    requireCategorySweeps(state.games?.games ?? [], categorySweeps);
    requireChurchieNames(state.games?.games ?? [], churchieNames);
    requireSweepRules(state.games?.games ?? [], sweepRules);
    requireGameHandicapRules(state.games?.games ?? [], gameHandicaps);
    if (!sweepRules) requireSweepRulesInValue(body);
    await this.requireDotsCalls(eventId, state, dotsCalls);
    if (!dotsCalls) {
      if (isRecord(body) && isHoleScore(body.score)) requireLegacyDotsCalls([body.score]);
      // Opaque fragments cannot prove that the assembled declaration is legacy-representable.
      if (state.games?.games.some((game) => game.kind === 'dots') && isRecord(body)
        && (Object.hasOwn(body, 'privateUpload') || Object.hasOwn(body, 'privateCommit'))) throw new DotsCallsClientUpdateRequired();
    }
    this.writer(state, playerId);
    if (state.testerLink) throw new ApiError(403, 'MATCH_DECLARATIONS_NOT_ALLOWED');
    if (!state.round.teeProfile.holes.some((hole) => hole.number === holeNumber)
      || !state.round.players.some((player) => player.playerId === playerId)) throw new ApiError(400, 'INVALID_SCORE_WRITE');
    const player = state.round.players.find((entry) => entry.playerId === playerId);
    if (!player) throw new ApiError(404, 'ROUND_PLAYER_NOT_FOUND');
    const card = await this.card(eventId, state.round, player, new Set(state.lock?.writtenPlayerIds));
    let committed = false;
    if (card.etag !== expected) {
      const receipt = await this.receipt(eventId, requestId);
      if (!receipt || receipt.expectedEtag !== expected || receipt.roundId !== roundId || receipt.playerId !== playerId
        || receipt.holeNumber !== holeNumber || !sameScoreActor(receipt.recordedBy, identity)) throw new ApiError(409, 'SCORECARD_CHANGED');
      committed = true;
    }
    if (!committed && isRecord(body) && isHoleScore(body.score)) {
      const prior = card.holes.find((hole) => hole.number === holeNumber);
      if (!prior) throw new ApiError(503, 'INVALID_STORED_SCORECARD');
      const cards = await this.cards(eventId, state.round, state.lock);
      let saved: HoleScore;
      try { saved = preserveScoreExtras(retainMurphyTargets(body.score, prior.score, dotRound(state.round, cards)), prior.score); }
      catch (error) {
        if (error instanceof GameDeclarationConflictError) throw new ApiError(409, error.code);
        throw error;
      }
      requireHoganMurphySupport(saved);
      this.requireCoexistence(state, cards, playerId, holeNumber, saved, dotCoexistence);
    }
    return receivePrivateWrite(this.table, identity, eventId, `game-score:${roundId}:${playerId}:${String(holeNumber)}`, expected, requestId, body);
  }

  async history(identity: ScoreActor, eventId: string, roundId: string, playerId: string, cursor?: string): Promise<ScoreHistoryPage> {
    if (!isUuid(playerId)) throw new ApiError(400, 'INVALID_REQUEST_ID');
    const state = await this.snapshot(identity, eventId, roundId, true);
    if (!state.round.players.some((player) => player.playerId === playerId)) throw new ApiError(404, 'ROUND_PLAYER_NOT_FOUND');
    const result = await page(this.table, `PartitionKey eq '${eventId}' and RowKey ge 'score-change:' and RowKey lt 'score-change;' and kind eq 'score-change' and roundId eq '${roundId}' and playerId eq '${playerId}'`, cursor);
    const changes = await Promise.all(result.rows.map(async (row) => {
      const change = decode(await privateContent(this.table, eventId, String(row.rowKey), row.content), isScoreChange);
      if (row.rowKey !== `score-change:${change.id}` || row.kind !== 'score-change'
        || row.roundId !== roundId || row.playerId !== playerId || change.eventId !== eventId
        || change.roundId !== roundId || change.playerId !== playerId
        || !state.round.teeProfile.holes.some((hole) => hole.number === change.holeNumber)) throw new ApiError(503, 'INVALID_STORED_SCORE_CHANGE');
      return projectChange(change);
    }));
    await this.unchanged(identity, eventId, state);
    return { changes, ...(result.continuationToken ? { continuationToken: result.continuationToken } : {}) };
  }
}
