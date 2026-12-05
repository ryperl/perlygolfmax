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

/** One strokes value from a game; a match also names the opposing side, since a golfer can be in several. */
interface StrokeValue {
  readonly strokes: number | null;
  readonly opponent?: string;
}

/**
 * Nassau and Match Play list the whole group in playerIds; only golfers on a side are in a match. A game without
 * playerIds, such as Stableford, includes every golfer in the round.
 */
function isInGame(game: RoundGameDefinition, playerId: string): boolean {
  if (game.kind === 'nassau' || game.kind === 'match-play') {
    return game.sides.some((side) => side.playerIds.includes(playerId));
  }
  if (!('playerIds' in game)) return true;
  return game.playerIds.includes(playerId);
}

/** A golfer in the game whose result sent no ledger for them stays unavailable, never skipped. */
function unavailableFor(game: RoundGameDefinition, playerId: string): readonly StrokeValue[] {
  if (isInGame(game, playerId)) return [{ strokes: null }];
  return [];
}

function playerHoles(round: HoleStrokeRound, playerId: string): readonly CourseHole[] {
  return round.playerTees?.find((entry) => entry.playerId === playerId)?.profile.holes ?? round.layout;
}

/**
 * Wolf sends each golfer's game handicap rather than per-hole strokes, so allocate it on their tee. An unavailable
 * Wolf (for example a stale saved group) sends no ledger, so a configured golfer stays unavailable, never skipped.
 */
function wolfStrokes(round: HoleStrokeRound, game: WolfGameDefinition, result: RoundGameResult, playerId: string,
  holeNumber: number): readonly StrokeValue[] {
  const player = result.wolf?.players.find((entry) => entry.playerId === playerId);
  if (!player) return unavailableFor(game, playerId);
  return [{ strokes: strokesOnHole(player.playingHandicap, playerHoles(round, playerId), holeNumber) }];
}

/**
 * Nassau and Match Play send no player handicaps. Each match's handicaps come from the same shared rule the
 * match results use, so a golfer in several matches (three-way) can get different strokes in each.
 */
function matchStrokes(round: HoleStrokeRound, game: PressMatchGameDefinition, result: RoundGameResult,
  playerId: string, holeNumber: number): readonly StrokeValue[] {
  const context = nassauContextFromScores(round);
  const matches = result.nassau?.matches.filter((match) =>
    match.sideA.playerIds.includes(playerId) || match.sideB.playerIds.includes(playerId)) ?? [];
  if (matches.length === 0) return unavailableFor(game, playerId);
  return matches.map((match) => {
    const opponent = match.sideA.playerIds.includes(playerId) ? match.sideB.name : match.sideA.name;
    if (!context) return { strokes: null, opponent };
    const ids = [...match.sideA.playerIds, ...match.sideB.playerIds];
    const published = { courseHandicaps: round.courseHandicaps ?? [] };
    const { relative, relativeValid } = nassauMatchHandicaps(game, context, published, ids);
    if (!relativeValid) return { strokes: null, opponent };
    return { strokes: strokesOnHole(relative.get(playerId), selectedTee(context, playerId).holes, holeNumber), opponent };
  });
}

/** Games that send per-hole strokes: Stableford, stroke games, Churchie, Nines, Sixes and Dots High/Low. */
function transmittedStrokes(game: RoundGameDefinition, result: RoundGameResult, playerId: string,
  holeNumber: number): readonly StrokeValue[] {
  const player = result.players.find((entry) => entry.playerId === playerId);
  if (!player) return unavailableFor(game, playerId);
  return [{ strokes: player.holes.find((entry) => entry.number === holeNumber)?.strokesReceived ?? null }];
}

/**
 * One strokes value per game, or per match. Empty when the golfer is not in it. A game with no saved result (for
 * example one this API no longer calculates) leaves its golfers unavailable rather than silently agreeing.
 */
function gameStrokes(round: HoleStrokeRound, game: RoundGameDefinition, playerId: string,
  holeNumber: number): readonly StrokeValue[] {
  const result = round.games?.results.find((entry) => entry.gameId === game.id);
  if (!result) return unavailableFor(game, playerId);
  if (game.kind === 'wolf') return wolfStrokes(round, game, result, playerId, holeNumber);
  if (game.kind === 'nassau' || game.kind === 'match-play') return matchStrokes(round, game, result, playerId, holeNumber);
  return transmittedStrokes(game, result, playerId, holeNumber);
}

/** Names the opposing side so a golfer in several matches can tell them apart. */
function matchLabel(gameName: string, value: StrokeValue): string {
  if (value.opponent === undefined) return gameName;
  return `${gameName} vs ${value.opponent}`;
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
    const distinct = new Set(values.map((value) => value.strokes));
    if (distinct.size === 1) {
      games.push({ name, strokes: values[0]?.strokes ?? null });
      continue;
    }
    for (const value of values) games.push({ name: matchLabel(name, value), strokes: value.strokes });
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
