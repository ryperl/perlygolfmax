import { describe, expect, it } from 'vitest';
import { containsChangedWolfOrder } from './wolf-order-changes-negotiation';
import { isWolfChoice, isWolfDefinition } from './wolf';

const golfers = ['00000000-0000-4000-8000-000000039701', '00000000-0000-4000-8000-000000039702',
  '00000000-0000-4000-8000-000000039703', '00000000-0000-4000-8000-000000039704'];
const earned = { id: '00000000-0000-4000-8000-000000039700', name: 'Fictional Wolf', kind: 'wolf', version: 2, stakeMinor: null,
  basis: 'gross', groupNumber: 1, playerIds: golfers, allowPig: false };
const choice = { gameId: earned.id, gameEtag: 'fictional-revision', mode: 'blind' };

describe('earned Wolf orders changed after scoring', () => {
  it('decodes the order history of an earned Wolf game, always the same four golfers', () => {
    expect(isWolfDefinition({ ...earned, earlierOrders: [[...golfers].reverse()] })).toBe(true);
    expect(isWolfDefinition({ ...earned, earlierOrders: [] })).toBe(false);
    expect(isWolfDefinition({ ...earned, earlierOrders: [golfers.slice(0, 3)] })).toBe(false);
    expect(isWolfDefinition({ ...earned, earlierOrders: [[golfers[0], golfers[0], golfers[1], golfers[2]]] })).toBe(false);
    expect(isWolfDefinition({ ...earned, earlierOrders: [[...golfers.slice(0, 3), '00000000-0000-4000-8000-000000039799']] }))
      .toBe(false);
    expect(isWolfDefinition({ ...earned, version: 1, earlierOrders: [golfers] })).toBe(false);
  });

  it('decodes the order version of a choice, never on a first-tee order entry', () => {
    expect(isWolfChoice({ ...choice, orderVersion: 1 })).toBe(true);
    expect(isWolfChoice({ ...choice, mode: 'partner', partnerId: golfers[1], orderVersion: 2 })).toBe(true);
    for (const orderVersion of [0, 1.5, '1']) expect(isWolfChoice({ ...choice, orderVersion })).toBe(false);
    expect(isWolfChoice({ ...choice, mode: 'order', orderVersion: 1 })).toBe(false);
  });

  it('finds a changed order in a game or a choice, and leaves unchanged rounds alone', () => {
    expect(containsChangedWolfOrder({ games: [{ ...earned, earlierOrders: [golfers] }] })).toBe(true);
    expect(containsChangedWolfOrder({ cards: [{ holes: [{ score: { wolf: [{ number: 1, choice: { ...choice, orderVersion: 1 } }] } }] }] }))
      .toBe(true);
    expect(containsChangedWolfOrder({ games: [earned], cards: [{ holes: [{ score: { wolf: [{ number: 1, choice }] } }] }] }))
      .toBe(false);
  });
});
