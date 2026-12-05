import { describe, expect, it } from 'vitest';
import type { StablefordGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { stablefordPoints } from '../../domain/stableford';
import { fictionalId } from '../../client/catalog.test-support';
import { scorecardGamesFixture } from './scorecard-games.test-support';
import { holeStrokeGames, holeStrokeSummary } from './hole-strokes';

/** The fixture's golfers: a high handicapper, a scratch golfer and one with no captured index. */
function golfers(round: RoundScores) {
  const [high, scratch, missing] = round.cards.map((card) => card.playerId);
  if (!high || !scratch || !missing) throw new Error('Missing fictional golfers.');
  return { high, scratch, missing };
}

/** Adds a second net game whose half allowance gives fewer strokes than the fixture's 95% net game. */
function withHalfAllowanceGame(round: RoundScores): RoundScores {
  const half: StablefordGameDefinition = { id: fictionalId(703), name: 'Fictional half net', preset: 'standard', basis: 'net',
    handicapAllowancePercent: 50, points: stablefordPoints('standard') };
  const full = round.games?.results.find((result) => result.gameId === fictionalId(702));
  if (!round.games || !full) throw new Error('Missing fictional net result.');
  // Transmitted numbers stay authoritative, so the second game's strokes are written out as the server would send them.
  const players = full.players.map((player) => ({ ...player, holes: player.holes.map((hole) => ({
    ...hole, strokesReceived: hole.strokesReceived === null ? null : Math.floor(hole.strokesReceived / 2) })) }));
  return { ...round, games: { configuration: { ...round.games.configuration, games: [...round.games.configuration.games, half] },
    results: [...round.games.results, { ...full, gameId: half.id, players }] } };
}

describe('per-hole strokes from saved net games', () => {
  it('reads only net games, so gross games never add a stroke', () => {
    const { round } = scorecardGamesFixture();
    const games = holeStrokeGames(round, golfers(round).high, 1);
    expect(games).toEqual([{ name: 'Fictional net', strokes: 1 }]);
  });
  it('shows one count when every net game agrees', () => {
    const { round } = scorecardGamesFixture();
    expect(holeStrokeSummary(holeStrokeGames(round, golfers(round).high, 1))).toEqual({ kind: 'same', strokes: 1 });
  });
  it('shows nothing for a golfer playing the hole at scratch or when no net game applies', () => {
    const { round } = scorecardGamesFixture();
    expect(holeStrokeSummary(holeStrokeGames(round, golfers(round).scratch, 1))).toBeNull();
    expect(holeStrokeSummary(holeStrokeGames({}, golfers(round).high, 1))).toBeNull();
    expect(holeStrokeSummary([])).toBeNull();
  });
  it('keeps a missing handicap input unavailable rather than scratch', () => {
    const { round } = scorecardGamesFixture();
    const games = holeStrokeGames(round, golfers(round).missing, 1);
    expect(games).toEqual([{ name: 'Fictional net', strokes: null }]);
    expect(holeStrokeSummary(games)).toEqual({ kind: 'per-game', games });
  });
  it('lists each game when their handicap settings give different strokes on the hole', () => {
    const round = withHalfAllowanceGame(scorecardGamesFixture().round);
    expect(holeStrokeSummary(holeStrokeGames(round, golfers(round).high, 1))).toEqual({ kind: 'per-game', games: [
      { name: 'Fictional net', strokes: 1 }, { name: 'Fictional half net', strokes: 0 },
    ] });
  });
  it('reports a plus golfer giving strokes as a negative count', () => {
    expect(holeStrokeSummary([{ name: 'Fictional net', strokes: -1 }])).toEqual({ kind: 'same', strokes: -1 });
  });
});
