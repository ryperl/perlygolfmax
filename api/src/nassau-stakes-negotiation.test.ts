import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it } from 'vitest';
import { withGameNegotiation } from './game-negotiation.js';
import { nassauStakesQuery } from '../../src/contracts/nassau-stakes-negotiation.js';

const gameId = '00000000-0000-4000-8000-000000035000';
const stakes = { currency: 'USD', frontMinor: 100, backMinor: 100, overallMinor: 200 };
const game = { id: gameId, kind: 'nassau', stakes };

/** A press proof in the saved format: [game, round, bet, holes], with the game's three stakes at 5–7. */
function proof(front: number) {
  return `nassau-v1:${JSON.stringify([[gameId, 'gross', 'singles', 1, [], front, 100, 200, false], [], [], []])}`;
}

function roundWith(pressFront: number) {
  return {
    games: { configuration: { games: [game] } },
    cards: [{ holes: [{ score: { nassau: [{ gameId, presses: [{ id: 'fictional-press', proof: proof(pressFront) }] }] } }] }],
  };
}

const context = new InvocationContext({ invocationId: 'fictional-nassau-stakes', logHandler: () => undefined });

function read(body: unknown, query: string) {
  const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/fixture?${query}` });
  return withGameNegotiation(() => Promise.resolve({ status: 200, jsonBody: body }))(request, context);
}

describe('repriced Nassau presses over HTTP', () => {
  it('tells an older browser to update instead of sending a press it would reject', async () => {
    await expect(read(roundWith(50), '')).resolves.toMatchObject({
      status: 426, jsonBody: { code: 'NASSAU_STAKES_CLIENT_UPDATE_REQUIRED' },
    });
  });

  it('sends the repriced press to a browser that understands it', async () => {
    await expect(read(roundWith(50), nassauStakesQuery)).resolves.toMatchObject({ status: 200 });
  });

  it('leaves older browsers alone while every press still matches the saved stakes', async () => {
    await expect(read(roundWith(100), '')).resolves.toMatchObject({ status: 200 });
  });
});
