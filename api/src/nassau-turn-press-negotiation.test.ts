import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it } from 'vitest';
import { withGameNegotiation } from './game-negotiation.js';
import { nassauTurnPressQuery } from '../../src/contracts/nassau-turn-press-negotiation.js';

const stakes = { currency: 'USD', frontMinor: 500, backMinor: 500, overallMinor: 1000 };
const plainNassau = { id: '00000000-0000-4000-8000-000000041900', kind: 'nassau', stakes };

function roundWith(game: Record<string, unknown>) {
  return { games: { configuration: { games: [game] } }, cards: [] };
}

const context = new InvocationContext({ invocationId: 'fictional-nassau-turn-press', logHandler: () => undefined });

function read(body: unknown, query: string) {
  const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/fixture?${query}` });
  return withGameNegotiation(() => Promise.resolve({ status: 200, jsonBody: body }))(request, context);
}

describe('Nassau turn press over HTTP', () => {
  it('tells an older browser to update instead of sending a turn-press Nassau it would misread', async () => {
    await expect(read(roundWith({ ...plainNassau, turnPress: 'one-down-v1' }), '')).resolves.toMatchObject({
      status: 426, jsonBody: { code: 'NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED' },
    });
  });

  it('sends the turn-press Nassau to a browser that asks with the marker', async () => {
    await expect(read(roundWith({ ...plainNassau, turnPress: 'one-down-v1' }), nassauTurnPressQuery))
      .resolves.toMatchObject({ status: 200 });
  });

  it('accepts only the exact marker value', async () => {
    const body = roundWith({ ...plainNassau, turnPress: 'one-down-v1' });
    await expect(read(body, 'nassauTurnPress=2')).resolves.toMatchObject({ status: 426 });
    await expect(read(body, 'nassauTurnPress=1&nassauTurnPress=1')).resolves.toMatchObject({ status: 426 });
  });

  it('leaves older browsers alone on rounds without the turn press', async () => {
    await expect(read(roundWith(plainNassau), '')).resolves.toMatchObject({ status: 200 });
  });
});
