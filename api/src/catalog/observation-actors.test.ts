import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { publicFixture } from '../public-access/test-support.js';
import { createPurseHandler } from '../purse/handlers.js';
import { createScoringHandler } from '../scoring/handlers.js';

const marker = 'observationActors=2';
const updateRequired = { status: 426, jsonBody: { code: 'OBSERVATION_ACTORS_CLIENT_UPDATE_REQUIRED' } };

// An ordinary event whose first golfer had their HI fixed from some Quick round, so the organizer's purse and
// leaderboard responses now carry a `public-quick-round-fix` observation.
async function fixture() {
  const f = await publicFixture();
  const playerId = f.input.playerIds[0] ?? '';
  const current = await f.players.get(creator, playerId);
  await f.players.fixPublicIndex(identifier(29000), { eventId: identifier(29001), playerId,
    handicapIndexValue: '12', expectedHandicapIndexValue: current.currentIndex?.value ?? null,
    expectedEtag: '"fictional"' }, current.currentIndex?.id ?? null);
  const limiter = { check: vi.fn().mockResolvedValue(undefined) };
  const verify = vi.fn().mockResolvedValue(creator);
  const context = new InvocationContext({ invocationId: 'fictional-observation-actors', logHandler: () => undefined });
  const request = (method: 'GET' | 'PUT', query: string, body?: unknown) => new HttpRequest({
    method, url: `https://fictional.example.test/api/fixture?${query}`, params: { id: event.id },
    ...(method === 'PUT' ? { headers: { 'Content-Type': 'application/json', 'If-None-Match': '*',
      'Idempotency-Key': identifier(29002) }, body: { string: JSON.stringify(body) } } : {}),
  });
  const purse = createPurseHandler(() => ({ verify, limiter, purse: f.purse }));
  const leaderboard = createScoringHandler(() => ({ verify, limiter, scores: f.scores }), 'event-leaderboard');
  return { ...f, playerId, context, request, purse, leaderboard };
}

describe('observation actor negotiation on organizer purse and leaderboard', () => {
  it('refuses an older browser purse read that holds a Quick round HI fix, and serves a current one', async () => {
    const f = await fixture();
    expect(await f.purse(f.request('GET', ''), f.context)).toMatchObject(updateRequired);
    expect(await f.purse(f.request('GET', marker), f.context)).toMatchObject({ status: 200 });
  });

  it('refuses an older browser purse save before staging or writing anything', async () => {
    const f = await fixture();
    const plan = { eventId: event.id, currency: 'USD', funding: { kind: 'fixed', budgetMinor: 100 },
      pools: [{ id: identifier(29010), name: 'Fictional pot', source: { kind: 'manual' },
        awardUnit: 'pot', amountMinor: 100, recipientIds: [f.playerId] }] };
    const before = new Map(f.rows);
    expect(await f.purse(f.request('PUT', '', { plan, resolutions: [] }), f.context)).toMatchObject(updateRequired);
    expect(await f.purse(f.request('PUT', '', { privateUpload: {} }), f.context)).toMatchObject(updateRequired);
    expect(f.rows).toEqual(before);
  });

  it('refuses only the full leaderboard view for an older browser, since skins details carry no observations',
    async () => {
      const f = await fixture();
      expect(await f.leaderboard(f.request('GET', ''), f.context)).toMatchObject(updateRequired);
      expect(await f.leaderboard(f.request('GET', marker), f.context)).toMatchObject({ status: 200 });
      expect(await f.leaderboard(f.request('GET', 'view=event-skins-details'), f.context))
        .toMatchObject({ status: 200 });
    });
});
