import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it } from 'vitest';
import type { SixesGameDefinition } from '../../../src/domain/sixes.js';
import { creator, event } from '../../test/fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { publicFixture } from '../public-access/test-support.js';
import { createPublicHandler } from '../public-access/handlers.js';
import { runWithSixesSupport, withGameNegotiation } from '../game-negotiation.js';
import { sixesQuery } from '../../../src/contracts/sixes-negotiation.js';

/** A public round whose first saved foursome plays one 3s game. */
async function fixture() {
  const f = await publicFixture();
  const group = f.input.playerIds.slice(0, 4);
  const game: SixesGameDefinition = { id: identifier(34000), name: 'Fictional public 3s', kind: 'sixes', version: 1,
    basis: 'gross', groupNumber: 1, playerIds: group, rotationHoles: 3, orderMode: 'approach', highLowSweep: false,
    stakeMinor: null };
  const setup = await runWithSixesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [game], null,
    identifier(34001)));
  const publicApi = { publicEvents: f.publicEvents, workspace: f.workspace, scores: f.scores, purse: f.purse,
    limiter: { check: () => Promise.resolve() } };
  const context = new InvocationContext({ invocationId: 'fictional-sixes-http', logHandler: () => undefined });
  const anchor = group[0] ?? '';
  /** A public hole save through the real route wrapper, as the score entry page sends it. */
  function put(action: 'score-hole' | 'score-game-hole', body: unknown, query: string, operation: number) {
    const request = new HttpRequest({ method: 'PUT', url: `https://fictional.example.test/api/fixture?${query}`,
      params: { id: event.id, roundId: f.roundId, playerId: anchor, holeNumber: '1' },
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': identifier(operation), 'If-None-Match': '*' },
      body: { string: JSON.stringify(body) } });
    return withGameNegotiation(createPublicHandler(() => publicApi, action))(request, context);
  }
  const order = { number: 1, gameId: game.id, gameEtag: setup.round.games?.configuration.etag ?? '',
    order: { playerIds: [...group].reverse() } };
  return { ...f, game, put, order };
}

describe('Sixes order receipts over HTTP', () => {
  it('a public scorer saves the first-hole order through the game hole route', async () => {
    const f = await fixture();
    const response = await f.put('score-game-hole', { score: { kind: 'strokes', strokes: 4, sixes: [f.order] } },
      sixesQuery, 34002);
    expect(response.status).toBe(200);
  });

  it('a browser that does not ask for Sixes is refused before anything is stored', async () => {
    const f = await fixture();
    const rows = new Map(f.rows);
    const response = await f.put('score-hole', { score: { kind: 'strokes', strokes: 4 } }, '', 34003);
    expect(response).toMatchObject({ status: 426, jsonBody: { code: 'SIXES_CLIENT_UPDATE_REQUIRED' } });
    expect(new Map(f.rows)).toEqual(rows);
  });
});
