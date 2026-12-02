import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it } from 'vitest';
import { withGameNegotiation } from './game-negotiation.js';
import { wolfOrderChangesQuery } from '../../src/contracts/wolf-order-changes-negotiation.js';

const golfers = ['00000000-0000-4000-8000-000000039601', '00000000-0000-4000-8000-000000039602',
  '00000000-0000-4000-8000-000000039603', '00000000-0000-4000-8000-000000039604'];

/** A round read with one earned Wolf game, its order changed after scoring when history is given. */
function roundWith(earlierOrders?: readonly (readonly string[])[]) {
  const game = { id: '00000000-0000-4000-8000-000000039600', name: 'Fictional Wolf', kind: 'wolf', version: 2, stakeMinor: null,
    basis: 'gross', groupNumber: 1, playerIds: golfers, allowPig: false, ...(earlierOrders ? { earlierOrders } : {}) };
  return { games: { configuration: { games: [game] } }, cards: [] };
}

const context = new InvocationContext({ invocationId: 'fictional-wolf-order', logHandler: () => undefined });

function read(body: unknown, query: string) {
  const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/fixture?${query}` });
  return withGameNegotiation(() => Promise.resolve({ status: 200, jsonBody: body }))(request, context);
}

describe('earned Wolf orders changed after scoring, over HTTP', () => {
  it('tells an older browser to update instead of sending a game it cannot decode', async () => {
    await expect(read(roundWith([[...golfers].reverse()]), '')).resolves.toMatchObject({
      status: 426, jsonBody: { code: 'WOLF_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' },
    });
  });

  it('sends the round to a browser that understands changed orders', async () => {
    await expect(read(roundWith([[...golfers].reverse()]), wolfOrderChangesQuery)).resolves.toMatchObject({ status: 200 });
  });

  it('leaves older browsers alone while the order never changed', async () => {
    await expect(read(roundWith(), '')).resolves.toMatchObject({ status: 200 });
  });
});
