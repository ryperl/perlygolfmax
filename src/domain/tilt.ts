import { handicapStrokesForHole } from './handicap-strokes.js';
import { maximumExactHoleStrokes } from './scoring.js';
import type { TiltSettings } from './tilt-settings.js';

/** A saved hole disposition. Pickup, X7 and DNF are all `unfinished` and score as a net double bogey. */
export type TiltScore =
  | { readonly kind: 'unplayed' }
  | { readonly kind: 'strokes'; readonly strokes: number }
  | { readonly kind: 'unfinished' };

export interface TiltHoleInput {
  readonly number: number;
  /** The golfer's personal-tee par and stroke index. */
  readonly par: number;
  readonly strokeIndex: number;
  readonly score: TiltScore;
}

export interface TiltPlayerRoundInput {
  readonly playerId: string;
  /** Captured Course Handicap for this round; `null` when it is missing. */
  readonly courseHandicap: number | null;
  /** Holes in the order the golfer's group plays them, which may start on any hole. */
  readonly holes: readonly TiltHoleInput[];
}

export interface TiltRoundInput {
  readonly roundId: string;
  readonly name: string;
  readonly players: readonly TiltPlayerRoundInput[];
}

export type TiltResult = 'albatross' | 'eagle' | 'birdie' | 'par' | 'bogey' | 'double';

export type TiltHole =
  /** Counted: `points` is `basePoints` times the multiplier the golfer had entering the hole. */
  | {
    readonly status: 'scored';
    readonly number: number;
    readonly result: TiltResult;
    readonly unfinished: boolean;
    readonly multiplier: number;
    readonly basePoints: number;
    readonly points: number;
    readonly nextMultiplier: number;
  }
  /** Not yet saved. `multiplier` is known only when every earlier hole is counted. */
  | { readonly status: 'unplayed'; readonly number: number; readonly multiplier: number | null }
  /** Saved, but an earlier hole (or round) is missing, so its multiplier and points are unknown. */
  | { readonly status: 'waiting'; readonly number: number; readonly result: TiltResult }
  /** Saved, but the round's points cannot be calculated (see the round's `reason`). */
  | { readonly status: 'unavailable'; readonly number: number };

export type TiltRoundStatus = 'not-started' | 'in-progress' | 'complete' | 'waiting' | 'unavailable';
export type TiltRoundReason = 'missing-handicap' | 'missing-stroke-index' | 'invalid-par' | 'invalid-score';

export interface TiltPlayerRound {
  readonly roundId: string;
  readonly playerId: string;
  readonly status: TiltRoundStatus;
  readonly reason?: TiltRoundReason;
  /** `null` when an earlier round is still incomplete and the multiplier carries over. */
  readonly startingMultiplier: number | null;
  /** Multiplier for the golfer's next hole, or the round's final multiplier once complete. */
  readonly currentMultiplier: number | null;
  /** Points from counted holes; `null` before the first counted hole or when unavailable. */
  readonly points: number | null;
  readonly holesCounted: number;
  readonly totalHoles: number;
  /** Tiebreaker: saved holes at birdie or better on the scoring basis. */
  readonly birdiesOrBetter: number;
  /** Tiebreaker: counted points on holes 10 to 18. */
  readonly backNinePoints: number;
  readonly holes: readonly TiltHole[];
}

const firstBackNineHole = 10;
const unfinishedScoreToPar = 2;

const resultSteps: Readonly<Record<TiltResult, { readonly points: number; readonly multiplierStep: number }>> = {
  albatross: { points: 16, multiplierStep: 3 },
  eagle: { points: 8, multiplierStep: 2 },
  birdie: { points: 4, multiplierStep: 1 },
  par: { points: 2, multiplierStep: 0 },
  bogey: { points: 0, multiplierStep: 0 },
  double: { points: -4, multiplierStep: 0 },
};

/** Classifies a score relative to par; anything worse than bogey is `double`. */
export function tiltResult(scoreToPar: number): TiltResult {
  if (scoreToPar <= -3) return 'albatross';
  if (scoreToPar === -2) return 'eagle';
  if (scoreToPar === -1) return 'birdie';
  if (scoreToPar === 0) return 'par';
  if (scoreToPar === 1) return 'bogey';
  return 'double';
}

export function tiltBasePoints(result: TiltResult, negativePoints: boolean): number {
  const points = resultSteps[result].points;
  if (points < 0 && !negativePoints) return 0;
  return points;
}

/** Birdie +1, eagle +2, albatross +3, anything else back to 1x; never above the cap. */
export function nextTiltMultiplier(current: number, result: TiltResult, cap: number | null): number {
  const step = resultSteps[result].multiplierStep;
  if (step === 0) return 1;
  const raised = current + step;
  if (cap === null) return raised;
  return Math.min(raised, cap);
}

/** Applies a whole-percent allowance to Course Handicap, rounding exact halves up (toward +infinity). */
export function tiltPlayingHandicap(courseHandicap: number, allowancePercent: number): number {
  return Math.floor((2 * courseHandicap * allowancePercent + 100) / 200);
}

function isValidStrokes(strokes: number): boolean {
  return Number.isSafeInteger(strokes) && strokes >= 1 && strokes <= maximumExactHoleStrokes;
}

/** Gross play receives no strokes; `null` handicap means gross. */
function strokesReceived(hole: TiltHoleInput, handicap: number | null, holeCount: number): number {
  if (handicap === null) return 0;
  return handicapStrokesForHole(handicap, hole.strokeIndex, holeCount);
}

/** How a saved hole scores on the chosen basis; `null` for unplayed holes. */
function holeResult(hole: TiltHoleInput, handicap: number | null, holeCount: number): TiltResult | null {
  if (hole.score.kind === 'unplayed') return null;
  if (hole.score.kind === 'unfinished') return tiltResult(unfinishedScoreToPar);
  const received = strokesReceived(hole, handicap, holeCount);
  return tiltResult(hole.score.strokes - received - hole.par);
}

function isUsableCourseHandicap(courseHandicap: number | null): boolean {
  return courseHandicap !== null && Number.isSafeInteger(courseHandicap);
}

/** The playing handicap for net rounds; `null` for gross rounds or a missing Course Handicap. */
function roundHandicap(settings: TiltSettings, player: TiltPlayerRoundInput): number | null {
  if (settings.scoreBasis === 'gross') return null;
  if (player.courseHandicap === null) return null;
  return tiltPlayingHandicap(player.courseHandicap, settings.handicapAllowancePercent);
}

/**
 * Net strokes need a complete allocation: each stroke index from 1 to the hole count exactly once, the same rule
 * as `hasStrokeAllocation` in tees.ts. Duplicates would hand out extra strokes.
 */
function hasCompleteStrokeAllocation(player: TiltPlayerRoundInput): boolean {
  const holeCount = player.holes.length;
  const indexes = player.holes.map((hole) => hole.strokeIndex);
  const inRange = indexes.every((index) => Number.isSafeInteger(index) && index >= 1 && index <= holeCount);
  return inRange && new Set(indexes).size === holeCount;
}

function hasInvalidScore(player: TiltPlayerRoundInput): boolean {
  return player.holes.some((hole) => hole.score.kind === 'strokes' && !isValidStrokes(hole.score.strokes));
}

/** A saved hole needs a whole, positive par; otherwise its result would be guessed. */
function hasInvalidPar(player: TiltPlayerRoundInput): boolean {
  return player.holes.some((hole) => hole.score.kind !== 'unplayed'
    && !(Number.isSafeInteger(hole.par) && hole.par >= 1));
}

function hasSavedHole(player: TiltPlayerRoundInput): boolean {
  return player.holes.some((hole) => hole.score.kind !== 'unplayed');
}

function unavailableRound(roundId: string, player: TiltPlayerRoundInput, startingMultiplier: number | null,
  reason: TiltRoundReason): TiltPlayerRound {
  return {
    roundId, playerId: player.playerId, status: 'unavailable', reason, startingMultiplier,
    currentMultiplier: null, points: null, holesCounted: 0, totalHoles: player.holes.length,
    birdiesOrBetter: 0, backNinePoints: 0,
    holes: player.holes.map((hole): TiltHole => {
      if (hole.score.kind === 'unplayed') return { status: 'unplayed', number: hole.number, multiplier: null };
      return { status: 'unavailable', number: hole.number };
    }),
  };
}

function isBirdieOrBetter(result: TiltResult): boolean {
  return result === 'birdie' || result === 'eagle' || result === 'albatross';
}

/** Walks the golfer's holes in playing order, carrying the multiplier until the first unplayed hole. */
function scoreHoles(settings: TiltSettings, player: TiltPlayerRoundInput, handicap: number | null,
  startingMultiplier: number | null) {
  const holes: TiltHole[] = [];
  let multiplier = startingMultiplier;
  for (const hole of player.holes) {
    const result = holeResult(hole, handicap, player.holes.length);
    if (result === null) {
      holes.push({ status: 'unplayed', number: hole.number, multiplier });
      multiplier = null;
      continue;
    }
    if (multiplier === null) {
      holes.push({ status: 'waiting', number: hole.number, result });
      continue;
    }
    const basePoints = tiltBasePoints(result, settings.negativePoints);
    const nextMultiplier = nextTiltMultiplier(multiplier, result, settings.multiplierCap);
    holes.push({
      status: 'scored', number: hole.number, result, unfinished: hole.score.kind === 'unfinished',
      multiplier, basePoints, points: basePoints * multiplier, nextMultiplier,
    });
    multiplier = nextMultiplier;
  }
  return holes;
}

function currentMultiplierAfter(holes: readonly TiltHole[], startingMultiplier: number | null): number | null {
  const firstUncounted = holes.find((hole) => hole.status !== 'scored');
  if (firstUncounted?.status === 'unplayed') return firstUncounted.multiplier;
  if (firstUncounted?.status === 'waiting') return null;
  const last = holes.at(-1);
  if (last?.status === 'scored') return last.nextMultiplier;
  return startingMultiplier;
}

function roundStatus(holes: readonly TiltHole[], startingMultiplier: number | null): TiltRoundStatus {
  const saved = holes.filter((hole) => hole.status !== 'unplayed').length;
  if (saved === 0) return 'not-started';
  if (startingMultiplier === null) return 'waiting';
  if (holes.every((hole) => hole.status === 'scored')) return 'complete';
  return 'in-progress';
}

/**
 * Scores one golfer's round. `startingMultiplier` is 1 for a reset round, the previous round's final multiplier
 * when it carries over, or `null` when that earlier round is not complete yet.
 */
export function scoreTiltRound(settings: TiltSettings, roundId: string, player: TiltPlayerRoundInput,
  startingMultiplier: number | null): TiltPlayerRound {
  if (hasInvalidScore(player)) return unavailableRound(roundId, player, startingMultiplier, 'invalid-score');
  if (hasInvalidPar(player)) return unavailableRound(roundId, player, startingMultiplier, 'invalid-par');
  const isNet = settings.scoreBasis === 'net';
  // Missing net inputs only matter once the golfer has a score to net. Plus (negative) handicaps are valid.
  if (isNet && !isUsableCourseHandicap(player.courseHandicap) && hasSavedHole(player)) {
    return unavailableRound(roundId, player, startingMultiplier, 'missing-handicap');
  }
  if (isNet && hasSavedHole(player) && !hasCompleteStrokeAllocation(player)) {
    return unavailableRound(roundId, player, startingMultiplier, 'missing-stroke-index');
  }
  const holes = scoreHoles(settings, player, roundHandicap(settings, player), startingMultiplier);
  const counted = holes.filter((hole) => hole.status === 'scored');
  const results = holes.flatMap((hole) => (hole.status === 'scored' || hole.status === 'waiting' ? [hole.result] : []));
  const backNine = counted.filter((hole) => hole.number >= firstBackNineHole);
  return {
    roundId,
    playerId: player.playerId,
    status: roundStatus(holes, startingMultiplier),
    startingMultiplier,
    currentMultiplier: currentMultiplierAfter(holes, startingMultiplier),
    points: counted.length === 0 ? null : counted.reduce((sum, hole) => sum + hole.points, 0),
    holesCounted: counted.length,
    totalHoles: holes.length,
    birdiesOrBetter: results.filter(isBirdieOrBetter).length,
    backNinePoints: backNine.reduce((sum, hole) => sum + hole.points, 0),
    holes,
  };
}

/**
 * The multiplier the golfer starts the next round with. A round without scores passes the carry through; an
 * unfinished or unavailable round makes it unknown.
 */
export function tiltCarryAfter(settings: TiltSettings, round: TiltPlayerRound, carried: number | null): number | null {
  if (settings.multiplierBetweenRounds === 'reset') return 1;
  if (round.status === 'not-started') return carried;
  if (round.status !== 'complete') return null;
  return round.currentMultiplier;
}
