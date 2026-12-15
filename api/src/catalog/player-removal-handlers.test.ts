import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import { catalogFixture, identifier } from '../../test/catalog-fixtures.js';
import { creator, member } from '../../test/fixtures.js';
import { createPlayerRemovalHandler } from './player-removal-handlers.js';
import type { PlayerRemovalAction } from './player-removal-handlers.js';
import { TablePlayerRemoval } from './player-removal.js';

async function fixture(organizer = true) {
  const f = catalogFixture();
  const isOrganizer = (identity: { readonly objectId: string }) => identity.objectId === creator.objectId;
  const created = await f.players.createPublic(identifier(800), { displayName: 'Fictional Handler Golfer', handicapIndexValue: '4' });
  const api = {
    verify: vi.fn().mockResolvedValue(organizer ? creator : member),
    limiter: { check: vi.fn().mockResolvedValue(undefined) },
    canManageCatalog: isOrganizer,
    playerRemoval: new TablePlayerRemoval(f.table, isOrganizer),
  };
  async function send(action: PlayerRemovalAction, body: unknown = {}, headers: Record<string, string> = {}) {
    const { etag } = await f.players.get(creator, created.id);
    const request = new HttpRequest({ method: 'POST', url: `https://fictional.example/api/organizer/players/${created.id}/${action}?observationActors=2`,
      params: { playerId: created.id }, headers: { Authorization: 'Bearer fictional', 'Content-Type': 'application/json',
        'If-Match': etag, 'Idempotency-Key': identifier(801), ...headers }, body: { string: JSON.stringify(body) } });
    return createPlayerRemovalHandler(() => api, action)(request, new InvocationContext());
  }
  return { api, send };
}

describe('player removal API boundaries', () => {
  it('requires the organizer before spending the catalog write budget', async () => {
    const f = await fixture(false);
    expect((await f.send('archive')).status).toBe(403);
    expect(f.api.limiter.check).not.toHaveBeenCalled();
  });

  it('archives with an empty body and charges the organizer catalog write budget', async () => {
    const f = await fixture();
    const result = await f.send('archive');
    expect(result.status).toBe(200);
    expect(f.api.limiter.check).toHaveBeenCalledWith(creator, 'catalog-write');
  });

  it('rejects unknown body fields, missing revisions and invalid request IDs', async () => {
    const f = await fixture();
    expect((await f.send('archive', { force: true })).status).toBe(400);
    expect((await f.send('delete', { confirmation: 'Fictional Handler Golfer', force: true })).status).toBe(400);
    expect((await f.send('delete', { confirmation: 42 })).status).toBe(400);
    expect((await f.send('restore', {}, { 'If-Match': '' })).status).toBe(400);
    expect((await f.send('restore', {}, { 'Idempotency-Key': 'invalid' })).status).toBe(400);
  });
});
