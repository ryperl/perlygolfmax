import type { CourseHole } from '../../domain/catalog';
import type { RoundGameDefinition, RoundGameResult } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { handicapStrokesForHole } from '../../domain/handicap-strokes';
import { nassauContextFromScores } from '../../domain/game-declarations';
import type { RoundGameScoringContext } from '../../domain/game-declarations';
import { nassauMatchHandicaps, selectedTee } from '../../domain/nassau';
import type { PressMatchGameDefinition } from '../../domain/nassau';
import type { WolfGameDefinition } from '../../domain/wolf';
import { gameDisplayName } from '../games';

/** One saved handicap game's strokes for a golfer on one hole. */
export interface HoleStrokeGame {
  readonly name: string;
  /** Negative means the golfer gives strokes; null means the game's handicap input is unavailable. */
  readonly strokes: number | null;
}

/** What the entry screen shows next to a golfer: one count when every game agrees, otherwise each game. */
export type HoleStrokeSummary =
  | { readonly kind: 'same'; readonly strokes: number }
  | { readonly kind: 'per-game'; readonly games: readonly HoleStrokeGame[] };

/** The round inputs the stroke lookup reads; all are already in the loaded round. */
export type HoleStrokeRound = Pick<RoundScores, 'games'> & RoundGameScoringContext;

/** Gross games never give strokes. Dots counts only its net High/Low side. */
function usesHandicapStrokes(game: RoundGameDefinition): boolean {
  if (game.kind === 'dots') return game.highLow !== undefined;
  return 'basis' in game && game.basis === 'net';
}

/** The same per-hole allocation the game calculators use, on the golfer's own tee. */
function strokesOnHole(handicap: unknown, holes: readonly CourseHole[], holeNumber: number): number | null {
  if (typeof handicap !== 'number') return null;
  const hole = holes.find((entry) => entry.number === holeNumber);
  if (!hole) return null;
  return handicapStrokesForHole(handicap, hole.allocation, holes.length);
}

function playerHoles(round: HoleStrokeRound, playerId: string): readonly CourseHole[] {
  return round.playerTees?.find((entry) => entry.playerId === playerId)?.profile.holes ?? round.layout;
}

/**
 * Wolf sends each golfer's game handicap rather than per-hole strokes, so allocate it on their tee. An unavailable
 * Wolf (for example a stale saved group) sends no ledger, so a configured golfer stays unavailable, never skipped.
 */
function wolfStrokes(round: HoleStrokeRound, game: WolfGameDefinition, result: RoundGameResult, playerId: string,
  holeNumber: number) {
  const player = result.wolf?.players.find((entry) => entry.playerId === playerId);
  if (!player) {
    if (game.playerIds.includes(playerId)) return [null];
    return [];
  }
  return [strokesOnHole(player.playingHandicap, playerHoles(round, playerId), holeNumber)];
}

/**
 * Nassau and Match Play send no player handicaps. Each match's handicaps come from the same shared rule the
 * match results use, so a golfer in several matches (three-way) can get different strokes in each.
 */
function matchStrokes(round: HoleStrokeRound, game: PressMatchGameDefinition, result: RoundGameResult,
  playerId: string, holeNumber: number) {
  const context = nassauContextFromScores(round);
  const matches = result.nassau?.matches.filter((match) =>
    match.sideA.playerIds.includes(playerId) || match.sideB.playerIds.includes(playerId)) ?? [];
  return matches.map((match) => {
    if (!context) return null;
    const ids = [...match.sideA.playerIds, ...match.sideB.playerIds];
    const published = { courseHandicaps: round.courseHandicaps ?? [] };
    const { relative, relativeValid } = nassauMatchHandicaps(game, context, published, ids);
    if (!relativeValid) return null;
    return strokesOnHole(relative.get(playerId), selectedTee(context, playerId).holes, holeNumber);
  });
}

/** Games that send per-hole strokes: Stableford, stroke games, Churchie, Nines, Sixes and Dots High/Low. */
function transmittedStrokes(result: RoundGameResult, playerId: string, holeNumber: number) {
  const player = result.players.find((entry) => entry.playerId === playerId);
  if (!player) return [];
  return [player.holes.find((entry) => entry.number === holeNumber)?.strokesReceived ?? null];
}

/** One strokes value per game, or per match where a golfer's matches differ. Empty when the golfer is not in it. */
function gameStrokes(round: HoleStrokeRound, game: RoundGameDefinition, playerId: string, holeNumber: number) {
  const result = round.games?.results.find((entry) => entry.gameId === game.id);
  if (!result) return [];
  if (game.kind === 'wolf') return wolfStrokes(round, game, result, playerId, holeNumber);
  if (game.kind === 'nassau' || game.kind === 'match-play') return matchStrokes(round, game, result, playerId, holeNumber);
  return transmittedStrokes(result, playerId, holeNumber);
}

/**
 * The strokes each saved net game gives this golfer on this hole, so each game's own handicap rule (full Course
 * Handicap, SO, Stableford allowance, personal tee) is respected. Games the golfer is not in are skipped.
 */
export function holeStrokeGames(round: HoleStrokeRound, playerId: string, holeNumber: number): readonly HoleStrokeGame[] {
  const games: HoleStrokeGame[] = [];
  for (const game of round.games?.configuration.games ?? []) {
    if (!usesHandicapStrokes(game)) continue;
    const name = gameDisplayName(game);
    const values = gameStrokes(round, game, playerId, holeNumber);
    const distinct = new Set(values);
    if (distinct.size === 1) {
      games.push({ name, strokes: values[0] ?? null });
      continue;
    }
    values.forEach((strokes, index) => { games.push({ name: `${name} match ${String(index + 1)}`, strokes }); });
  }
  return games;
}

/** Null when no net game applies, or when every net game agrees the golfer plays this hole at scratch. */
export function holeStrokeSummary(games: readonly HoleStrokeGame[]): HoleStrokeSummary | null {
  const [first] = games;
  if (first === undefined) return null;
  const agreed = games.every((game) => game.strokes !== null && game.strokes === first.strokes);
  if (!agreed) return { kind: 'per-game', games };
  if (first.strokes === null || first.strokes === 0) return null;
  return { kind: 'same', strokes: first.strokes };
}
