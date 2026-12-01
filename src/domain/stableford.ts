import type { CourseHole, TeeProfile } from './catalog.js';
import type {
  GamePlayerResult, GameUnavailableReason, RoundGameDefinition, RoundGameResult,
  StablefordGameDefinition, StablefordPointsTable, StablefordPreset,
} from './games.js';
import type { Scorecard } from './scoring.js';
import type { RoundPlayerSnapshot, RoundSnapshot } from './setup.js';
import { gameTeamsMatchRoster, isStablefordGame, isTeamGameDefinition } from './games.js';
import { calculateStrokeGameResults } from './stroke-games.js';
import { aggregateTeamGameResults } from './team-games.js';
import { hasStrokeAllocation, playerTee } from './tees.js';
import { calculateChurchieResults } from './churchie.js';
import { calculateNassau } from './nassau.js';
import { nassauRecordsFor } from './game-declarations.js';
import { calculateInternalGameResults } from './internal-games.js';
import { publishedCourseHandicaps } from './playing-handicaps.js';
import { handicapStrokesForHole } from './handicap-strokes.js';
import { gameHandicap } from './game-handicaps.js';
import type { CapturedGameHandicap } from './game-handicaps.js';
import { calculateNines, ninesHandicap } from './nines.js';
import type { NinesGameDefinition, NinesPlayer } from './nines.js';
import { calculateSixes, sixesHandicap } from './sixes.js';
import type { SixesGameDefinition, SixesPlayer } from './sixes.js';
export { handicapStrokesForHole } from './handicap-strokes.js';

export function stablefordPoints(preset: StablefordPreset): StablefordPointsTable {
  const points = preset === 'standard' ? [6, 5, 4, 3, 2, 1, 0] : [8, 5, 2, 0, -1, -2];
  const first = preset === 'standard' ? -4 : -3;
  return {
    rows: points.map((value, index) => ({ scoreToPar: first + index, points: value })),
    betterScorePoints: preset === 'standard' ? 6 : 8,
    worseScorePoints: preset === 'standard' ? 0 : -2,
  };
}

interface Fraction {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

function decimal(value: number): Fraction {
  const [mantissa = '', exponent = '0'] = String(value).split('e');
  const [whole = '', fractional = ''] = mantissa.split('.');
  const scale = fractional.length - Number(exponent);
  const numerator = BigInt(`${whole}${fractional}`);
  return scale >= 0
    ? { numerator, denominator: 10n ** BigInt(scale) }
    : { numerator: numerator * 10n ** BigInt(-scale), denominator: 1n };
}

function add(left: Fraction, right: Fraction): Fraction {
  return {
    numerator: left.numerator * right.denominator + right.numerator * left.denominator,
    denominator: left.denominator * right.denominator,
  };
}

function multiply(left: Fraction, right: Fraction): Fraction {
  return { numerator: left.numerator * right.numerator, denominator: left.denominator * right.denominator };
}

function floorDivide(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  return numerator < 0n && numerator % denominator !== 0n ? quotient - 1n : quotient;
}

// Exact decimal ties round toward positive infinity, including plus handicaps.
function rounded(value: Fraction): bigint {
  return floorDivide(2n * value.numerator + value.denominator, 2n * value.denominator);
}

function unroundedCourseHandicap(index: string, tee: TeeProfile): Fraction | 'invalid-handicap-index' | 'missing-tee-ratings' {
  if (!/^\+?(?:0|[1-9]\d?)(?:\.\d)?$/.test(index)) return 'invalid-handicap-index';
  const count = tee.holes.length;
  const rating = tee.ratings.find((candidate) => candidate.type === 'Total');
  if (!rating || !Number.isFinite(rating.course) || rating.course <= 0
    || !Number.isFinite(rating.slope) || rating.slope <= 0) return 'missing-tee-ratings';
  let handicap = decimal(Number(index.replace('+', '')));
  if (index.startsWith('+')) handicap = { ...handicap, numerator: -handicap.numerator };
  if (count === 9) {
    const tenths = rounded(multiply(handicap, { numerator: 5n, denominator: 1n }));
    handicap = { numerator: tenths, denominator: 10n };
  }
  return add(
    multiply(handicap, multiply(decimal(rating.slope), { numerator: 1n, denominator: 113n })),
    add(decimal(rating.course), { numerator: -BigInt(tee.holes.reduce((sum, hole) => sum + hole.par, 0)), denominator: 1n }),
  );
}

export function calculateCourseHandicap(index: string, tee: TeeProfile): number | 'invalid-handicap-index' | 'missing-tee-ratings' {
  const result = unroundedCourseHandicap(index, tee);
  return typeof result === 'string' ? result : Number(rounded(result));
}

export function calculatePlayingHandicap(index: string, tee: TeeProfile, allowance: number): number | GameUnavailableReason {
  const result = unroundedCourseHandicap(index, tee);
  if (typeof result === 'string') return result;
  if (!hasStrokeAllocation(tee)) return 'missing-stroke-index';
  return Number(rounded(multiply(result, { numerator: BigInt(allowance), denominator: 100n })));
}

export function stablefordScorePoints(table: StablefordPointsTable, scoreToPar: number): number {
  const first = table.rows[0];
  if (!first || scoreToPar < first.scoreToPar) return table.betterScorePoints;
  return table.rows.find((row) => row.scoreToPar === scoreToPar)?.points ?? table.worseScorePoints;
}

function unavailable(
  player: RoundPlayerSnapshot, holes: readonly CourseHole[], reason: GameUnavailableReason,
): GamePlayerResult {
  return {
    playerId: player.playerId, displayName: player.displayName, playingHandicap: null,
    status: 'unavailable', unavailableReason: reason,
    holes: holes.map((hole) => ({ number: hole.number, points: null, strokesReceived: null })),
    holesScored: 0, totalHoles: holes.length, frontPoints: null, backPoints: null, totalPoints: null,
  };
}

function sumPoints(holes: GamePlayerResult['holes']): number | null {
  const scored = holes.filter((hole) => hole.points !== null);
  return scored.length ? scored.reduce((sum, hole) => sum + (hole.points ?? 0), 0) : null;
}

function playerResult(
  game: StablefordGameDefinition, tee: TeeProfile, player: RoundPlayerSnapshot,
  cards: readonly Scorecard[],
  round: RoundSnapshot, captured: readonly CapturedGameHandicap[],
): GamePlayerResult {
  const layout = [...tee.holes].sort((left, right) => left.number - right.number);
  const card = cards.find((candidate) => candidate.playerId === player.playerId);
  if (!card || layout.some((hole) => !card.holes.some((score) => score.number === hole.number))) {
    return unavailable(player, layout, 'missing-score-data');
  }
  let handicap: number | null = null;
  if (game.basis === 'net') {
    if (player.handicapIndex == null && game.handicapRule !== 'group-low-v1') return unavailable(player, layout, 'missing-handicap-index');
    const result = game.handicapRule === 'group-low-v1'
      ? !hasStrokeAllocation(tee) ? 'missing-stroke-index'
        : gameHandicap(game.handicapRule, player.playerId, captured, round.groups)
      : player.handicapIndex == null ? 'missing-handicap-index'
        : calculatePlayingHandicap(player.handicapIndex.value, tee, game.handicapAllowancePercent);
    if (typeof result === 'string') return unavailable(player, layout, result);
    handicap = result;
  }
  const minimum = Math.min(game.points.betterScorePoints, game.points.worseScorePoints,
    ...game.points.rows.map((row) => row.points));
  const holes = layout.map((hole) => {
    const score = card.holes.find((candidate) => candidate.number === hole.number)?.score;
    const strokesReceived = handicap === null ? 0 : handicapStrokesForHole(handicap, hole.allocation, layout.length);
    const points = !score || score.kind === 'unplayed' ? null
      : score.kind === 'strokes' ? stablefordScorePoints(game.points, score.strokes - strokesReceived - hole.par) : minimum;
    return { number: hole.number, points, strokesReceived };
  });
  const holesScored = holes.filter((hole) => hole.points !== null).length;
  return {
    playerId: player.playerId, displayName: player.displayName, playingHandicap: handicap,
    status: holesScored === holes.length ? 'complete' : 'in-progress',
    holes, holesScored, totalHoles: holes.length,
    frontPoints: sumPoints(holes.filter((hole) => hole.number <= 9)),
    backPoints: sumPoints(holes.filter((hole) => hole.number > 9)),
    totalPoints: sumPoints(holes),
  };
}

function ninesPlayers(game: NinesGameDefinition, round: RoundSnapshot,
  captured: readonly CapturedGameHandicap[]): readonly NinesPlayer[] {
  return round.players.map((player) => {
    const tee = playerTee(round, player.playerId);
    return { playerId: player.playerId, displayName: player.displayName, layout: tee.holes,
      handicap: ninesHandicap(game, player.playerId, tee, captured, round.groups) };
  });
}

function sixesPlayers(game: SixesGameDefinition, round: RoundSnapshot,
  captured: readonly CapturedGameHandicap[]): readonly SixesPlayer[] {
  return round.players.map((player) => {
    const tee = playerTee(round, player.playerId);
    return { playerId: player.playerId, displayName: player.displayName, layout: tee.holes,
      handicap: sixesHandicap(game, player.playerId, tee, captured, round.groups) };
  });
}

export function calculateGameResults(
  games: readonly RoundGameDefinition[], round: RoundSnapshot, cards: readonly Scorecard[], stringRulesVersion: 1 | 2 = 2,
  dotsCategorySweepsVersion: 0 | 1 = 1,
): readonly RoundGameResult[] {
  const layout = [...round.teeProfile.holes].sort((left, right) => left.number - right.number);
  const courseHandicaps = publishedCourseHandicaps(round);
  const captured = courseHandicaps.map((entry) => ({ playerId: entry.playerId,
    handicap: entry.courseHandicap ?? entry.unavailableReason ?? null }));
  const internal = calculateInternalGameResults(games, { roundId: round.id, layout, groups: round.groups, cards, stringRulesVersion, dotsCategorySweepsVersion,
    courseHandicaps: games.some((game) => game.kind === 'wolf' || game.kind === 'dots' && game.highLow !== undefined) ? courseHandicaps : [],
    teeStrokeAllocation: round.teeProfile.strokeAllocation,
    ...(round.playerTees ? { playerTees: round.playerTees } : {}) });
  return games.map((game) => {
    if (game.kind === 'dots' || game.kind === 'wolf') {
      const result = internal.get(game.id);
      if (!result) throw new Error('Internal game calculation is missing its configured result.');
      return result;
    }
    if (game.kind === 'nassau' || game.kind === 'match-play') return { gameId: game.id, kind: game.kind, version: 1, players: [],
      nassau: calculateNassau(game, round, cards, nassauRecordsFor(game, round.groups, cards), { courseHandicaps }) };
    if (game.kind === 'churchy') {
      const group = round.groups.find((entry) => entry.number === game.groupNumber);
      return calculateChurchieResults(game, round.players.map((player) => {
        const tee = playerTee(round, player.playerId);
        return { playerId: player.playerId, displayName: player.displayName, layout: tee.holes,
          handicap: !tee.strokeAllocation ? 'missing-stroke-index' : game.handicapRule
            ? gameHandicap('full-course-v1', player.playerId, captured, round.groups)
            : player.handicapIndex == null ? 'missing-handicap-index' : calculateCourseHandicap(player.handicapIndex.value, tee) };
      }), cards, group?.playerIds.length === 4 && group.playerIds.every((id) => game.playerIds.includes(id)),
      round.groups, round.teeProfile.holes, stringRulesVersion);
    }
    if (game.kind === 'nines') return calculateNines(game, ninesPlayers(game, round, captured), cards, round.groups);
    if (game.kind === 'sixes') {
      const layoutNumbers = layout.map((hole) => hole.number);
      return calculateSixes(game, sixesPlayers(game, round, captured), { layoutNumbers, groups: round.groups, cards });
    }
    if (!isStablefordGame(game)) return calculateStrokeGameResults(game, round.players.map((player) => {
      const tee = playerTee(round, player.playerId);
      return { playerId: player.playerId, displayName: player.displayName, layout: tee.holes,
        handicap: game.basis === 'gross' ? null : game.handicapRule
          ? !hasStrokeAllocation(tee) ? 'missing-stroke-index'
            : gameHandicap(game.handicapRule, player.playerId, captured, round.groups)
          : player.handicapIndex == null ? 'missing-handicap-index'
            : calculatePlayingHandicap(player.handicapIndex.value, tee, 100) };
    }), cards, round.groups, round.teeProfile.holes[0]?.number);
    const players = round.players.map((player) => playerResult(game, playerTee(round, player.playerId), player, cards, round, captured));
    return {
      gameId: game.id, players,
      ...(isTeamGameDefinition(game)
        ? gameTeamsMatchRoster(game, round.players.map((player) => player.playerId))
          ? { teams: aggregateTeamGameResults(game, players, layout.map((hole) => hole.number)) }
          : { teams: [], teamSetupRequired: true as const }
        : {}),
    };
  });
}
