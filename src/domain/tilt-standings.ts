import type { TiltPlayerRound, TiltRoundInput } from './tilt.js';
import { scoreTiltRound, tiltCarryAfter } from './tilt.js';
import type { TiltSettings } from './tilt-settings.js';

export interface TiltRosterPlayer {
  readonly playerId: string;
  readonly displayName: string;
}

export interface TiltEventInput {
  readonly roster: readonly TiltRosterPlayer[];
  /** Rounds in configured order, which is the order a carried multiplier follows (not date order). */
  readonly rounds: readonly TiltRoundInput[];
}

export type TiltStandingStatus = 'not-started' | 'provisional' | 'complete' | 'unavailable';

export interface TiltStanding {
  readonly playerId: string;
  readonly displayName: string;
  readonly status: TiltStandingStatus;
  /** One entry per event round, in configured order. */
  readonly rounds: readonly TiltPlayerRound[];
  /** Points from the counted rounds; `null` when a round is unavailable. */
  readonly total: number | null;
  readonly countedRoundIds: readonly string[];
  /** Rounds with at least one saved hole. */
  readonly roundsPlayed: number;
  readonly birdiesOrBetter: number;
  readonly finalRoundPoints: number | null;
  readonly finalRoundBackNinePoints: number;
  /** Shared by tied golfers; `null` when unranked. */
  readonly place: number | null;
  readonly tied: boolean;
}

export interface TiltStandings {
  readonly roundIds: readonly string[];
  readonly players: readonly TiltStanding[];
  /** True until every golfer has completed every round. Nothing finalizes an event. */
  readonly projected: boolean;
}

function emptyRoundInput(playerId: string) {
  return { playerId, courseHandicap: null, holes: [] };
}

/** Scores every round for one golfer, passing the multiplier along in configured round order. */
function scorePlayerRounds(settings: TiltSettings, rounds: readonly TiltRoundInput[],
  playerId: string): readonly TiltPlayerRound[] {
  const scored: TiltPlayerRound[] = [];
  let carried: number | null = 1;
  for (const round of rounds) {
    const input = round.players.find((player) => player.playerId === playerId) ?? emptyRoundInput(playerId);
    const startingMultiplier = settings.multiplierBetweenRounds === 'reset' ? 1 : carried;
    const result = scoreTiltRound(settings, round.roundId, input, startingMultiplier);
    scored.push(result);
    carried = tiltCarryAfter(settings, result, carried);
  }
  return scored;
}

/**
 * The points a round can contribute, or `null` when it cannot be counted. Only a round without scores gets the
 * configured zero; a round whose points are still unknown (waiting on an earlier hole or round) is never zero.
 */
function countableRoundPoints(settings: TiltSettings, round: TiltPlayerRound): number | null {
  if (round.status === 'not-started') return settings.missedRound === 'zero' ? 0 : null;
  return round.points;
}

function countedRounds(settings: TiltSettings, rounds: readonly TiltPlayerRound[]) {
  const candidates = rounds.flatMap((round) => {
    const points = countableRoundPoints(settings, round);
    return points === null ? [] : [{ roundId: round.roundId, points }];
  });
  if (settings.roundsCounted.kind === 'all') return candidates;
  const bestFirst = [...candidates].sort((left, right) => right.points - left.points);
  return bestFirst.slice(0, settings.roundsCounted.count);
}

function standingStatus(rounds: readonly TiltPlayerRound[]): TiltStandingStatus {
  if (rounds.some((round) => round.status === 'unavailable')) return 'unavailable';
  if (rounds.every((round) => round.status === 'not-started')) return 'not-started';
  if (rounds.every((round) => round.status === 'complete')) return 'complete';
  return 'provisional';
}

function unrankedStanding(settings: TiltSettings, rounds: readonly TiltRoundInput[], player: TiltRosterPlayer) {
  const scored = scorePlayerRounds(settings, rounds, player.playerId);
  const status = standingStatus(scored);
  const counted = countedRounds(settings, scored);
  const finalRound = scored.at(-1);
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    status,
    rounds: scored,
    total: status === 'unavailable' ? null : counted.reduce((sum, round) => sum + round.points, 0),
    countedRoundIds: counted.map((round) => round.roundId),
    roundsPlayed: scored.filter((round) => round.status !== 'not-started').length,
    birdiesOrBetter: scored.reduce((sum, round) => sum + round.birdiesOrBetter, 0),
    finalRoundPoints: finalRound?.points ?? null,
    finalRoundBackNinePoints: finalRound?.backNinePoints ?? 0,
  };
}

type Unranked = ReturnType<typeof unrankedStanding>;

function compareNullableDescending(left: number | null, right: number | null): number {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return right - left;
}

/**
 * Orders golfers best first. With tiebreakers, equal totals compare most birdies-or-better across the event,
 * then the best final-round score, then the final round's back-nine points.
 */
function compareStandings(settings: TiltSettings, left: Unranked, right: Unranked): number {
  const byTotal = compareNullableDescending(left.total, right.total);
  if (byTotal !== 0 || settings.tieHandling === 'split') return byTotal;
  const byBirdies = right.birdiesOrBetter - left.birdiesOrBetter;
  if (byBirdies !== 0) return byBirdies;
  const byFinalRound = compareNullableDescending(left.finalRoundPoints, right.finalRoundPoints);
  if (byFinalRound !== 0) return byFinalRound;
  return right.finalRoundBackNinePoints - left.finalRoundBackNinePoints;
}

/** A golfer needs counted points somewhere before taking a position; saved but uncounted holes are not zero. */
function isRanked(standing: Unranked): boolean {
  if (standing.status === 'unavailable') return false;
  return standing.rounds.some((round) => round.points !== null);
}

function withPlaces(settings: TiltSettings, ordered: readonly Unranked[]): readonly TiltStanding[] {
  const ranked = ordered.filter(isRanked);
  return ordered.map((standing) => {
    if (!isRanked(standing)) return { ...standing, place: null, tied: false };
    const ahead = ranked.filter((other) => compareStandings(settings, other, standing) < 0).length;
    const level = ranked.filter((other) => compareStandings(settings, other, standing) === 0).length;
    return { ...standing, place: ahead + 1, tied: level > 1 };
  });
}

/** Scores the whole event and ranks golfers by counted Tilt points. */
export function calculateTiltStandings(settings: TiltSettings, event: TiltEventInput): TiltStandings {
  const unranked = event.roster.map((player) => unrankedStanding(settings, event.rounds, player));
  const ordered = [...unranked].sort((left, right) => {
    const byRanking = Number(isRanked(right)) - Number(isRanked(left));
    if (byRanking !== 0) return byRanking;
    const byStanding = compareStandings(settings, left, right);
    if (byStanding !== 0) return byStanding;
    return left.displayName.localeCompare(right.displayName);
  });
  return {
    roundIds: event.rounds.map((round) => round.roundId),
    players: withPlaces(settings, ordered),
    projected: unranked.some((standing) => standing.status !== 'complete'),
  };
}

/** True once any golfer has a saved hole in any round; Tilt's scoring settings lock from then on. */
export function tiltScoringStarted(event: TiltEventInput): boolean {
  return event.rounds.some((round) => round.players.some((player) =>
    player.holes.some((hole) => hole.score.kind !== 'unplayed')));
}

export interface TiltRoundRow {
  readonly playerId: string;
  readonly displayName: string;
  readonly round: TiltPlayerRound;
  /** Shared by golfers with equal points; `null` until the golfer has counted points. */
  readonly place: number | null;
}

function roundPoints(row: { readonly round: TiltPlayerRound }): number | null {
  if (row.round.status === 'unavailable') return null;
  return row.round.points;
}

/** One round's leaderboard by that round's Tilt points; equal points share a place. */
export function tiltRoundLeaderboard(standings: TiltStandings, roundId: string): readonly TiltRoundRow[] {
  const rows = standings.players.flatMap((standing) => {
    const round = standing.rounds.find((candidate) => candidate.roundId === roundId);
    return round ? [{ playerId: standing.playerId, displayName: standing.displayName, round }] : [];
  });
  const ordered = [...rows].sort((left, right) => {
    const byPoints = compareNullableDescending(roundPoints(left), roundPoints(right));
    if (byPoints !== 0) return byPoints;
    return left.displayName.localeCompare(right.displayName);
  });
  return ordered.map((row) => {
    const points = roundPoints(row);
    if (points === null) return { ...row, place: null };
    const ahead = ordered.filter((other) => {
      const otherPoints = roundPoints(other);
      return otherPoints !== null && otherPoints > points;
    }).length;
    return { ...row, place: ahead + 1 };
  });
}
