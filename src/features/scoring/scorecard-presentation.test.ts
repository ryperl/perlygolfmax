import { describe, expect, it } from 'vitest';
import { fictionalRoundScores } from '../../client/scoring.test-support';
import { ballDropContribution, ballDropCountingLegend, ballDropScoreText, cardTotalText, dotsRoundBonusNote, pointsTotalText, scorecardBallDropTeams, scorecardGame, scorecardGameWarnings, scorecardHandicapStrokes, scorecardStrokeHandicap, summarizeCard } from './scorecard-presentation';
import { scorecardGamesFixture } from './scorecard-games.test-support';
import { ballDropFormat, strokeGameCards, strokeGameFixture, strokeGamesRound } from '../../domain/stroke-games.test-support';
import { ninesLinkedRound } from '../../domain/nines-linked.test-support';
import { nassauLinkedRound } from '../../domain/nassau-dots.test-support';

const card = fictionalRoundScores.cards[0];
if (!card) throw new Error('Missing fictional card.');
describe('scorecard displayed totals', () => {
  it.each([1, 2] as const)('uses only an explicit compatible Wolf-v%i link for Dots stroke marks and retains the complete group low', (version) => {
    const f = strokeGameFixture(18), base = strokeGamesRound(f), ids = f.cards.map((card) => card.playerId);
    const wolf = { id: '00000000-0000-4000-8000-000000000980', name: 'Fictional Wolf',
      kind: 'wolf' as const, version, basis: 'net' as const, handicapRule: 'group-low-v1' as const,
      groupNumber: 1, playerIds: ids, allowPig: true, ...(version === 2 ? { stakeMinor: 100 } : {}) };
    const dots = { id: '00000000-0000-4000-8000-000000000981', name: 'Fictional linked Dots',
      kind: 'dots' as const, version: 1 as const, mode: 'linked' as const, groupNumber: 1, playerIds: ids,
      linkedGameId: wolf.id, specials: [] };
    const round = { ...base, courseHandicaps: ids.map((playerId, index) => ({
      playerId, courseHandicap: [11, 4, 8, 3][index] ?? null,
    })), games: { configuration: { eventId: base.eventId, roundId: base.roundId, etag: 'fictional', games: [wolf, dots] }, results: [] } };
    expect(scorecardStrokeHandicap(scorecardGame(round, dots.id), ids[0] ?? '', round.courseHandicaps, round.groups))
      .toEqual({ basis: 'SO', value: 8 });
    const unrelated = { ...round, games: { ...round.games, configuration: { ...round.games.configuration,
      games: [wolf, { ...dots, linkedGameId: '00000000-0000-4000-8000-000000000999' }] } } };
    expect(scorecardStrokeHandicap(scorecardGame(unrelated, dots.id), ids[0] ?? '', unrelated.courseHandicaps, unrelated.groups))
      .toEqual({ basis: 'CH', value: 11 });
  });
  it('gives Dots linked to net Nines the Nines strokes off the group low', () => {
    const { round, nines, dots, a } = ninesLinkedRound();
    const netNines = { ...nines, basis: 'net' as const, handicapRule: 'group-low-v1' as const };
    const courseHandicaps = nines.playerIds.map((playerId, index) => ({ playerId, courseHandicap: [9, 4, 6][index] ?? null }));
    const linked = { ...round, courseHandicaps, games: { configuration: { eventId: round.eventId, roundId: round.roundId,
      etag: 'fictional', games: [netNines, dots] }, results: [] } };
    expect(scorecardGame(linked, dots.id)?.linkedBase?.definition.id).toBe(nines.id);
    expect(scorecardStrokeHandicap(scorecardGame(linked, dots.id), a, courseHandicaps, linked.groups))
      .toEqual({ basis: 'SO', value: 5 });
  });
  describe('tee Course Handicap stroke allocation', () => {
    const layout = Array.from({ length: 18 }, (_, index) => ({
      number: index + 1, sourceId: index + 1, length: 350, par: 4, allocation: (index + 8) % 18 + 1,
    }));
    it('uses the stroke index rather than hole number, including the CH9 threshold and CH20 extra strokes', () => {
      expect(scorecardHandicapStrokes(9, layout, true)?.get(1)).toBe(1);
      expect(scorecardHandicapStrokes(9, layout, true)?.get(2)).toBe(0);
      expect(scorecardHandicapStrokes(20, layout, true)?.get(11)).toBe(2);
      expect(scorecardHandicapStrokes(20, layout, true)?.get(12)).toBe(2);
      expect(scorecardHandicapStrokes(20, layout, true)?.get(1)).toBe(1);
    });
    it('uses an already-calculated nine-hole CH without halving again and retains plus-handicap direction', () => {
      const nine = layout.slice(9).map((hole, index) => ({ ...hole, allocation: index + 1 }));
      expect([...(scorecardHandicapStrokes(9, nine, true)?.values() ?? [])]).toEqual(Array<number>(9).fill(1));
      expect(scorecardHandicapStrokes(10, nine, true)?.get(10)).toBe(2);
      expect([...(scorecardHandicapStrokes(0, nine, false)?.values() ?? [])]).toEqual(Array<number>(9).fill(0));
      expect(scorecardHandicapStrokes(-2, nine, true)?.get(18)).toBe(-1);
      expect(scorecardHandicapStrokes(-2, nine, true)?.get(10)).toBe(0);
    });
    it('does not turn missing/disabled/invalid allocation or unknown CH into zero strokes', () => {
      for (const handicap of [undefined, null, NaN, 1.5]) expect(scorecardHandicapStrokes(handicap, layout, true)).toBeNull();
      expect(scorecardHandicapStrokes(9, layout, undefined)).toBeNull();
      expect(scorecardHandicapStrokes(9, layout, false)).toBeNull();
      expect(scorecardHandicapStrokes(9, layout.map((hole) => ({ ...hole, allocation: 1 })), true)).toBeNull();
      expect(scorecardHandicapStrokes(9, layout.map((hole) => ({ ...hole, allocation: 19 })), true)).toBeNull();
    });
  });
  it.each([
    ['ball-drop-net-gross', 'net', 'gross'],
    ['ball-drop-two-net', 'net', 'net'],
    ['ball-drop-three-net', 'net', 'net'],
    ['ball-drop-two-gross', 'gross', 'gross'],
  ] as const)('uses saved counting IDs and roles for %s rather than selecting scores again', (format, first, second) => {
    const f = strokeGameFixture();
    const ballDrop = { ...ballDropFormat(f.ballDrop, format), teams: f.ballDrop.teams.map((team) => ({
      ...team, playerIds: [...team.playerIds].reverse(),
    })) };
    const round = strokeGamesRound({ ...f, ballDrop });
    const game = scorecardGame(round);
    const ids = f.cards.map((entry) => entry.playerId);
    expect(ballDropContribution(game, ids[3] ?? '', 1)).toEqual({ teamName: 'Fictional team 1', basis: first });
    expect(ballDropContribution(game, ids[2] ?? '', 1)).toEqual({ teamName: 'Fictional team 1', basis: second });
    expect(ballDropContribution(game, ids[0] ?? '', 1)).toBeUndefined();
    expect(scorecardBallDropTeams(game, round.cards)).toHaveLength(1);
    expect(scorecardBallDropTeams(scorecardGame(round, f.skins.id), round.cards)).toEqual([]);
  });
  it('marks all three counting golfers for 3 Net and leaves the fourth unmarked', () => {
    const f = strokeGameFixture();
    const cards = strokeGameCards(f.cards, 1, [5, 4, 4, 4].map((strokes) => ({ kind: 'strokes' as const, strokes })));
    const round = strokeGamesRound({ ...f, cards, ballDrop: ballDropFormat(f.ballDrop, 'ball-drop-three-net') });
    const game = scorecardGame(round);
    const ids = f.cards.map((entry) => entry.playerId);
    for (const id of ids.slice(1)) expect(ballDropContribution(game, id, 1)).toEqual({ teamName: 'Fictional team 1', basis: 'net' });
    expect(ballDropContribution(game, ids[0] ?? '', 1)).toBeUndefined();
  });
  it('builds the counting-ball legend from the format', () => {
    expect(ballDropCountingLegend('ball-drop-net-gross')).toBe('N net · G gross');
    expect(ballDropCountingLegend('ball-drop-two-net')).toBe('N net');
    expect(ballDropCountingLegend('ball-drop-three-net')).toBe('N net');
    expect(ballDropCountingLegend('ball-drop-two-gross')).toBe('G gross');
  });
  it('formats positive, par, negative, pending and incomplete Ball Drop scores honestly', () => {
    expect(ballDropScoreText(1)).toBe('+1');
    expect(ballDropScoreText(0)).toBe('0');
    expect(ballDropScoreText(-1)).toBe('-1');
    expect(ballDropScoreText(1, false)).toBe('+1*');
    expect(ballDropScoreText(null)).toBe('—');
    expect(ballDropScoreText(undefined)).toBe('—');
  });
  it('resolves a saved game by view selection without calculating or changing game configuration', () => {
    const { round, games } = scorecardGamesFixture();
    expect(scorecardGame(round)?.definition).toBe(games[0]);
    expect(scorecardGame(round, games[1]?.id)?.definition).toBe(games[1]);
    expect(scorecardGame(round, null)).toBeUndefined();
    expect(scorecardGame(fictionalRoundScores)).toBeUndefined();
    expect(scorecardGame(round, 'missing-view-id')?.definition).toBe(games[0]);
  });
  it('offers Dots on a singles Nassau to the whole group card and to its golfers, but not to others alone', () => {
    const { round, dots, a, c } = nassauLinkedRound();
    const group = round.cards.map((entry) => entry.playerId);
    expect(scorecardGame(round, dots.id, group)?.definition).toBe(dots);
    expect(scorecardGame(round, dots.id, [a])?.definition).toBe(dots);
    expect(scorecardGame(round, dots.id, [c])?.definition).not.toBe(dots);
  });
  it('preserves zero/negative points and identifies partial totals without filling pending points', () => {
    expect(pointsTotalText(0, true)).toBe('0');
    expect(pointsTotalText(0, false)).toBe('0*');
    expect(pointsTotalText(-2, true)).toBe('-2');
    expect(pointsTotalText(-2, false)).toBe('-2*');
    expect(pointsTotalText(null, false)).toBe('—');
  });
  it('summarizes unavailable inputs only for the displayed players and keeps them distinct from pending points', () => {
    const { round, games } = scorecardGamesFixture();
    const net = scorecardGame(round, games[2]?.id);
    expect(scorecardGameWarnings(net, round.cards)).toEqual(['Fictional Player 3: No captured Handicap Index is available.']);
    expect(scorecardGameWarnings(net, round.cards.slice(0, 1))).toEqual([]);
    expect(scorecardGameWarnings(undefined, round.cards)).toEqual([]);
  });
  it('uses only the selected source holes and never fabricates zero for an untouched card', () => {
    expect(cardTotalText(card, fictionalRoundScores.layout)).toBe('—');
    const scored = { ...card, holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'strokes' as const, strokes: hole.number } })) };
    expect(cardTotalText(scored, fictionalRoundScores.layout.slice(0, 3))).toBe('6');
    expect(summarizeCard(scored, fictionalRoundScores.layout).complete).toBe(true);
  });
  it('includes X7 but keeps totals incomplete, and missing saved entries fail visibly', () => {
    const pickup = { ...card, holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'picked-up' as const, reportedStrokes: 7 } })) };
    expect(cardTotalText(pickup, fictionalRoundScores.layout)).toBe('63*');
    expect(summarizeCard(pickup, fictionalRoundScores.layout).completed).toBe(0);
    const missing = { ...card, holes: [{ number: 1, score: { kind: 'strokes' as const, strokes: 4 } }] };
    expect(summarizeCard(missing, fictionalRoundScores.layout)).toEqual({ total: 4, completed: 1, complete: false, missing: true });
    expect(cardTotalText(missing, fictionalRoundScores.layout)).toBe('4*');
  });
});

describe('Dots round bonus note', () => {
  const golfer = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  const bonus = (kind: string, recipientId: string, dots: number) => ({ id: `fictional:${kind}`, number: null, kind,
    source: 'derived' as const, earnedBy: recipientId, recipientIds: [recipientId], units: dots, count: 1,
    multiplier: 1 as const, dots, sourceHoles: [], scores: [], reason: 'Fictional round bonus.' });
  /** A Dots scorecard game whose saved result holds only the given round-level awards. */
  const gameWith = (awards: ReturnType<typeof bonus>[]) => ({
    definition: { id: 'fictional-dots', name: 'Fictional Dots', kind: 'dots' as const, version: 1 as const,
      mode: 'individual' as const, groupNumber: 1, playerIds: [golfer, other], specials: [], stakeMinor: null },
    result: { gameId: 'fictional-dots', kind: 'dots' as const, players: [],
      dots: { status: 'complete' as const, players: [], holes: [], issues: [], unawarded: [], awards } },
  });

  it('keeps the generic note when there is no game or the golfer earned no round bonus', () => {
    expect(dotsRoundBonusNote(undefined, golfer)).toBe('Total includes round bonuses');
    expect(dotsRoundBonusNote(gameWith([bonus('king-of-the-hill', other, 10)]), golfer)).toBe('Total includes round bonuses');
  });

  it('names every round bonus the golfer earned with its dots', () => {
    const game = gameWith([bonus('king-of-the-hill', golfer, 10), bonus('king-of-the-hill', golfer, 3)]);
    expect(dotsRoundBonusNote(game, golfer)).toBe('Total includes King of the Hill +10, King of the Hill +3');
  });
});
