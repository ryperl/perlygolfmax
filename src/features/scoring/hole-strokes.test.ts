import { describe, expect, it } from 'vitest';
import type { StablefordGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { stablefordPoints } from '../../domain/stableford';
import { fictionalId } from '../../client/catalog.test-support';
import { scorecardGamesFixture } from './scorecard-games.test-support';
import { holeStrokeGames, holeStrokeSummary } from './hole-strokes';
import { matchGamesFixture } from '../../domain/match-games.test-support';
import { strokeGamesRound } from '../../domain/stroke-games.test-support';
import { calculateGameResults } from '../../domain/stableford';
import { roundGameKinds } from '../../domain/games';
import type { RoundGameDefinition } from '../../domain/games';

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

/** The first three fictional golfers, one per three-way Nassau side. */
function ids3(ids: readonly string[]): readonly string[] {
  return ids.slice(0, 3);
}

function withoutGames(round: RoundScores): RoundScores {
  if (!round.games) return round;
  return { ...round, games: { configuration: { ...round.games.configuration, games: [] }, results: [] } };
}

/**
 * Wolf, Nassau and Match Play send no per-hole strokes. Golfers 1-4 have Course Handicaps 11, 4, 8 and 3 on a
 * course whose stroke index equals the hole number, so strokes off the low (3) are 8, 1, 5 and 0.
 */
function matchRound(games: (f: ReturnType<typeof matchGamesFixture>) => readonly RoundGameDefinition[]) {
  const f = matchGamesFixture();
  const snapshot = { ...f.snapshot, players: f.snapshot.players.map((player, index) => ({ ...player,
    handicapIndex: { ...player.handicapIndex, value: ['11', '4', '8', '3'][index] ?? '0' } })) };
  const saved = games(f);
  const base = strokeGamesRound({ ...f, snapshot });
  const round: RoundScores = { ...base, supportedGameKinds: roundGameKinds, teeStrokeAllocation: true,
    gameInputContext: { courseVersionId: snapshot.courseVersionId, teeProfileId: snapshot.teeProfile.id },
    games: { configuration: { eventId: base.eventId, roundId: base.roundId, games: saved, etag: 'fictional-games' },
      results: calculateGameResults(saved, snapshot, f.cards) } };
  return { round, ids: f.ids };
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
    expect(holeStrokeSummary(holeStrokeGames(withoutGames(round), golfers(round).high, 1))).toBeNull();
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

describe('per-hole strokes for games that send no per-hole allocation', () => {
  it('allocates net Wolf strokes from its transmitted game handicaps', () => {
    const { round, ids } = matchRound((f) => [{ ...f.wolf, basis: 'net' }]);
    const [high, , , low] = ids;
    if (!high || !low) throw new Error('Missing fictional golfers.');
    // Legacy Wolf plays off the low golfer: 8 strokes reach stroke index 8 but not 9.
    expect(holeStrokeGames(round, high, 8)).toEqual([{ name: 'Fictional Wolf', strokes: 1 }]);
    expect(holeStrokeGames(round, high, 9)).toEqual([{ name: 'Fictional Wolf', strokes: 0 }]);
    expect(holeStrokeGames(round, low, 1)).toEqual([{ name: 'Fictional Wolf', strokes: 0 }]);
  });
  it('allocates net Nassau strokes from the match handicaps the results use', () => {
    const { round, ids } = matchRound((f) => [{ ...f.nassau, basis: 'net' }]);
    const [high, other] = ids;
    if (!high || !other) throw new Error('Missing fictional golfers.');
    // The singles match is golfers 1 and 2 (CH 11 and 4), so golfer 1 gets 7 strokes.
    expect(holeStrokeGames(round, high, 7)).toEqual([{ name: 'Fictional Nassau', strokes: 1 }]);
    expect(holeStrokeGames(round, high, 8)).toEqual([{ name: 'Fictional Nassau', strokes: 0 }]);
    expect(holeStrokeGames(round, other, 1)).toEqual([{ name: 'Fictional Nassau', strokes: 0 }]);
  });
  it('treats net Match Play like Nassau', () => {
    const { round, ids } = matchRound((f) => [{ ...f.nassau, kind: 'match-play', name: 'Fictional Match', basis: 'net' }]);
    const [high] = ids;
    if (!high) throw new Error('Missing fictional golfer.');
    expect(holeStrokeGames(round, high, 7)).toEqual([{ name: 'Fictional Match', strokes: 1 }]);
  });
  it('lists Wolf and Nassau separately when their handicap rules disagree on the hole', () => {
    const { round, ids } = matchRound((f) => [{ ...f.wolf, basis: 'net' }, { ...f.nassau, basis: 'net' }]);
    const [high] = ids;
    if (!high) throw new Error('Missing fictional golfer.');
    expect(holeStrokeSummary(holeStrokeGames(round, high, 8))).toEqual({ kind: 'per-game', games: [
      { name: 'Fictional Wolf', strokes: 1 }, { name: 'Fictional Nassau', strokes: 0 },
    ] });
  });
  it('keeps a Wolf golfer unavailable when an unavailable Wolf sends no ledger', () => {
    const { round, ids } = matchRound((f) => [{ ...f.wolf, basis: 'net' }, { ...f.nassau, basis: 'net' }]);
    const [, other] = ids;
    if (!other || !round.games) throw new Error('Missing fictional Wolf round.');
    // A stale Wolf group is unavailable with an empty ledger; the agreeing Nassau must not hide it.
    const results = round.games.results.map((result) => {
      if (!result.wolf) return result;
      return { ...result, wolf: { ...result.wolf, players: [] } };
    });
    const stale = { ...round, games: { ...round.games, results } };
    const games = holeStrokeGames(stale, other, 1);
    expect(games).toEqual([{ name: 'Fictional Wolf', strokes: null }, { name: 'Fictional Nassau', strokes: 0 }]);
    expect(holeStrokeSummary(games)).toEqual({ kind: 'per-game', games });
  });
  it('names the opposing side for each three-way Nassau match whose strokes differ', () => {
    const { round, ids } = matchRound((f) => [{ ...f.nassau, basis: 'net', variant: 'three-way' as const,
      playerIds: ids3(f.ids), sides: ids3(f.ids).map((id, index) => ({ id: fictionalId(980 + index), name: `Fictional side ${String(index + 1)}`,
        playerIds: [id] })) }]);
    const third = ids[2];
    if (!third) throw new Error('Missing fictional golfer.');
    // Golfer 3 (CH 8) is low against golfer 1 (CH 11) but gets 4 strokes from golfer 2 (CH 4).
    expect(holeStrokeGames(round, third, 1)).toEqual([
      { name: 'Fictional Nassau vs Fictional side 1', strokes: 0 },
      { name: 'Fictional Nassau vs Fictional side 2', strokes: 1 },
    ]);
  });
  it('keeps a golfer unavailable when their net game sent no saved result', () => {
    const { round, ids } = matchRound((f) => [{ ...f.wolf, basis: 'net' }]);
    const [high] = ids;
    if (!high || !round.games) throw new Error('Missing fictional Wolf round.');
    const unsaved = { ...round, games: { ...round.games, results: [] } };
    expect(holeStrokeGames(unsaved, high, 1)).toEqual([{ name: 'Fictional Wolf', strokes: null }]);
  });
  it('skips Wolf and Nassau golfers who are not in the game', () => {
    const { round, ids } = matchRound((f) => [{ ...f.nassau, basis: 'net' }]);
    const outsider = ids[3];
    if (!outsider) throw new Error('Missing fictional golfer.');
    expect(holeStrokeGames(round, outsider, 1)).toEqual([]);
  });
});
