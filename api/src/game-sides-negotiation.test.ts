import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it } from 'vitest';
import { withGameNegotiation } from './game-negotiation.js';
import { gameSidesQuery } from '../../src/contracts/game-sides-negotiation.js';

const golfers = ['00000000-0000-4000-8000-000000039501', '00000000-0000-4000-8000-000000039502'];

/** A round read with one singles Nassau, its sides changed after scoring when a version is given. */
function roundWith(sidesVersion?: number) {
  const game = { id: '00000000-0000-4000-8000-000000039500', name: 'Fictional Nassau', kind: 'nassau', version: 1,
    basis: 'gross', groupNumber: 1, variant: 'singles', automaticPresses: false,
    sides: golfers.map((id, index) => ({ id: `00000000-0000-4000-8000-00000003951${String(index)}`, name: 'Side', playerIds: [id] })),
    stakes: { currency: 'USD', frontMinor: 100, backMinor: 100, overallMinor: 200 },
    ...(sidesVersion === undefined ? {} : { sidesVersion }) };
  return { games: { configuration: { games: [game] } }, cards: [] };
}

const context = new InvocationContext({ invocationId: 'fictional-game-sides', logHandler: () => undefined });

function read(body: unknown, query: string) {
  const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/fixture?${query}` });
  return withGameNegotiation(() => Promise.resolve({ status: 200, jsonBody: body }))(request, context);
}

describe('Nassau sides changed after scoring, over HTTP', () => {
  it('tells an older browser to update instead of sending a game it cannot decode', async () => {
    await expect(read(roundWith(1), '')).resolves.toMatchObject({
      status: 426, jsonBody: { code: 'GAME_SIDES_CLIENT_UPDATE_REQUIRED' },
    });
  });

  it('sends the round to a browser that understands changed sides', async () => {
    await expect(read(roundWith(1), gameSidesQuery)).resolves.toMatchObject({ status: 200 });
  });

  it('leaves older browsers alone while the sides never changed', async () => {
    await expect(read(roundWith(), '')).resolves.toMatchObject({ status: 200 });
  });
});
