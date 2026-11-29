import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import type { BallDropGameDefinition } from '../../../src/domain/games.js';
import { isRecord } from '../../../src/contracts/events.js';
import { ballDropQuery } from '../../../src/contracts/ball-drop-negotiation.js';
import { ninesQuery } from '../../../src/contracts/nines-negotiation.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithBallDropSupport, withGameNegotiation } from '../game-negotiation.js';
import { createScoringHandler } from './handlers.js';

/** The rules query a browser sends from before Ball Drop 3 Net existed. */
const olderBrowserQuery = 'murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1'
  + `&churchyNames=1&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&${ninesQuery}`;
const newerBrowserQuery = `${olderBrowserQuery}&${ballDropQuery}`;

async function fixture() {
  const f = await scoringFixture(4);
  const ids = f.input.playerIds;
  const game: BallDropGameDefinition = { id: identifier(34000), name: 'Fictional Ball Drop', kind: 'ball-drop',
    version: 1, basis: 'net', format: 'ball-drop-three-net',
    teams: [{ id: identifier(34001), name: 'Fictional team', playerIds: ids.slice(0, 4) }] };
  const api = { verify: vi.fn().mockResolvedValue(creator), limiter: { check: vi.fn().mockResolvedValue(undefined) }, scores: f.scores };
  const context = new InvocationContext({ invocationId: 'fictional-ball-drop', logHandler: () => undefined });
  /** Reads round scores through the real route wrapper, as a browser that does or does not ask for 3 Net. */
  async function read(asksForThreeNet: boolean) {
    const query = asksForThreeNet ? newerBrowserQuery : olderBrowserQuery;
    const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/scores?${query}`,
      params: { id: event.id, roundId: f.roundId } });
    return withGameNegotiation(createScoringHandler(() => api, 'scores'))(request, context);
  }
  const saveAsNewClient = (games: readonly BallDropGameDefinition[], etag: string | null, operation: number) =>
    runWithBallDropSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, games, etag, identifier(operation)));
  return { ...f, ids, game, read, saveAsNewClient };
}

function jsonBody(result: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>['read']>>): unknown {
  return 'jsonBody' in result ? result.jsonBody : undefined;
}

describe('Ball Drop 3 Net through the API, without breaking older browsers', () => {
  it('advertises 3 Net and returns its results to browsers that ask', async () => {
    const f = await fixture();
    await f.saveAsNewClient([f.game], null, 34002);
    const response = await f.read(true);
    expect(response.status).toBe(200);
    const value = jsonBody(response);
    expect(isRecord(value) && value.ballDropThreeNet).toBe(true);
    const games = isRecord(value) ? value.games : undefined;
    expect(isRecord(games) && games.configuration).toMatchObject({ games: [f.game] });
  });

  it('a round without 3 Net still reads normally for older browsers', async () => {
    const f = await fixture();
    await f.saveAsNewClient([{ ...f.game, format: 'ball-drop-two-net' }], null, 34003);
    expect((await f.read(false)).status).toBe(200);
  });

  it('an older browser reading a round with 3 Net is told to refresh (426)', async () => {
    const f = await fixture();
    await f.saveAsNewClient([f.game], null, 34004);
    const response = await f.read(false);
    expect(response.status).toBe(426);
    expect(jsonBody(response)).toEqual({ code: 'BALL_DROP_CLIENT_UPDATE_REQUIRED' });
  });

  it('an older browser saving a hole score on a round with 3 Net is refused before anything is stored', async () => {
    const f = await fixture();
    await f.saveAsNewClient([f.game], null, 34005);
    const before = new Map(f.rows);
    await expect(runWithBallDropSupport(false, () => f.scores.write(creator, event.id, f.roundId, f.ids[0] ?? '', 1,
      { kind: 'strokes', strokes: 4 }, null, identifier(34006)))).rejects.toMatchObject({ status: 426 });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('an older browser cannot replace the games on a round with 3 Net', async () => {
    const f = await fixture();
    const saved = await f.saveAsNewClient([f.game], null, 34007);
    const before = new Map(f.rows);
    const etag = saved.round.games?.configuration.etag ?? null;
    await expect(runWithBallDropSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...f.game, format: 'ball-drop-two-net' }], etag, identifier(34008)))).rejects.toMatchObject({ status: 426 });
    expect(new Map(f.rows)).toEqual(before);
  });
});
