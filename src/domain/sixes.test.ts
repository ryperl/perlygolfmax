import { describe, expect, it } from 'vitest';
import type { HoleScore, Scorecard } from './scoring.js';
import { calculateGameResults } from './stableford.js';
import { strokeGameFixture, strokeGameId } from './stroke-games.test-support.js';
import { calculateSixes, calculateSixesSettlement, currentSixesOrder, sameSixesDefinition, sixesGroupMatches, sixesOrderProblem, sixesRotation,
  withSixesOrder } from './sixes.js';
import { changeAllowedAfterScoring, changesSixesOrder } from './game-money.js';
import type { SixesGameDefinition, SixesHoleRecord } from './sixes.js';
import { savedGameKindChangeAllowed } from './internal-game-management.js';

const strokes = (value: number): HoleScore => ({ kind: 'strokes', strokes: value });
const pickup: HoleScore = { kind: 'picked-up' };
const unplayed: HoleScore = { kind: 'unplayed' };

/** A saved foursome on 18 holes, every hole unplayed, with an optional starting hole. */
function fixture(handicapIndexes: readonly string[] = ['0', '0', '0', '0'], startingHole?: number) {
  const f = strokeGameFixture(18, 4);
  const groups = f.snapshot.groups.map((group) => ({ ...group, ...(startingHole ? { startingHole } : {}) }));
  const snapshot = {
    ...f.snapshot, groups,
    players: f.snapshot.players.map((player, index) => ({
      ...player, handicapIndex: { ...player.handicapIndex, value: handicapIndexes[index] ?? '0' },
    })),
  };
  const ids = snapshot.players.map((player) => player.playerId);
  const [a = '', b = '', c = '', d = ''] = ids;
  const game: SixesGameDefinition = { id: strokeGameId(1600), name: 'Fictional Sixes', kind: 'sixes', version: 1,
    basis: 'gross', groupNumber: 1, playerIds: ids, rotationHoles: 6, orderMode: 'tee-flip', highLowSweep: false,
    stakeMinor: null };
  const blank: readonly Scorecard[] = f.cards.map((card) => ({
    ...card, holes: card.holes.map((hole) => ({ ...hole, score: unplayed })),
  }));
  /** Sets every golfer's score on one hole, in player order (golfers a, b, c, d). */
  function onHole(cards: readonly Scorecard[], number: number, scores: readonly HoleScore[]): readonly Scorecard[] {
    return cards.map((card, index) => ({ ...card, holes: card.holes.map((hole) => hole.number === number
      ? { ...hole, score: { ...scores[index] ?? unplayed, ...(hole.score.sixes ? { sixes: hole.score.sixes } : {}) } } : hole) }));
  }
  /** Saves the P1-P4 order receipt on the group-first golfer's card. */
  function withOrder(cards: readonly Scorecard[], number: number, order: readonly string[], definition = game): readonly Scorecard[] {
    const record: SixesHoleRecord = { number, gameId: definition.id, gameEtag: 'fictional-game-revision', order: { playerIds: order } };
    return cards.map((card) => card.playerId !== a ? card : { ...card, holes: card.holes.map((hole) =>
      hole.number === number ? { ...hole, score: { ...hole.score, sixes: [record] } } : hole) });
  }
  function result(cards: readonly Scorecard[], definition: SixesGameDefinition = game) {
    const [calculated] = calculateGameResults([definition], snapshot, cards);
    if (!calculated?.sixes) throw new Error('Expected a Sixes result.');
    return calculated;
  }
  function hole(cards: readonly Scorecard[], number: number, definition: SixesGameDefinition = game) {
    const entry = result(cards, definition).sixes?.holes.find((item) => item.number === number);
    if (!entry) throw new Error('Expected the hole.');
    return { ...entry, byGolfer: ids.map((id) => entry.points.find((points) => points.playerId === id)?.points) };
  }
  return { snapshot, ids, a, b, c, d, game, blank, onHole, withOrder, result, hole };
}

describe('Sixes partner rotation', () => {
  it('tee flip pairs 12/34, then 13/24, then 14/23 every six played holes', () => {
    const f = fixture();
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(4), strokes(4), strokes(4), strokes(4)]), 1, f.ids);
    const holes = sixesRotation(f.game, { layoutNumbers: f.snapshot.teeProfile.holes.map((h) => h.number),
      groups: f.snapshot.groups, cards }).holes;
    expect(holes.map((entry) => entry.sides)).toEqual([
      ...Array.from({ length: 6 }, () => [[f.a, f.b], [f.c, f.d]]),
      ...Array.from({ length: 6 }, () => [[f.a, f.c], [f.b, f.d]]),
      ...Array.from({ length: 6 }, () => [[f.a, f.d], [f.b, f.c]]),
    ]);
  });

  it('3s with approach rank pairs closest + farthest first (14/23), then 13/24, then 12/34, every three holes', () => {
    const f = fixture();
    const game: SixesGameDefinition = { ...f.game, rotationHoles: 3, orderMode: 'approach' };
    const cards = f.withOrder(f.blank, 1, f.ids, game);
    const holes = sixesRotation(game, { layoutNumbers: f.snapshot.teeProfile.holes.map((h) => h.number),
      groups: f.snapshot.groups, cards }).holes;
    expect(holes.slice(0, 9).map((entry) => entry.sides)).toEqual([
      ...Array.from({ length: 3 }, () => [[f.a, f.d], [f.b, f.c]]),
      ...Array.from({ length: 3 }, () => [[f.a, f.c], [f.b, f.d]]),
      ...Array.from({ length: 3 }, () => [[f.a, f.b], [f.c, f.d]]),
    ]);
    expect(holes[9]?.sides).toEqual([[f.a, f.d], [f.b, f.c]]);
  });

  it('follows the saved P1-P4 order, not the roster order', () => {
    const f = fixture();
    const cards = f.withOrder(f.blank, 1, [f.d, f.b, f.a, f.c]);
    expect(f.hole(cards, 1).sides).toEqual([[f.d, f.b], [f.a, f.c]]);
  });

  it('starts the cycle on a shotgun start hole and wraps around the actual circuit', () => {
    const f = fixture(undefined, 16);
    const cards = f.withOrder(f.blank, 16, f.ids);
    const holes = f.result(cards).sixes?.holes ?? [];
    expect(holes.map((entry) => entry.number).slice(0, 4)).toEqual([16, 17, 18, 1]);
    // Holes 16, 17, 18, 1, 2, 3 are the first six played: still 12/34. Hole 4 is the seventh.
    expect(f.hole(cards, 3).sides).toEqual([[f.a, f.b], [f.c, f.d]]);
    expect(f.hole(cards, 4).sides).toEqual([[f.a, f.c], [f.b, f.d]]);
  });

  it('keeps every hole pending, with no inferred partners, until the order is saved', () => {
    const f = fixture();
    const cards = f.onHole(f.blank, 1, [strokes(3), strokes(4), strokes(5), strokes(6)]);
    const result = f.result(cards);
    expect(result.sixes?.firstHole).toBe(1);
    expect(result.sixes?.order).toBeUndefined();
    expect(result.sixes?.holes.every((entry) => entry.status === 'pending' && entry.sides.length === 0)).toBe(true);
    expect(result.players.every((player) => player.totalPoints === null && player.status === 'in-progress')).toBe(true);
  });
});

describe('Sixes High/Low points', () => {
  it('gives each winning teammate 1 point per contest', () => {
    const f = fixture();
    // a + b (3, 5) vs c + d (4, 6): Low 3 beats 4, High 5 beats 6.
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(3), strokes(5), strokes(4), strokes(6)]), 1, f.ids);
    const hole = f.hole(cards, 1);
    expect(hole.status).toBe('complete');
    expect(hole.contests).toEqual([
      { kind: 'high', status: 'won', winnerIds: [f.a, f.b], aScore: 5, bScore: 6 },
      { kind: 'low', status: 'won', winnerIds: [f.a, f.b], aScore: 3, bScore: 4 },
    ]);
    expect(hole.sweep).toBe(false);
    expect(hole.byGolfer).toEqual([2, 2, 0, 0]);
  });

  it('splits High and Low between pairs when each wins one', () => {
    const f = fixture();
    // a + b (3, 7) vs c + d (4, 5): Low to a + b, High to c + d.
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(3), strokes(7), strokes(4), strokes(5)]), 1, f.ids);
    expect(f.hole(cards, 1).byGolfer).toEqual([1, 1, 1, 1]);
  });

  it('pushes ties with no carry to the next hole', () => {
    const f = fixture();
    let cards = f.withOrder(f.onHole(f.blank, 1, [strokes(4), strokes(5), strokes(4), strokes(5)]), 1, f.ids);
    cards = f.onHole(cards, 2, [strokes(3), strokes(5), strokes(4), strokes(6)]);
    expect(f.hole(cards, 1).contests.map((contest) => contest.status)).toEqual(['tied', 'tied']);
    expect(f.hole(cards, 1).byGolfer).toEqual([0, 0, 0, 0]);
    expect(f.hole(cards, 2).byGolfer).toEqual([2, 2, 0, 0]);
  });

  it('adds one Sweep point each only when the setup turns High/Low Sweep on', () => {
    const f = fixture();
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(3), strokes(5), strokes(4), strokes(6)]), 1, f.ids);
    const sweep: SixesGameDefinition = { ...f.game, highLowSweep: true };
    expect(f.hole(cards, 1, sweep).sweep).toBe(true);
    expect(f.hole(cards, 1, sweep).byGolfer).toEqual([3, 3, 0, 0]);
    expect(f.hole(cards, 1).byGolfer).toEqual([2, 2, 0, 0]);
  });

  it('a pickup loses High to an all-numeric pair while its partner still plays Low', () => {
    const f = fixture();
    // a picks up; b's 3 still wins Low against c + d (4, 4). High goes to c + d.
    const cards = f.withOrder(f.onHole(f.blank, 1, [pickup, strokes(3), strokes(4), strokes(4)]), 1, f.ids);
    const hole = f.hole(cards, 1);
    expect(hole.contests).toEqual([
      { kind: 'high', status: 'won', winnerIds: [f.c, f.d], aScore: null, bScore: 4 },
      { kind: 'low', status: 'won', winnerIds: [f.a, f.b], aScore: 3, bScore: 4 },
    ]);
    expect(hole.byGolfer).toEqual([1, 1, 1, 1]);
  });

  it('a contest neither pair can play is unavailable, never a penalty, and the hole still counts', () => {
    const f = fixture();
    // Both a and b pick up: no Low ball for them, and both pairs cannot be compared on Low.
    const cards = f.withOrder(f.onHole(f.blank, 1, [pickup, { kind: 'did-not-finish' }, strokes(4), strokes(5)]), 1, f.ids);
    const hole = f.hole(cards, 1);
    expect(hole.status).toBe('complete');
    expect(hole.contests.map((contest) => [contest.kind, contest.status])).toEqual([['high', 'won'], ['low', 'unavailable']]);
    expect(hole.byGolfer).toEqual([0, 0, 1, 1]);
  });

  it('waits for every golfer’s saved disposition before scoring a hole', () => {
    const f = fixture();
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(3), strokes(5), strokes(4), unplayed]), 1, f.ids);
    const hole = f.hole(cards, 1);
    expect(hole.status).toBe('pending');
    expect(hole.sides).toEqual([[f.a, f.b], [f.c, f.d]]);
    expect(hole.byGolfer).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('totals and settles a finished round: (4 x points - sum) x stake, once per group', () => {
    const f = fixture();
    let cards = f.withOrder(f.blank, 1, f.ids);
    for (const number of f.snapshot.teeProfile.holes.map((entry) => entry.number)) {
      cards = f.onHole(cards, number, [strokes(3), strokes(5), strokes(4), strokes(6)]);
    }
    const game: SixesGameDefinition = { ...f.game, stakeMinor: 50 };
    const result = f.result(cards, game);
    // Holes 1-6 a+b win both (2 each), 7-12 a+c win both, 13-18 a+d win Low and b+c win High.
    expect(result.players.map((player) => [player.status, player.totalPoints])).toEqual([
      ['complete', 30], ['complete', 18], ['complete', 18], ['complete', 6],
    ]);
    const settlement = calculateSixesSettlement(game, result, (id) => id);
    expect(settlement.status).toBe('complete');
    // Sum 72; a: (120 - 72) x 50 = 2400; b and c: (72 - 72) x 50 = 0; d: (24 - 72) x 50 = -2400.
    expect(settlement.players.map((player) => player.netMinor)).toEqual([2400, 0, 0, -2400]);
  });

  it('plays for points only when the stake is blank', () => {
    const f = fixture();
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(3), strokes(5), strokes(4), strokes(6)]), 1, f.ids);
    expect(calculateSixesSettlement(f.game, f.result(cards), (id) => id).status).toBe('points-only');
  });
});

describe('Sixes net basis', () => {
  it('uses full Course Handicap strokes on each hole when net with full CH', () => {
    // Golfer d gets one stroke on hole 1 (stroke index 1) with CH 1.
    const f = fixture(['0', '0', '0', '1']);
    const game: SixesGameDefinition = { ...f.game, basis: 'net', handicapRule: 'full-course-v1' };
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(4), strokes(5), strokes(4), strokes(5)]), 1, f.ids);
    const hole = f.hole(cards, 1, game);
    expect(hole.contests[0]).toMatchObject({ kind: 'high', winnerIds: [f.c, f.d], aScore: 5, bScore: 4 });
    expect(f.hole(cards, 1).contests[0]?.status).toBe('tied');
  });

  it('subtracts the saved group’s lowest CH when net with SO', () => {
    const f = fixture(['2', '2', '2', '3']);
    const game: SixesGameDefinition = { ...f.game, basis: 'net', handicapRule: 'group-low-v1' };
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(4), strokes(5), strokes(4), strokes(5)]), 1, f.ids);
    expect(f.result(cards, game).players.map((player) => player.playingHandicap)).toEqual([0, 0, 0, 1]);
    expect(f.hole(cards, 1, game).contests[0]).toMatchObject({ winnerIds: [f.c, f.d], bScore: 4 });
  });

  it('is unavailable, never scratch, when a golfer has no handicap input', () => {
    const f = fixture();
    const game: SixesGameDefinition = { ...f.game, basis: 'net', handicapRule: 'full-course-v1' };
    const snapshot = { ...f.snapshot, players: f.snapshot.players.map((player, index) =>
      index === 0 ? { ...player, handicapIndex: null } : player) };
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(4), strokes(5), strokes(4), strokes(5)]), 1, f.ids);
    const [result] = calculateGameResults([game], snapshot, cards);
    expect(result?.sixes?.holes.find((entry) => entry.number === 1)?.status).toBe('unavailable');
    expect(result?.players[0]?.status).toBe('unavailable');
    expect(calculateSixesSettlement({ ...game, stakeMinor: 100 }, result, (id) => id).status).toBe('unavailable');
  });
});

describe('Sixes setup checks', () => {
  it('needs the saved group to hold exactly the game’s four golfers', () => {
    const f = fixture();
    expect(sixesGroupMatches(f.game, f.snapshot.groups)).toBe(true);
    const changed = [{ number: 1, playerIds: [f.a, f.b, f.c] }, { number: 2, playerIds: [f.d] }];
    expect(sixesGroupMatches(f.game, changed)).toBe(false);
    const result = calculateSixes(f.game, [], { layoutNumbers: [1, 2], groups: changed, cards: f.blank });
    expect(result.sixes?.status).toBe('stale-group');
    expect(result.sixes?.holes.every((entry) => entry.status === 'unavailable')).toBe(true);
  });

  it('treats a second receipt for the same game as unavailable rather than choosing one', () => {
    const f = fixture();
    const twice = f.withOrder(f.withOrder(f.blank, 1, f.ids), 2, [f.d, f.c, f.b, f.a]);
    expect(f.result(twice).sixes?.holes.every((entry) => entry.status === 'unavailable')).toBe(true);
  });

  it('compares every scoring and money setting', () => {
    const f = fixture();
    expect(sameSixesDefinition(f.game, { ...f.game })).toBe(true);
    for (const change of [{ rotationHoles: 3 as const }, { orderMode: 'approach' as const }, { highLowSweep: true },
      { stakeMinor: 25 }, { basis: 'net' as const, handicapRule: 'group-low-v1' as const }]) {
      expect(sameSixesDefinition(f.game, { ...f.game, ...change })).toBe(false);
    }
  });

  it('never lets an existing game become Sixes, or a Sixes game become Nines', () => {
    expect(savedGameKindChangeAllowed('stableford', 'sixes')).toBe(false);
    expect(savedGameKindChangeAllowed('sixes', 'nines')).toBe(false);
    expect(savedGameKindChangeAllowed('sixes', 'sixes')).toBe(true);
  });
});

describe('Sixes order changed after scoring', () => {
  function round(f: ReturnType<typeof fixture>, cards: readonly Scorecard[]) {
    return { layoutNumbers: f.snapshot.teeProfile.holes.map((hole) => hole.number), groups: f.snapshot.groups, cards };
  }

  it('scores every played hole with the new order, keeping the receipt and its first hole', () => {
    const f = fixture(undefined, 3);
    const cards = f.withOrder(f.onHole(f.blank, 3, [strokes(3), strokes(4), strokes(5), strokes(5)]), 3, f.ids);
    // Tee flip 12/34 first: golfers a and b win both contests.
    expect(f.hole(cards, 3).byGolfer).toEqual([2, 2, 0, 0]);
    const changed = { ...f.game, playerIds: [f.a, f.c, f.b, f.d], earlierOrders: [f.ids] };
    // Now a and c partner b and d: High ties at 5, and a's 3 wins Low for a and c.
    const result = f.hole(cards, 3, changed);
    expect(result.sides).toEqual([[f.a, f.c], [f.b, f.d]]);
    expect(result.byGolfer).toEqual([1, 0, 1, 0]);
    expect(f.result(cards, changed).sixes?.order).toEqual({ playerIds: [f.a, f.c, f.b, f.d] });
    expect(f.result(cards, changed).sixes?.firstHole).toBe(3);
    // The receipt itself is never rewritten.
    expect(cards[0]?.holes.find((hole) => hole.number === 3)?.score.sixes?.[0]?.order.playerIds).toEqual(f.ids);
  });

  it('checks and stamps the order history the API receives', () => {
    const f = fixture();
    const cards = f.withOrder(f.onHole(f.blank, 1, [strokes(4), strokes(4), strokes(4), strokes(4)]), 1, [f.d, f.c, f.b, f.a]);
    const scored = round(f, cards);
    expect(currentSixesOrder(f.game, scored)).toEqual([f.d, f.c, f.b, f.a]);
    const chosen = { ...f.game, playerIds: [f.a, f.c, f.b, f.d] };
    const stamped = withSixesOrder(f.game, chosen, scored, true);
    expect(stamped).toEqual({ ...chosen, earlierOrders: [[f.d, f.c, f.b, f.a]] });
    expect(sixesOrderProblem(f.game, stamped, scored, true)).toBeNull();
    // Picking the order chosen on the first hole again keeps the saved player order.
    expect(withSixesOrder(f.game, { ...f.game, playerIds: [f.d, f.c, f.b, f.a] }, scored, true)).toEqual(f.game);
    expect(sixesOrderProblem(f.game, chosen, scored, true)).toBe('invalid-order-history');
    expect(sixesOrderProblem(f.game, stamped, round(f, f.blank), true)).toBe('order-pending');
    expect(sameSixesDefinition(f.game, stamped)).toBe(false);
  });

  it('lets only the order change after scoring, never the foursome, rotation or first-teams method', () => {
    const f = fixture();
    const reordered = { ...f.game, playerIds: [f.b, f.a, f.c, f.d], earlierOrders: [f.ids] };
    expect(changeAllowedAfterScoring(f.game, reordered)).toBe(true);
    expect(changesSixesOrder(f.game, reordered)).toBe(true);
    expect(changesSixesOrder(f.game, { ...f.game, stakeMinor: 100 })).toBe(false);
    expect(changeAllowedAfterScoring(f.game, { ...reordered, rotationHoles: 3 as const })).toBe(false);
    expect(changeAllowedAfterScoring(f.game, { ...reordered, orderMode: 'approach' as const })).toBe(false);
    expect(changeAllowedAfterScoring(f.game, { ...reordered, playerIds: [f.a, f.b, f.c, strokeGameId(1699)] })).toBe(false);
  });
});
