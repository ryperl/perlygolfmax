import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it } from 'vitest';
import { withGameNegotiation } from './game-negotiation.js';
import { rotationOrderChangesQuery } from '../../src/contracts/rotation-order-changes-negotiation.js';

const golfers = ['00000000-0000-4000-8000-000000040201', '00000000-0000-4000-8000-000000040202',
  '00000000-0000-4000-8000-000000040203', '00000000-0000-4000-8000-000000040204'];

/** A round read with one rotating Dots game, its order changed after scoring when history is given. */
function roundWith(earlierOrders?: readonly (readonly string[])[]) {
  const game = { id: '00000000-0000-4000-8000-000000040200', name: 'Fictional Dots', kind: 'dots', version: 2, mode: 'rotating',
    rotationHoles: 3, groupNumber: 1, playerIds: golfers, specials: [], stakeMinor: null, ...(earlierOrders ? { earlierOrders } : {}) };
  return { games: { configuration: { games: [game] } }, cards: [] };
}

const context = new InvocationContext({ invocationId: 'fictional-rotation-order', logHandler: () => undefined });

function read(body: unknown, query: string) {
  const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/fixture?${query}` });
  return withGameNegotiation(() => Promise.resolve({ status: 200, jsonBody: body }))(request, context);
}

describe('rotating Dots and Churchie orders changed after scoring, over HTTP', () => {
  it('tells an older browser to update instead of sending a game it cannot decode', async () => {
    await expect(read(roundWith([[...golfers].reverse()]), '')).resolves.toMatchObject({
      status: 426, jsonBody: { code: 'ROTATION_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' },
    });
  });

  it('sends the round to a browser that understands changed orders', async () => {
    await expect(read(roundWith([[...golfers].reverse()]), rotationOrderChangesQuery)).resolves.toMatchObject({ status: 200 });
  });

  it('leaves older browsers alone while the order never changed', async () => {
    await expect(read(roundWith(), '')).resolves.toMatchObject({ status: 200 });
  });
});
