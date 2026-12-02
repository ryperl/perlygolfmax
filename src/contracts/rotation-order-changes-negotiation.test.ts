import { describe, expect, it } from 'vitest';
import { containsChangedRotationOrder } from './rotation-order-changes-negotiation';
import { isDotsDefinition } from './dots';
import { isChurchieDefinition } from './churchie';
import { defaultChurchieSpecialSelections } from '../domain/churchie';

const golfers = ['00000000-0000-4000-8000-000000040101', '00000000-0000-4000-8000-000000040102',
  '00000000-0000-4000-8000-000000040103', '00000000-0000-4000-8000-000000040104'];
const dots = { id: '00000000-0000-4000-8000-000000040100', name: 'Fictional Dots', kind: 'dots', version: 2, mode: 'rotating',
  rotationHoles: 3, groupNumber: 1, playerIds: golfers, specials: [{ kind: 'sandy', units: 1 }], stakeMinor: null };
const churchie = { id: '00000000-0000-4000-8000-000000040110', name: 'Churchie', kind: 'churchy', version: 3, basis: 'net',
  groupNumber: 1, playerIds: golfers, currency: 'USD', amountPerDotMinor: 50, orderMode: 'tee', specials: defaultChurchieSpecialSelections };

describe('rotating Dots and Churchie orders changed after scoring', () => {
  it('decodes an order history of the same golfers, only for rotating Dots and Churchie version 3', () => {
    expect(isDotsDefinition({ ...dots, earlierOrders: [[...golfers].reverse()] })).toBe(true);
    expect(isDotsDefinition({ ...dots, earlierOrders: [] })).toBe(false);
    expect(isDotsDefinition({ ...dots, version: 1, mode: 'individual', rotationHoles: undefined, earlierOrders: [golfers] })).toBe(false);
    expect(isChurchieDefinition({ ...churchie, earlierOrders: [[...golfers].reverse()] })).toBe(true);
    expect(isChurchieDefinition({ ...churchie, earlierOrders: [golfers.slice(1)] })).toBe(false);
  });

  it('finds a changed order and leaves unchanged games alone', () => {
    expect(containsChangedRotationOrder({ games: [{ ...dots, earlierOrders: [golfers] }] })).toBe(true);
    expect(containsChangedRotationOrder({ games: [{ ...churchie, earlierOrders: [golfers] }] })).toBe(true);
    expect(containsChangedRotationOrder({ games: [dots, churchie] })).toBe(false);
  });
});
