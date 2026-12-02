import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it } from 'vitest';
import { withGameNegotiation } from './game-negotiation.js';
import { sixesOrderChangesQuery } from '../../src/contracts/sixes-order-changes-negotiation.js';
import { sixesQuery } from '../../src/contracts/sixes-negotiation.js';

const golfers = ['00000000-0000-4000-8000-000000039901', '00000000-0000-4000-8000-000000039902',
  '00000000-0000-4000-8000-000000039903', '00000000-0000-4000-8000-000000039904'];

/** A round read with one Sixes game, its order changed after scoring when history is given. */
function roundWith(earlierOrders?: readonly (readonly string[])[]) {
  const game = { id: '00000000-0000-4000-8000-000000039900', name: 'Fictional Sixes', kind: 'sixes', version: 1, basis: 'gross',
    groupNumber: 1, playerIds: golfers, rotationHoles: 6, orderMode: 'tee-flip', highLowSweep: false, stakeMinor: null,
    ...(earlierOrders ? { earlierOrders } : {}) };
  return { games: { configuration: { games: [game] } }, cards: [] };
}

const context = new InvocationContext({ invocationId: 'fictional-sixes-order', logHandler: () => undefined });

function read(body: unknown, query: string) {
  const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/fixture?${sixesQuery}&${query}` });
  return withGameNegotiation(() => Promise.resolve({ status: 200, jsonBody: body }))(request, context);
}

describe('Sixes orders changed after scoring, over HTTP', () => {
  it('tells an older browser to update instead of sending a game it cannot decode', async () => {
    await expect(read(roundWith([[...golfers].reverse()]), '')).resolves.toMatchObject({
      status: 426, jsonBody: { code: 'SIXES_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' },
    });
  });

  it('sends the round to a browser that understands changed orders', async () => {
    await expect(read(roundWith([[...golfers].reverse()]), sixesOrderChangesQuery)).resolves.toMatchObject({ status: 200 });
  });

  it('leaves older browsers alone while the order never changed', async () => {
    await expect(read(roundWith(), '')).resolves.toMatchObject({ status: 200 });
  });
});
