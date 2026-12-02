/**
 * Sixes and 3s: High/Low for one saved playing group of exactly four golfers, with partners that
 * rotate every six (Sixes) or three (3s) played holes.
 *
 * - First teams come from a tee flip or an approach rank, chosen in setup. The actual P1-P4 order
 *   is chosen on the group's first played hole and saved once, as an immutable receipt on the
 *   group-first golfer's card. Missing order leaves results pending; partners are never inferred.
 * - Each hole, High compares each pair's higher ball and Low each pair's lower ball. Every winning
 *   teammate earns 1 point per contest. Ties push, with no carry.
 * - With High/Low Sweep on, a pair that wins both contests earns 1 extra point each.
 * - A pickup/X7/DNF loses High to an all-numeric pair; its partner's numeric ball still plays Low.
 *   A contest neither pair can play is unavailable, never a penalty.
 * - Optional stake per point settles once for the group: `(4 * points_i - sum) * stake`.
 *
 * Version 1 has no specials. A linked Dots game adds those, settled once with the Sixes points.
 */
import type { CourseHole } from './catalog.js';
import { calculateDotSettlement } from './dot-settlement.js';
import type { InternalGameSettlement } from './dot-settlement.js';
import type { RoundGameScoringContext } from './game-declarations.js';
import type { DotsGameDefinition } from './dots.js';
import type { CapturedGameHandicap, GameHandicapSettings } from './game-handicaps.js';
import { gameHandicap } from './game-handicaps.js';
import type { GamePlayerResult, GameScoreBasis, GameUnavailableReason, RoundGameResult } from './games.js';
import { handicapStrokesForHole } from './handicap-strokes.js';
import { compareHighLow } from './high-low.js';
import type { PartnerOrderMode, PartnerRotationHole } from './partner-rotation.js';
import { groupFirstPlayedHole, isFourDistinct, partnerRotationHoles, playingCircuit } from './partner-rotation.js';
import type { HoleScore, Scorecard } from './scoring.js';
import type { RoundGroup } from './setup.js';
import { hasStrokeAllocation } from './tees.js';
import { chosenOrder, orderChangeProblem, sameOrderHistory } from './order-history.js';
import type { OrderChangeProblem } from './order-history.js';

export const sixesPlayerCount = 4;

/** The Game type list name for each rotation: Sixes every 6 played holes, 3s every 3. */
export function sixesGameName(rotationHoles: 3 | 6): 'Sixes' | '3s' {
  return rotationHoles === 3 ? '3s' : 'Sixes';
}

export interface SixesGameDefinition extends GameHandicapSettings {
  readonly id: string;
  readonly name: string;
  readonly kind: 'sixes';
  readonly version: 1;
  readonly basis: GameScoreBasis;
  readonly groupNumber: number;
  /** The saved group's four golfers. */
  readonly playerIds: readonly string[];
  /** Partners change every 6 played holes (Sixes) or every 3 (3s). */
  readonly rotationHoles: 3 | 6;
  /** How the first teams are chosen: tee flip (12/34 first) or approach rank (14/23 first). */
  readonly orderMode: PartnerOrderMode;
  /** One extra point to each teammate when the same pair wins both High and Low. */
  readonly highLowSweep: boolean;
  /** Exact US cents per point; null or 0 plays for points only. */
  readonly stakeMinor: number | null;
  /**
   * The P1-P4 orders used before each order change made after scoring started, oldest first. Once present,
   * P1-P4 is `playerIds`; the saved receipt still fixes the hole the rotation starts on.
   */
  readonly earlierOrders?: readonly (readonly string[])[];
  readonly format?: never;
  readonly teams?: never;
  readonly preset?: never;
  readonly points?: never;
  readonly handicapAllowancePercent?: never;
}

/** The P1-P4 order, saved once on the group's first played hole. */
export interface SixesOrderReceipt {
  readonly playerIds: readonly string[];
  /** Set by the server when the order was saved after the group already had scores. */
  readonly recordedLate?: true;
}

/** A Sixes declaration on the group-first golfer's card. Version 1 only carries the order. */
export interface SixesHoleRecord {
  readonly number: number;
  readonly gameId: string;
  /** The game configuration revision the scorer saw, so a changed setup is refused. */
  readonly gameEtag: string;
  readonly order: SixesOrderReceipt;
}

export interface SixesContest {
  readonly kind: 'high' | 'low';
  readonly status: 'won' | 'tied' | 'pending' | 'unavailable';
  readonly winnerIds: readonly string[];
  /** The compared ball for each pair (net when the game is net). */
  readonly aScore: number | null;
  readonly bScore: number | null;
}

export interface SixesHolePoints {
  readonly playerId: string;
  readonly points: number;
}

export interface SixesHole {
  readonly number: number;
  readonly status: 'complete' | 'pending' | 'unavailable';
  /** The two current pairs once the order is known; empty otherwise. */
  readonly sides: readonly (readonly string[])[];
  readonly contests: readonly SixesContest[];
  /** True when a High/Low Sweep point was awarded on this hole. */
  readonly sweep: boolean;
  /** One entry per golfer once the hole is complete; empty otherwise. */
  readonly points: readonly SixesHolePoints[];
}

export interface SixesResults {
  readonly version: 1;
  readonly groupNumber: number;
  readonly rotationHoles: 3 | 6;
  /** `stale-group` means the saved group no longer matches the game's four golfers. */
  readonly status: 'ready' | 'stale-group';
  /** The hole the rotation starts on: the receipt's hole, else the first played hole. */
  readonly firstHole: number | null;
  readonly order?: SixesOrderReceipt;
  /** Holes in the group's playing order, starting from `firstHole`. */
  readonly holes: readonly SixesHole[];
}

export interface SixesPlayer {
  readonly playerId: string;
  readonly displayName: string;
  /** The golfer's personal (or default) tee layout. */
  readonly layout: readonly CourseHole[];
  /** Game handicap for net play; null for gross; a reason when it cannot be known. */
  readonly handicap: number | null | GameUnavailableReason;
}

/** The parts of a golfer's tee that Sixes needs. */
export interface SixesTee {
  readonly holes: readonly CourseHole[];
  readonly strokeAllocation: boolean;
}

/** The round facts Sixes reads: hole numbers, saved groups and saved cards. */
export interface SixesRoundInput {
  readonly layoutNumbers: readonly number[];
  readonly groups: readonly RoundGroup[];
  readonly cards: readonly Scorecard[];
}

/** True when two Sixes definitions are identical in every setting that affects scoring or money. */
export function sameSixesDefinition(left: SixesGameDefinition, right: SixesGameDefinition): boolean {
  const samePlayers = left.playerIds.length === right.playerIds.length
    && left.playerIds.every((id, index) => id === right.playerIds[index]);
  return left.id === right.id && left.name === right.name
    && left.basis === right.basis && left.handicapRule === right.handicapRule
    && left.groupNumber === right.groupNumber && left.rotationHoles === right.rotationHoles
    && left.orderMode === right.orderMode && left.highLowSweep === right.highLowSweep
    && left.stakeMinor === right.stakeMinor && samePlayers
    && sameOrderHistory(left.earlierOrders, right.earlierOrders);
}

/** True when the saved group still holds exactly the game's four golfers. */
export function sixesGroupMatches(game: SixesGameDefinition, groups: readonly RoundGroup[]): boolean {
  const group = groups.find((entry) => entry.number === game.groupNumber);
  if (!group || !isFourDistinct(group.playerIds) || !isFourDistinct(game.playerIds)) return false;
  return group.playerIds.every((id) => game.playerIds.includes(id));
}

/** The golfer whose card carries the group's Sixes receipt: the saved group's first golfer. */
export function sixesAnchorPlayerId(game: SixesGameDefinition, groups: readonly RoundGroup[]): string | undefined {
  return groups.find((group) => group.number === game.groupNumber)?.playerIds[0];
}

/** Every Sixes record for this game on the group-first golfer's card. */
export function sixesRecordsFor(game: SixesGameDefinition, groups: readonly RoundGroup[],
  cards: readonly Scorecard[]): readonly SixesHoleRecord[] {
  const anchor = cards.find((card) => card.playerId === sixesAnchorPlayerId(game, groups));
  if (!anchor) return [];
  return anchor.holes.flatMap((hole) => hole.score.sixes?.filter((record) => record.gameId === game.id) ?? []);
}

/** The group's circuit and the hole its rotation starts on. */
export function sixesCircuit(game: SixesGameDefinition, round: SixesRoundInput): readonly number[] {
  const group = round.groups.find((entry) => entry.number === game.groupNumber);
  return playingCircuit(round.layoutNumbers, group);
}

/** The group's first played hole, where the P1-P4 order belongs when none is saved yet. */
export function sixesFirstPlayedHole(game: SixesGameDefinition, round: SixesRoundInput): number | null {
  const group = round.groups.find((entry) => entry.number === game.groupNumber);
  return groupFirstPlayedHole(sixesCircuit(game, round), group, round.cards);
}

export interface SixesRotation {
  readonly firstHole: number | null;
  readonly order?: SixesOrderReceipt;
  readonly holes: readonly PartnerRotationHole[];
}

/**
 * The P1-P4 order in use: the saved receipt's, or after an order change the game's saved player order. The
 * receipt keeps its late-recovery mark; a changed order has none.
 */
function currentOrder(game: SixesGameDefinition, receipt: SixesHoleRecord | undefined): SixesOrderReceipt | undefined {
  if (!receipt) return undefined;
  if (game.earlierOrders?.length) return { playerIds: game.playerIds };
  return receipt.order;
}

/** The partner schedule from the saved receipt. A saved receipt fixes the cycle origin for good. */
export function sixesRotation(game: SixesGameDefinition, round: SixesRoundInput): SixesRotation {
  const circuit = sixesCircuit(game, round);
  const receipts = sixesRecordsFor(game, round.groups, round.cards);
  const receipt = receipts[0];
  const order = currentOrder(game, receipt);
  const firstHole = receipt?.number ?? sixesFirstPlayedHole(game, round);
  const receiptFits = !receipt || isFourDistinct(receipt.order.playerIds)
    && receipt.order.playerIds.every((id) => game.playerIds.includes(id)) && circuit.includes(receipt.number);
  const valid = sixesGroupMatches(game, round.groups) && receipts.length <= 1 && circuit.length > 0
    && new Set(circuit).size === circuit.length && receiptFits;
  const holes = partnerRotationHoles({ circuit, firstHole, order: order?.playerIds, valid,
    rotationHoles: game.rotationHoles, orderMode: game.orderMode });
  return { firstHole, ...(order ? { order } : {}), holes };
}

/** The P1-P4 order a Sixes game uses now, or null while it is still to be chosen on the first played hole. */
export function currentSixesOrder(game: SixesGameDefinition, round: SixesRoundInput): readonly string[] | null {
  return sixesRotation(game, round).order?.playerIds ?? null;
}

/** Checks the order history of a Sixes game saved after `previous` (see `orderChangeProblem`). */
export function sixesOrderProblem(previous: SixesGameDefinition, next: SixesGameDefinition, round: SixesRoundInput,
  scoringStarted: boolean): OrderChangeProblem | null {
  return orderChangeProblem(previous, next, currentSixesOrder(previous, round), scoringStarted);
}

/** Returns `next` ready to save after `previous`, where `next.playerIds` is the P1-P4 order the scorer chose. */
export function withSixesOrder(previous: SixesGameDefinition, next: SixesGameDefinition, round: SixesRoundInput,
  scoringStarted: boolean): SixesGameDefinition {
  const chosen = chosenOrder(previous, next.playerIds, currentSixesOrder(previous, round), scoringStarted);
  if (chosen.earlierOrders?.length) return { ...next, playerIds: chosen.playerIds, earlierOrders: chosen.earlierOrders };
  const { earlierOrders: _replaced, ...original } = next;
  void _replaced;
  return { ...original, playerIds: chosen.playerIds };
}

/** How one golfer's hole plays: a ball to compare, a pickup with no ball, or not known yet. */
type BallOutcome =
  | { readonly kind: 'ball'; readonly value: number }
  | { readonly kind: 'no-ball' }
  | { readonly kind: 'pending' }
  | { readonly kind: 'unavailable' };

function ballOutcome(score: HoleScore | undefined, hole: CourseHole | undefined, handicap: number | null,
  basis: GameScoreBasis, layoutLength: number): BallOutcome {
  if (!score || !hole) return { kind: 'unavailable' };
  if (score.kind === 'unplayed') return { kind: 'pending' };
  if (score.kind !== 'strokes') return { kind: 'no-ball' };
  if (basis === 'gross') return { kind: 'ball', value: score.strokes };
  if (handicap === null) return { kind: 'unavailable' };
  const received = handicapStrokesForHole(handicap, hole.allocation, layoutLength);
  return { kind: 'ball', value: score.strokes - received };
}

interface PreparedPlayer {
  readonly player: SixesPlayer;
  readonly card: Scorecard | undefined;
  readonly reason: GameUnavailableReason | undefined;
  readonly handicap: number | null;
}

function unresolvedHole(number: number, status: 'pending' | 'unavailable',
  sides: readonly (readonly string[])[] = []): SixesHole {
  const contests = (['high', 'low'] as const).map((kind): SixesContest => ({
    kind, status, winnerIds: [], aScore: null, bScore: null,
  }));
  return { number, status, sides, contests, sweep: false, points: [] };
}

function contest(kind: 'high' | 'low', a: readonly string[], b: readonly string[],
  balls: ReadonlyMap<string, number>): SixesContest {
  const numeric = (ids: readonly string[]) => ids.flatMap((id) => {
    const value = balls.get(id);
    return value === undefined ? [] : [value];
  });
  const compared = compareHighLow(kind, numeric(a), a.length, numeric(b), b.length);
  let winnerIds: readonly string[] = [];
  if (compared.winner === 'a') winnerIds = a;
  if (compared.winner === 'b') winnerIds = b;
  return { kind, status: compared.status, winnerIds, aScore: compared.aScore, bScore: compared.bScore };
}

function sameWinners(high: SixesContest, low: SixesContest): boolean {
  if (high.status !== 'won' || low.status !== 'won') return false;
  return high.winnerIds.length > 0 && high.winnerIds.every((id) => low.winnerIds.includes(id));
}

/** 1 point per contest won, plus 1 when this golfer's pair swept (the Sweep winners are the High winners). */
function holePoints(game: SixesGameDefinition, high: SixesContest, low: SixesContest,
  sweep: boolean): readonly SixesHolePoints[] {
  return game.playerIds.map((playerId) => {
    const won = [high, low].filter((entry) => entry.winnerIds.includes(playerId)).length;
    const sweepPoint = sweep && high.winnerIds.includes(playerId) ? 1 : 0;
    return { playerId, points: won + sweepPoint };
  });
}

function scoreHole(game: SixesGameDefinition, rotation: PartnerRotationHole,
  prepared: readonly PreparedPlayer[]): SixesHole {
  const { number } = rotation;
  if (rotation.status !== 'ready') return unresolvedHole(number, rotation.status);
  const [a, b] = rotation.sides;
  if (!a || !b) return unresolvedHole(number, 'unavailable');
  const balls = new Map<string, number>();
  let pending = false;
  for (const { player, card, reason, handicap } of prepared) {
    if (reason) return unresolvedHole(number, 'unavailable', rotation.sides);
    const score = card?.holes.find((entry) => entry.number === number)?.score;
    const tee = player.layout.find((entry) => entry.number === number);
    const outcome = ballOutcome(score, tee, handicap, game.basis, player.layout.length);
    if (outcome.kind === 'unavailable') return unresolvedHole(number, 'unavailable', rotation.sides);
    if (outcome.kind === 'pending') pending = true;
    if (outcome.kind === 'ball') balls.set(player.playerId, outcome.value);
  }
  if (pending) return unresolvedHole(number, 'pending', rotation.sides);
  const high = contest('high', a, b, balls);
  const low = contest('low', a, b, balls);
  const sweep = game.highLowSweep && sameWinners(high, low);
  const points = holePoints(game, high, low, sweep);
  return { number, status: 'complete', sides: rotation.sides, contests: [high, low], sweep, points };
}

function sumPoints(holes: readonly { readonly points: number | null }[]): number | null {
  const scored = holes.filter((hole) => hole.points !== null);
  if (!scored.length) return null;
  return scored.reduce((sum, hole) => sum + (hole.points ?? 0), 0);
}

/** Holes in printed order, so scorecard rows line up with every other game. */
function byHoleNumber(holes: readonly SixesHole[]): readonly SixesHole[] {
  return [...holes].sort((left, right) => left.number - right.number);
}

function playerResult(prepared: PreparedPlayer, holes: readonly SixesHole[]): GamePlayerResult {
  const { player, reason, handicap } = prepared;
  const holeResults = byHoleNumber(holes).map((hole) => {
    const tee = player.layout.find((entry) => entry.number === hole.number);
    let strokesReceived: number | null = null;
    if (handicap !== null && tee) strokesReceived = handicapStrokesForHole(handicap, tee.allocation, player.layout.length);
    const points = hole.points.find((entry) => entry.playerId === player.playerId)?.points ?? null;
    return { number: hole.number, points, strokesReceived };
  });
  const holesScored = holes.filter((hole) => hole.status === 'complete').length;
  let status: GamePlayerResult['status'] = 'in-progress';
  if (reason || holes.some((hole) => hole.status === 'unavailable')) status = 'unavailable';
  else if (holesScored === holes.length) status = 'complete';
  return {
    playerId: player.playerId, displayName: player.displayName, playingHandicap: reason ? null : handicap,
    status, ...(reason ? { unavailableReason: reason } : {}),
    holes: holeResults, holesScored, totalHoles: holes.length,
    frontPoints: sumPoints(holeResults.filter((hole) => hole.number <= 9)),
    backPoints: sumPoints(holeResults.filter((hole) => hole.number > 9)),
    totalPoints: sumPoints(holeResults),
  };
}

function prepare(game: SixesGameDefinition, players: readonly SixesPlayer[],
  cards: readonly Scorecard[]): readonly PreparedPlayer[] {
  const golfers = game.playerIds.flatMap((id) => players.filter((player) => player.playerId === id));
  return golfers.map((player) => {
    const card = cards.find((entry) => entry.playerId === player.playerId);
    let reason: GameUnavailableReason | undefined;
    if (typeof player.handicap === 'string') reason = player.handicap;
    else if (!card) reason = 'missing-score-data';
    const handicap = typeof player.handicap === 'number' ? player.handicap : null;
    return { player, card, reason, handicap };
  });
}

/** Calculates a Sixes game from saved scorecards and the saved order receipt. Never reads drafts. */
export function calculateSixes(game: SixesGameDefinition, players: readonly SixesPlayer[],
  round: SixesRoundInput): RoundGameResult {
  const prepared = prepare(game, players, round.cards);
  const ready = sixesGroupMatches(game, round.groups) && prepared.length === sixesPlayerCount;
  const rotation = sixesRotation(game, round);
  const holes = rotation.holes.map((hole) => {
    if (!ready) return unresolvedHole(hole.number, 'unavailable');
    return scoreHole(game, hole, prepared);
  });
  const sixes: SixesResults = { version: 1, groupNumber: game.groupNumber, rotationHoles: game.rotationHoles,
    status: ready ? 'ready' : 'stale-group', firstHole: rotation.firstHole,
    ...(rotation.order ? { order: rotation.order } : {}), holes };
  return {
    gameId: game.id, kind: 'sixes', version: 1, sixes,
    players: prepared.map((entry) => playerResult(entry, holes)),
  };
}

/** The game handicap for one golfer: none for gross, otherwise the shared full-CH or strokes-off rule. */
export function sixesHandicap(game: SixesGameDefinition, playerId: string, tee: SixesTee,
  captured: readonly CapturedGameHandicap[], groups: readonly RoundGroup[]): SixesPlayer['handicap'] {
  if (game.basis === 'gross') return null;
  if (!hasStrokeAllocation(tee)) return 'missing-stroke-index';
  return gameHandicap(game.handicapRule ?? 'full-course-v1', playerId, captured, groups);
}

/**
 * Recalculates Sixes from a published round, so the browser can confirm the server's result
 * exactly. Display names come from the server's own result, because catalog renames are resolved
 * there and are not a scoring input.
 */
export function calculateSixesFromScores(game: SixesGameDefinition, round: RoundGameScoringContext,
  displayNames: ReadonlyMap<string, string> = new Map()): RoundGameResult {
  const captured = (round.courseHandicaps ?? []).map((entry): CapturedGameHandicap => ({
    playerId: entry.playerId, handicap: entry.courseHandicap ?? entry.unavailableReason ?? null,
  }));
  const players = round.cards.map((card): SixesPlayer => {
    const personal = round.playerTees?.find((entry) => entry.playerId === card.playerId)?.profile;
    const tee: SixesTee = personal ?? { holes: round.layout, strokeAllocation: round.teeStrokeAllocation === true };
    return {
      playerId: card.playerId, displayName: displayNames.get(card.playerId) ?? card.displayName, layout: tee.holes,
      handicap: sixesHandicap(game, card.playerId, tee, captured, round.groups),
    };
  });
  const layoutNumbers = [...round.layout].map((hole) => hole.number).sort((left, right) => left - right);
  return calculateSixes(game, players, { layoutNumbers, groups: round.groups, cards: round.cards });
}

/**
 * Settles a Sixes stake once for the group with the shared exact-cents formula
 * `(4 * points - sum of points) * stake`. Blank or zero stake plays for points only.
 */
/** A Dots game linked to this Sixes game: its specials join the Sixes points in one settlement. */
export interface SixesLinkedDots {
  readonly game: DotsGameDefinition;
  readonly result: RoundGameResult | undefined;
  /** False when the link no longer matches the Sixes foursome or adds a second automatic Sweep. */
  readonly valid: boolean;
}

/**
 * One settlement for the group at the Sixes stake: Sixes points as the base, plus any linked Dots
 * specials. A linked game that is invalid, duplicated or unavailable makes the whole settlement
 * unavailable rather than settling either game alone. Blank or zero stake plays for points only.
 */
export function calculateSixesSettlement(game: SixesGameDefinition, result: RoundGameResult | undefined,
  displayName: (playerId: string) => string, linked?: SixesLinkedDots, duplicateLinks = false): InternalGameSettlement {
  const specialDots = (playerId: string): number | null => {
    if (!linked) return 0;
    return linked.result?.dots?.players.find((player) => player.playerId === playerId)?.totalPoints ?? null;
  };
  const players = game.playerIds.map((playerId) => ({
    playerId,
    displayName: displayName(playerId),
    baseDots: result?.players.find((player) => player.playerId === playerId)?.totalPoints ?? null,
    specialDots: specialDots(playerId),
  }));
  const sixesUnavailable = !result || result.sixes?.status !== 'ready'
    || result.players.some((player) => player.status === 'unavailable');
  const dotsUnavailable = linked !== undefined && (!linked.valid || !linked.result || linked.result.dots?.status === 'unavailable');
  const unavailable = sixesUnavailable || dotsUnavailable || duplicateLinks;
  const sixesComplete = result?.players.every((player) => player.status === 'complete') ?? false;
  const dotsComplete = !linked || linked.result?.dots?.status === 'complete';
  return calculateDotSettlement({ groupNumber: game.groupNumber, gameIds: linked ? [game.id, linked.game.id] : [game.id],
    stakeMinor: game.stakeMinor, complete: !unavailable && sixesComplete && dotsComplete, unavailable, players });
}
