import { describe, expect, it, vi } from 'vitest';
import { createCatalogClient } from './catalog';
import { EventChangedError, SessionExpiredError } from './events';
import {
  fictionalEntry, fictionalId, fictionalImport, fictionalManifest, fictionalPlayers,
  fictionalProfile, fictionalVersion,
} from './catalog.test-support';

const signal = () => new AbortController().signal;
const response = (value: unknown) => new Response(JSON.stringify(value));
const url = 'https://fictional.example.test/api';
const token = () => Promise.resolve('fictional-token');

describe('catalog API client', () => {
  it('reads one protected player and conditionally refreshes only the selected event from an acknowledged observation', async () => {
    const player = fictionalPlayers[0];
    if (!player) throw new Error('Missing fictional player.');
    const eventId = fictionalId(50), observationId = fictionalId(800), operationId = fictionalId(801);
    const saved = { eventId, playerId: player.id, etag: 'event-v2',
      updatedRoundIds: [fictionalId(70)], completedRoundIds: [fictionalId(71)] };
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(response(player)).mockResolvedValueOnce(response(saved));
    const client = createCatalogClient(url, token, send);
    await expect(client.player(player.id, signal())).resolves.toEqual(player);
    await expect(client.refreshEventIndex(eventId, player.id, observationId, 'event-v1', operationId, signal())).resolves.toEqual(saved);
    expect(send.mock.calls.map(([path]) => path)).toEqual([
      `${url}/catalog/players/${player.id}?observationActors=2`, `${url}/events/${eventId}/players/${player.id}/handicap-refresh?wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1&sixesOrderChanges=1&rotationOrderChanges=1&nassauTurnPress=1&nassauDots=1&hoganMurphy=1&wolfDecline=1`,
    ]);
    expect(send.mock.calls[1]?.[1]).toMatchObject({ method: 'POST', cache: 'no-store', credentials: 'omit',
      body: JSON.stringify({ observationId }), headers: { Authorization: 'Bearer fictional-token',
        'If-Match': 'event-v1', 'Idempotency-Key': operationId } });
  });
  it('rejects mismatched protected player/event acknowledgements and invalid refresh identifiers before sending', async () => {
    const player = fictionalPlayers[0];
    if (!player) throw new Error('Missing fictional player.');
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ ...player, id: fictionalId(999) }))
      .mockResolvedValueOnce(response({ eventId: fictionalId(99), playerId: player.id, etag: 'v2',
        updatedRoundIds: [], completedRoundIds: [] }));
    const client = createCatalogClient(url, token, send);
    await expect(client.player(player.id, signal())).rejects.toThrow('Invalid player response');
    await expect(client.refreshEventIndex(fictionalId(50), player.id, fictionalId(800), 'v1', fictionalId(801), signal()))
      .rejects.toThrow('Round update was not confirmed');
    await expect(client.refreshEventIndex('bad', player.id, fictionalId(800), 'v1', fictionalId(801), signal()))
      .rejects.toThrow('Invalid catalog request');
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('uses staged manifest/profile/publication requests with stable identity and exact expected revision', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(response(fictionalImport))
      .mockResolvedValueOnce(response({ ...fictionalImport, profilesReceived: [fictionalProfile.id] }))
      .mockResolvedValueOnce(response(fictionalVersion));
    const client = createCatalogClient(url, token, send);
    await client.beginImport(fictionalManifest, fictionalImport.id, signal());
    await client.uploadProfile(fictionalImport.id, fictionalProfile, signal());
    await client.publish(fictionalImport.id, 'course-v1', signal());
    expect(send.mock.calls.map(([path]) => path)).toEqual([
      `${url}/catalog/courses/imports`,
      `${url}/catalog/courses/imports/${fictionalImport.id}/profiles/${String(fictionalProfile.id)}`,
      `${url}/catalog/courses/imports/${fictionalImport.id}/publish`,
    ]);
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST', credentials: 'omit', cache: 'no-store', body: JSON.stringify(fictionalManifest),
      headers: { Authorization: 'Bearer fictional-token', 'Idempotency-Key': fictionalImport.id },
    });
    expect(send.mock.calls[1]?.[1]?.body).toBe(JSON.stringify(fictionalProfile));
    expect(send.mock.calls[2]?.[1]?.body).toBe(JSON.stringify({ expectedEtag: 'course-v1' }));
  });

  it('validates paginated catalog reads, exact version identity, staged IDs and manual history', async () => {
    const player = fictionalPlayers[0];
    if (!player) throw new Error('Missing fictional player.');
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response({ courses: [fictionalEntry], continuationToken: 'next' }))
      .mockResolvedValueOnce(response(fictionalVersion))
      .mockResolvedValueOnce(response(fictionalImport))
      .mockResolvedValueOnce(response({ players: [player] }))
      .mockResolvedValueOnce(response({ observations: [] }));
    const client = createCatalogClient(url, token, send);
    await expect(client.courses(signal(), 'a+b')).resolves.toMatchObject({ continuationToken: 'next' });
    expect(send.mock.calls[0]?.[0]).toBe(`${url}/catalog/courses?cursor=a%2Bb`);
    await expect(client.version(fictionalVersion.courseId, fictionalVersion.id, signal())).resolves.toEqual(fictionalVersion);
    await expect(client.importStatus(fictionalImport.id, signal())).resolves.toEqual(fictionalImport);
    await expect(client.players(signal())).resolves.toEqual({ players: [player] });
    await expect(client.history(player.id, signal(), 'page')).resolves.toEqual({ observations: [] });
    expect(send.mock.calls[4]?.[0]).toContain('/indices?cursor=page');
  });

  it('sends explicit plus indices, conditional player revisions, dates and sources without inventing unknown values', async () => {
    const player = fictionalPlayers[0];
    if (!player) throw new Error('Missing fictional player.');
    const send = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(response(player)));
    const client = createCatalogClient(url, token, send);
    await expect(client.createPlayer(player.displayName, player.id, signal())).resolves.toMatchObject({ currentIndex: null });
    await client.renamePlayer(player, 'Fictional New Name', signal());
    const input = { value: '+1.2', effectiveDate: '2026-01-02', source: 'Fictional manual report' };
    await client.recordIndex(player, input, fictionalId(21), signal());
    expect(send.mock.calls[1]?.[1]).toMatchObject({ method: 'PATCH', headers: { 'If-Match': player.etag } });
    expect(send.mock.calls[2]?.[1]).toMatchObject({
      body: JSON.stringify(input), headers: { 'If-Match': player.etag, 'Idempotency-Key': fictionalId(21) },
    });

    await expect(client.recordIndex(player, { ...input, effectiveDate: '2026-02-31' }, fictionalId(22), signal())).rejects.toThrow('Invalid catalog request');
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('creates a player and optional initial plus observation atomically in one bounded request', async () => {
      const player = fictionalPlayers[0];
      if (!player) throw new Error('Missing fictional player.');
      const input = { value: '+1.2', effectiveDate: '2026-01-02', source: 'Manual organizer entry' };
      const currentIndex = { ...input, id: player.id, recordedAt: '2026-01-02T00:00:00Z',
        recordedBy: { tenantId: fictionalId(201), objectId: fictionalId(202) }, previousObservationId: null };
      const send = vi.fn<typeof fetch>().mockResolvedValue(response({ ...player, currentIndex }));
      const client = createCatalogClient(url, token, send);
      await expect(client.createPlayer(player.displayName, player.id, signal(), input)).resolves.toMatchObject({ id: player.id, currentIndex: input });
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0]?.[0]).toBe(`${url}/catalog/players?observationActors=2`);
      expect(send.mock.calls[0]?.[1]).toMatchObject({
        method: 'POST', body: JSON.stringify({ displayName: player.displayName, initialIndex: input }),
        headers: { 'Idempotency-Key': player.id },
      });
      await expect(client.createPlayer(player.displayName, player.id, signal(), { ...input, effectiveDate: '2026-02-31' })).rejects.toThrow('Invalid catalog request');
      expect(send).toHaveBeenCalledTimes(1);
    });

  it('rejects wrong player IDs and older-server responses that fail to confirm the exact atomic initial observation', async () => {
      const player = fictionalPlayers[0];
      if (!player) throw new Error('Missing fictional player.');
      const input = { value: '+1.2', effectiveDate: '2026-01-02', source: 'Manual organizer entry' };
      const currentIndex = { ...input, id: player.id, recordedAt: '2026-01-02T00:00:00Z',
        recordedBy: { tenantId: fictionalId(201), objectId: fictionalId(202) }, previousObservationId: null };
      const send = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(response({ ...player, id: fictionalId(99), currentIndex })));
      const client = createCatalogClient(url, token, send);
      await expect(client.createPlayer(player.displayName, player.id, signal(), input)).rejects.toThrow('Invalid saved player');
      await expect(client.createPlayer(player.displayName, player.id, signal())).rejects.toThrow('Invalid saved player');
      for (const badIndex of [null, { ...currentIndex, value: '1.2' }, { ...currentIndex, effectiveDate: '2026-01-01' }, { ...currentIndex, source: 'Different manual source' }]) {
        send.mockResolvedValueOnce(response({ ...player, currentIndex: badIndex })).mockResolvedValueOnce(response({ observations: [] }));
        await expect(client.createPlayer(player.displayName, player.id, signal(), input)).rejects.toThrow('not confirmed');
      }
      expect(send.mock.calls.filter(([, request]) => request?.method === 'POST')).toHaveLength(6);
    });

  it('confirms an idempotent creation from immutable paginated history when a later index is now current', async () => {
    const player = fictionalPlayers[0];
    if (!player) throw new Error('Missing fictional player.');
    const initial = { value: '+1.2', effectiveDate: '2026-01-02', source: 'Manual organizer entry' };
    const original = { ...initial, id: player.id, recordedAt: '2026-01-02T00:00:00Z',
      recordedBy: { tenantId: fictionalId(201), objectId: fictionalId(202) }, previousObservationId: null };
    const later = { ...original, id: fictionalId(205), value: '2.5', effectiveDate: '2026-02-02', previousObservationId: original.id };
    const updated = { ...player, currentIndex: later, etag: 'player-v2' };
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(response(updated))
      .mockResolvedValueOnce(response({ observations: [later], continuationToken: 'older' }))
      .mockResolvedValueOnce(response({ observations: [original] }));
    const client = createCatalogClient(url, token, send);
    await expect(client.createPlayer(player.displayName, player.id, signal(), initial)).resolves.toEqual(updated);
    expect(send.mock.calls[1]?.[0]).toBe(`${url}/catalog/players/${player.id}/indices?observationActors=2`);
    expect(send.mock.calls[2]?.[0]).toBe(`${url}/catalog/players/${player.id}/indices?cursor=older&observationActors=2`);
    expect(send.mock.calls.filter(([, request]) => request?.method === 'POST')).toHaveLength(1);
  });

  it.each([
    [401, SessionExpiredError], [409, EventChangedError], [403, Error], [429, Error], [503, Error],
  ] as const)('reports HTTP %s without confirming a save', async (status, error) => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status }));
    const client = createCatalogClient(url, token, send);
    await expect(client.publish(fictionalImport.id, null, signal())).rejects.toBeInstanceOf(error);
  });

  it('rejects malformed or mismatched responses and aborts even when a transport ignores cancellation', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ ...fictionalVersion, id: 'b'.repeat(64) }))
      .mockResolvedValueOnce(response({ courses: [{}] }))
      .mockResolvedValueOnce(response({ ...fictionalImport, profilesReceived: [999] }));
    const client = createCatalogClient(url, token, send);
    await expect(client.version(fictionalVersion.courseId, fictionalVersion.id, signal())).rejects.toThrow('Invalid course version');
    await expect(client.courses(signal())).rejects.toThrow('Invalid course catalog');
    await expect(client.importStatus(fictionalImport.id, signal())).rejects.toThrow('Invalid staged import');
    const controller = new AbortController();
    const cancelled = createCatalogClient(url, () => { controller.abort(); return token(); }, send);
    await expect(cancelled.courses(controller.signal)).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(3);
    const afterResponse = new AbortController();
    send.mockImplementationOnce(() => { afterResponse.abort(); return Promise.resolve(response({ courses: [] })); });
    await expect(client.courses(afterResponse.signal)).rejects.toThrow();
  });

  it('archives, restores and deletes players through organizer routes with revision and request identity', async () => {
    const player = fictionalPlayers[0];
    if (!player) throw new Error('Missing fictional player.');
    const archived = { ...player, etag: 'player-v2', archivedAt: '2026-01-02T00:00:00Z' };
    const deletion = { playerId: player.id, requestId: fictionalId(31), state: 'deleted', checked: 4 };
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(response(archived)).mockResolvedValueOnce(response(player))
      .mockResolvedValueOnce(response(deletion));
    const client = createCatalogClient(url, token, send);
    await expect(client.archivePlayer(player, fictionalId(30), signal())).resolves.toEqual(archived);
    await client.restorePlayer(archived, fictionalId(32), signal());
    await expect(client.deletePlayer(archived, player.displayName, fictionalId(31), signal())).resolves.toEqual(deletion);
    expect(send.mock.calls.map(([path]) => path)).toEqual([
      `${url}/organizer/players/${player.id}/archive?observationActors=2`,
      `${url}/organizer/players/${player.id}/restore?observationActors=2`,
      `${url}/organizer/players/${player.id}/delete`,
    ]);
    expect(send.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: '{}',
      headers: { 'If-Match': player.etag, 'Idempotency-Key': fictionalId(30) } });
    expect(send.mock.calls[2]?.[1]).toMatchObject({ body: JSON.stringify({ confirmation: player.displayName }),
      headers: { 'If-Match': archived.etag, 'Idempotency-Key': fictionalId(31) } });
    await expect(client.deletePlayer(archived, 'Wrong name', fictionalId(33), signal())).rejects.toThrow('Invalid catalog request');
  });

  it('makes a course inactive and active again through organizer routes with revision and request identity', async () => {
    const inactive = { ...fictionalEntry, etag: 'course-v2', inactiveAt: '2026-01-02T00:00:00Z' };
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(response(inactive))
      .mockResolvedValueOnce(response(fictionalEntry));
    const client = createCatalogClient(url, token, send);
    await expect(client.deactivateCourse(fictionalEntry, fictionalId(40), signal())).resolves.toEqual(inactive);
    await expect(client.reactivateCourse(inactive, fictionalId(41), signal())).resolves.toEqual(fictionalEntry);
    const courseId = encodeURIComponent(fictionalEntry.id);
    expect(send.mock.calls.map(([path]) => path)).toEqual([
      `${url}/organizer/courses/${courseId}/deactivate`,
      `${url}/organizer/courses/${courseId}/reactivate`,
    ]);
    expect(send.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: '{}',
      headers: { 'If-Match': fictionalEntry.etag, 'Idempotency-Key': fictionalId(40) } });
  });

  it('rejects a course response for a different course', async () => {
    const other = { ...fictionalEntry, id: 'ghin:1:2' };
    const client = createCatalogClient(url, token, vi.fn<typeof fetch>().mockResolvedValue(response(other)));
    await expect(client.deactivateCourse(fictionalEntry, fictionalId(42), signal())).rejects.toThrow('Invalid course response');
  });
});
