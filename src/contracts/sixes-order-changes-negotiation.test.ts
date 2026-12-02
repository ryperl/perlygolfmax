import { describe, expect, it } from 'vitest';
import { containsChangedSixesOrder } from './sixes-order-changes-negotiation';
import { isSixesDefinition } from './sixes';

const golfers = ['00000000-0000-4000-8000-000000039951', '00000000-0000-4000-8000-000000039952',
  '00000000-0000-4000-8000-000000039953', '00000000-0000-4000-8000-000000039954'];
const game = { id: '00000000-0000-4000-8000-000000039950', name: 'Fictional Sixes', kind: 'sixes', version: 1, basis: 'gross',
  groupNumber: 1, playerIds: golfers, rotationHoles: 6, orderMode: 'tee-flip', highLowSweep: false, stakeMinor: null };

describe('Sixes orders changed after scoring', () => {
  it('decodes an order history of the same four golfers', () => {
    expect(isSixesDefinition({ ...game, earlierOrders: [[...golfers].reverse()] })).toBe(true);
    expect(isSixesDefinition({ ...game, earlierOrders: [] })).toBe(false);
    expect(isSixesDefinition({ ...game, earlierOrders: [golfers.slice(1)] })).toBe(false);
  });

  it('finds a changed order and leaves unchanged games alone', () => {
    expect(containsChangedSixesOrder({ games: [{ ...game, earlierOrders: [golfers] }] })).toBe(true);
    expect(containsChangedSixesOrder({ games: [game] })).toBe(false);
  });
});
