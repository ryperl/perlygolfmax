import { describe, expect, it } from 'vitest';
import { strokeGameFixture, strokeGameId } from './stroke-games.test-support.js';
import { calculateWolf, isEarlierOrderChoice, withWolfRotation, wolfForHole, wolfOrder, wolfOrderProblem } from './wolf.js';
import type { WolfGameDefinition, WolfHoleRecord, WolfRoundInput } from './wolf.js';
import { changeAllowedAfterScoring, changesEarnedWolfOrder } from './game-money.js';

/** A nine-hole earned Wolf round where every golfer scored 4 on every hole. */
function fixture() {
  const f = strokeGameFixture(9);
  const golfers = f.cards.map((card) => card.playerId);
  const game: WolfGameDefinition = { id: strokeGameId(970), name: 'Fictional earned Wolf', kind: 'wolf', version: 2,
    stakeMinor: null, basis: 'gross', groupNumber: 1, playerIds: golfers, allowPig: true };
  const round: WolfRoundInput = { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups,
    players: f.snapshot.players.map((player) => ({ playerId: player.playerId, displayName: player.displayName,
      layout: f.snapshot.teeProfile.holes, strokeAllocation: true, handicap: 0 })) };
  const cards = f.cards.map((card) => ({ ...card,
    holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'strokes' as const, strokes: 4 } })) }));
  return { game, golfers, round, cards };
}

function blind(game: WolfGameDefinition, number: number, orderVersion?: number): WolfHoleRecord {
  return { number, choice: { gameId: game.id, gameEtag: 'fictional-v2', mode: 'blind',
    ...(orderVersion === undefined ? {} : { orderVersion }) } };
}

/** The same golfers with the first two Wolves swapped, after the original order is kept as history. */
function swappedFirstTwo(game: WolfGameDefinition): WolfGameDefinition {
  const [first, second, ...rest] = game.playerIds;
  return { ...game, playerIds: [second ?? '', first ?? '', ...rest], earlierOrders: [game.playerIds] };
}

describe('earned Wolf order changed after scoring', () => {
  it('keeps counting choices whose Wolf is unchanged and holds the others for review', () => {
    const f = fixture();
    const records = [1, 2, 3].map((number) => blind(f.game, number));
    const changed = swappedFirstTwo(f.game);
    const result = calculateWolf(changed, f.round, f.cards, records);
    const holes = result.holes.filter((hole) => hole.number <= 3);
    // Holes 1 and 2 swapped Wolves; hole 3 keeps the same Wolf.
    expect(holes.map((hole) => [hole.wolfId, hole.status, hole.earlierOrderChoice ?? false])).toEqual([
      [f.golfers[1], 'pending', true], [f.golfers[0], 'pending', true], [f.golfers[2], 'tied', false],
    ]);
    expect(records.map((record) => isEarlierOrderChoice(changed, f.round, records, record))).toEqual([true, true, false]);
    expect(result.status).toBe('in-progress');
  });

  it('counts a hole declared again under the new order', () => {
    const f = fixture();
    const changed = swappedFirstTwo(f.game);
    const records = [blind(f.game, 1, 1), blind(f.game, 2)];
    const result = calculateWolf(changed, f.round, f.cards, records);
    expect(result.holes[0]).toMatchObject({ wolfId: f.golfers[1], mode: 'blind', status: 'tied' });
    expect(result.holes[0]?.earlierOrderChoice).toBeUndefined();
    // A choice claiming a later order than the game has is invalid, never counted.
    expect(calculateWolf(changed, f.round, f.cards, [blind(f.game, 1, 2)]).holes[0]?.reason).toBe('invalid-wolf-choice');
  });

  it('never marks choices of a game whose order never changed', () => {
    const f = fixture();
    const records = [1, 2].map((number) => blind(f.game, number));
    const result = calculateWolf(f.game, f.round, f.cards, records);
    expect(result.holes.some((hole) => hole.earlierOrderChoice)).toBe(false);
    expect(JSON.stringify(result)).not.toContain('earlierOrderChoice');
  });

  it('uses the saved player order instead of the first-tee receipt once the order changed', () => {
    const f = fixture();
    const firstTee = { ...f.game, orderMode: 'first-tee-v1' as const };
    const receipt: WolfHoleRecord = { number: 1, choice: { gameId: f.game.id, gameEtag: 'fictional-v2', mode: 'order' },
      order: { playerIds: [...f.golfers].reverse() } };
    expect(wolfOrder(firstTee, f.round, [receipt])?.playerIds).toEqual([...f.golfers].reverse());
    const changed = { ...firstTee, earlierOrders: [[...f.golfers].reverse()] };
    expect(wolfOrder(changed, f.round, [receipt])?.playerIds).toEqual(f.golfers);
    expect(wolfForHole(changed, f.round, 1, [receipt], 0)).toBe(f.golfers[3]);
    expect(wolfForHole(changed, f.round, 1, [receipt])).toBe(f.golfers[0]);
  });

  it('adds the rotation in use to the history only when the scorer picks a new one after scoring', () => {
    const f = fixture();
    const reversed = { ...f.game, playerIds: [...f.golfers].reverse() };
    expect(withWolfRotation(f.game, reversed, f.round, [], false)).toEqual(reversed);
    expect(withWolfRotation(f.game, reversed, f.round, [], true)).toEqual({ ...reversed, earlierOrders: [f.golfers] });
    expect(withWolfRotation(f.game, { ...f.game, stakeMinor: 50 }, f.round, [], true)).toEqual({ ...f.game, stakeMinor: 50 });
    const firstTee = { ...f.game, orderMode: 'first-tee-v1' as const };
    const receipt: WolfHoleRecord = { number: 1, choice: { gameId: f.game.id, gameEtag: 'fictional-v2', mode: 'order' },
      order: { playerIds: [...f.golfers].reverse() } };
    // Picking the order already chosen on the tee keeps the saved player order, so nothing changes.
    expect(withWolfRotation(firstTee, { ...firstTee, playerIds: [...f.golfers].reverse() }, f.round, [receipt], true)).toEqual(firstTee);
    // Picking the saved player order of a first-tee game is a real change from the tee order.
    expect(withWolfRotation(firstTee, firstTee, f.round, [receipt], true))
      .toEqual({ ...firstTee, earlierOrders: [[...f.golfers].reverse()] });
  });

  it('checks the order history the API receives', () => {
    const f = fixture();
    const reversed = { ...f.game, playerIds: [...f.golfers].reverse() };
    expect(wolfOrderProblem(f.game, reversed, f.round, [], false)).toBeNull();
    expect(wolfOrderProblem(f.game, { ...reversed, earlierOrders: [f.golfers] }, f.round, [], true)).toBeNull();
    expect(wolfOrderProblem(f.game, reversed, f.round, [], true)).toBe('invalid-order-history');
    expect(wolfOrderProblem(f.game, { ...f.game, earlierOrders: [f.golfers] }, f.round, [], true)).toBe('invalid-order-history');
    expect(wolfOrderProblem(f.game, { ...reversed, earlierOrders: [reversed.playerIds] }, f.round, [], true))
      .toBe('invalid-order-history');
    expect(wolfOrderProblem(f.game, { ...reversed, earlierOrders: [f.golfers] }, f.round, [], false))
      .toBe('invalid-order-history');
    const firstTee = { ...f.game, orderMode: 'first-tee-v1' as const };
    expect(wolfOrderProblem(firstTee, { ...firstTee, earlierOrders: [f.golfers] }, f.round, [], true)).toBe('order-pending');
  });

  it('lets only earned Wolf change its order after scoring, never its foursome', () => {
    const f = fixture();
    const reversed = { ...f.game, playerIds: [...f.golfers].reverse(), earlierOrders: [f.golfers] };
    expect(changeAllowedAfterScoring(f.game, reversed)).toBe(true);
    expect(changesEarnedWolfOrder(f.game, reversed)).toBe(true);
    expect(changesEarnedWolfOrder(f.game, { ...f.game, stakeMinor: 50 })).toBe(false);
    const legacy = { ...f.game, version: 1 as const };
    expect(changeAllowedAfterScoring(legacy, { ...legacy, playerIds: [...f.golfers].reverse() })).toBe(false);
    const outsider = { ...f.game, playerIds: [...f.golfers.slice(0, 3), strokeGameId(999)] };
    expect(changeAllowedAfterScoring(f.game, outsider)).toBe(false);
  });

  it('keeps final-hole choices for the saved comeback Wolf, who does not change with the order', () => {
    const f = fixture();
    const prefix = [1, 2, 3, 4, 5, 6, 7].map((number) => blind(f.game, number));
    const candidate = calculateWolf(f.game, f.round, f.cards, prefix).comeback?.receipt;
    if (!candidate) throw new Error('Missing fictional comeback');
    const final: WolfHoleRecord = { ...blind(f.game, 8), comeback: candidate };
    const result = calculateWolf(swappedFirstTwo(f.game), f.round, f.cards, [...prefix, final]);
    expect(result.comeback).toMatchObject({ status: 'saved', receipt: candidate });
    expect(result.holes.find((hole) => hole.number === 8)).toMatchObject({ wolfId: candidate.wolfId, mode: 'blind', status: 'tied' });
    expect(result.holes.find((hole) => hole.number === 8)?.earlierOrderChoice).toBeUndefined();
    // Hole 9's rotation Wolf would change with the swap, but the comeback Wolf plays it, so its choice stays locked.
    expect(isEarlierOrderChoice(swappedFirstTwo(f.game), f.round, prefix, blind(f.game, 9))).toBe(false);
    expect(isEarlierOrderChoice(swappedFirstTwo(f.game), f.round, prefix, blind(f.game, 1))).toBe(true);
  });
});
