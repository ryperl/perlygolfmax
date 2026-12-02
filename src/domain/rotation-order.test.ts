import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition, DotsHoleRecord } from './dots.js';
import { dotsRotationContext } from './dots.js';
import type { DotRoundInput } from './dot-context.js';
import { churchieV3Context } from './churchie-v3.js';
import { churchieV3Fixture } from './churchie-v3.test-support.js';
import { changeAllowedAfterScoring } from './game-money.js';
import { sameGameDefinitions } from './games.js';
import { changesRotationOrder, currentRotationOrder, rotationOrderProblem, withRotationOrder } from './rotation-order.js';

const ids = ['A', 'B', 'C', 'D'];

/** Rotating 3s Dots for golfers A-D; the order A-B-C-D was chosen on hole 1 when `ordered`. */
function dotsFixture(ordered = true) {
  const game: Extract<DotsGameDefinition, { readonly mode: 'rotating' }> = { id: 'dots-order', name: 'Fictional rotating Dots',
    kind: 'dots', version: 2, mode: 'rotating', rotationHoles: 3, playerIds: ['D', 'C', 'B', 'A'], groupNumber: 1,
    specials: [{ kind: 'sandy', units: 1 }], stakeMinor: 100 };
  const layout = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, sourceId: i + 1, allocation: i + 1, length: 300 }));
  const receipt: DotsHoleRecord = { number: 1, gameId: game.id, gameEtag: 'fictional-revision', players: [], contests: [],
    rotation: { playerIds: ids } };
  const round: DotRoundInput = { layout, groups: [{ number: 1, playerIds: ids }],
    cards: ids.map((playerId, index) => ({ playerId, displayName: playerId, etag: null, updatedAt: null,
      holes: layout.map(({ number }) => ({ number, score: { kind: 'strokes' as const, strokes: 4,
        ...(index === 0 && number === 1 && ordered ? { dots: [receipt] } : {}) } })) })) };
  return { game, round, receipt };
}

describe('rotating Dots order changed after scoring', () => {
  it('pairs every played hole with the new order and keeps the receipt fixing the first hole', () => {
    const f = dotsFixture();
    expect(dotsRotationContext(f.game, f.round, [f.receipt]).contexts[0]?.sides).toEqual([['A', 'B'], ['C', 'D']]);
    const changed = { ...f.game, playerIds: ['A', 'C', 'B', 'D'], earlierOrders: [ids] };
    const context = dotsRotationContext(changed, f.round, [f.receipt]);
    expect(context.firstHole).toBe(1);
    expect(context.rotation).toEqual({ playerIds: ['A', 'C', 'B', 'D'] });
    expect(context.contexts[0]?.sides).toEqual([['A', 'C'], ['B', 'D']]);
    expect(f.receipt.rotation).toEqual({ playerIds: ids });
  });

  it('stamps and checks the history, and waits for an order chosen on the first hole', () => {
    const f = dotsFixture();
    expect(currentRotationOrder(f.game, f.round)).toEqual(ids);
    const stamped = withRotationOrder(f.game, { ...f.game, playerIds: ['A', 'C', 'B', 'D'] }, f.round, true);
    expect(stamped).toEqual({ ...f.game, playerIds: ['A', 'C', 'B', 'D'], earlierOrders: [ids] });
    expect(rotationOrderProblem(f.game, stamped, f.round, true)).toBeNull();
    expect(withRotationOrder(f.game, { ...f.game, playerIds: ids }, f.round, true)).toEqual(f.game);
    expect(changesRotationOrder(f.game, stamped)).toBe(true);
    expect(sameGameDefinitions([f.game], [stamped])).toBe(false);
    const unordered = dotsFixture(false);
    expect(rotationOrderProblem(unordered.game, stamped, unordered.round, true)).toBe('order-pending');
  });

  it('lets only the order change after scoring, never the foursome, mode or rotation length', () => {
    const f = dotsFixture();
    const changed = { ...f.game, playerIds: ['A', 'C', 'B', 'D'], earlierOrders: [ids] };
    expect(changeAllowedAfterScoring(f.game, changed)).toBe(true);
    expect(changeAllowedAfterScoring(f.game, { ...changed, rotationHoles: 6 as const })).toBe(false);
    expect(changeAllowedAfterScoring(f.game, { ...changed, playerIds: ['A', 'B', 'C', 'E'] })).toBe(false);
    const fixed: DotsGameDefinition = { id: 'dots-fixed', name: 'Fictional fixed Dots', kind: 'dots', version: 1, mode: 'fixed',
      groupNumber: 1, playerIds: ids, partnerIds: ids, specials: [], stakeMinor: null };
    expect(changeAllowedAfterScoring(fixed, { ...fixed, partnerIds: ['A', 'C', 'B', 'D'] })).toBe(false);
    expect(changesRotationOrder(fixed, { ...fixed, playerIds: [...ids].reverse() })).toBe(false);
  });
});

describe('Churchie version 3 order changed after scoring', () => {
  it('uses the saved player order instead of the approach receipt once the order changed', () => {
    const f = churchieV3Fixture();
    const round = { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups, cards: f.cards };
    const [a = '', b = '', c = '', d = ''] = f.ids;
    expect(churchieV3Context(f.game, round).contexts[0]?.sides).toEqual([[a, d], [b, c]]);
    const changed = withRotationOrder(f.game, { ...f.game, playerIds: [a, c, b, d] }, round, true);
    expect(changed).toEqual({ ...f.game, playerIds: [a, c, b, d], earlierOrders: [f.ids] });
    const changedGame = { ...f.game, playerIds: [a, c, b, d], earlierOrders: [f.ids] };
    expect(churchieV3Context(changedGame, round).contexts[0]?.sides).toEqual([[a, d], [c, b]]);
    expect(changeAllowedAfterScoring(f.game, changed)).toBe(true);
  });

  it('changes a tee-order game from its saved player order, and waits for an approach order to be chosen', () => {
    const tee = churchieV3Fixture(18, 1, 'tee');
    const teeRound = { layout: tee.snapshot.teeProfile.holes, groups: tee.snapshot.groups, cards: tee.cards };
    expect(currentRotationOrder(tee.game, teeRound)).toEqual(tee.ids);
    const reversed = [...tee.ids].reverse();
    expect(rotationOrderProblem(tee.game, { ...tee.game, playerIds: reversed, earlierOrders: [tee.ids] }, teeRound, true)).toBeNull();
    const approach = churchieV3Fixture();
    // The same scores without the approach order chosen on the first hole.
    const unordered = approach.cards.map((card) => ({ ...card, holes: card.holes.map((hole) => ({ ...hole,
      score: { kind: 'strokes' as const, strokes: 4 } })) }));
    const blankRound = { layout: approach.snapshot.teeProfile.holes, groups: approach.snapshot.groups, cards: unordered };
    expect(rotationOrderProblem(approach.game, { ...approach.game, playerIds: reversed, earlierOrders: [approach.ids] }, blankRound, true))
      .toBe('order-pending');
    expect(changeAllowedAfterScoring(approach.game, { ...approach.game, orderMode: 'tee' as const })).toBe(false);
  });
});
