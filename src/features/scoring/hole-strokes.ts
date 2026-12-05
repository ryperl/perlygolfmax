import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { gameDisplayName } from '../games';

/** One saved handicap game's strokes for a golfer on one hole, as the server calculated them. */
export interface HoleStrokeGame {
  readonly name: string;
  /** Negative means the golfer gives strokes; null means the game's handicap input is unavailable. */
  readonly strokes: number | null;
}

/** What the entry screen shows next to a golfer: one count when every game agrees, otherwise each game. */
export type HoleStrokeSummary =
  | { readonly kind: 'same'; readonly strokes: number }
  | { readonly kind: 'per-game'; readonly games: readonly HoleStrokeGame[] };

/** Gross games never give strokes. Dots counts only its net High/Low side. */
function usesHandicapStrokes(game: RoundGameDefinition): boolean {
  if (game.kind === 'dots') return game.highLow !== undefined;
  return 'basis' in game && game.basis === 'net';
}

/**
 * The strokes each saved net game gives this golfer on this hole, read from the transmitted game results so
 * each game's own handicap rule (full Course Handicap, SO, Stableford allowance, personal tee) is respected.
 * Games the golfer is not in are skipped.
 */
export function holeStrokeGames(round: Pick<RoundScores, 'games'>, playerId: string, holeNumber: number): readonly HoleStrokeGame[] {
  const games: HoleStrokeGame[] = [];
  for (const game of round.games?.configuration.games ?? []) {
    if (!usesHandicapStrokes(game)) continue;
    const result = round.games?.results.find((entry) => entry.gameId === game.id);
    const player = result?.players.find((entry) => entry.playerId === playerId);
    if (!player) continue;
    const hole = player.holes.find((entry) => entry.number === holeNumber);
    games.push({ name: gameDisplayName(game), strokes: hole?.strokesReceived ?? null });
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
