import { describe, expect, it, vi } from 'vitest';
import { memoryTable, identifier } from '../../test/catalog-fixtures.js';
import { creator, event, member } from '../../test/fixtures.js';
import { TableEventStore } from '../events/store.js';
import { TablePublicEventStore } from './store.js';
import { readEventAccess } from '../event-access.js';
import { createPublicApi } from './runtime.js';
import { TableEventAdministration } from '../event-administration/store.js';
import { ApiError } from '../errors.js';

describe('unsigned bounded active-event discovery', () => {
  it('keeps unrelated active events discoverable during and after a confirmed event deletion', async () => {
    const f = memoryTable();
    const active = f.seed({ partitionKey: event.id, rowKey: 'event', ...event, status: 'active' });
    const deletedId = identifier(5900);
    const archived = f.seed({ partitionKey: deletedId, rowKey: 'event', name: 'Fictional deletion target',
      createdAt: event.createdAt, status: 'archived', quickRound: true, quickRoundReady: true });
    // One step per request, so discovery can be checked while the deletion is half done.
    const administration = new TableEventAdministration(f.table, () => true,
      { maxSteps: 1, maxMilliseconds: Number.POSITIVE_INFINITY });
    const store = new TablePublicEventStore(f.table);
    const requestId = identifier(5901);
    let result = await administration.deleteArchived(creator, deletedId, archived.etag,
      'Fictional deletion target', requestId);
    expect(result.state).toBe('deleting');
    expect((await store.list({ kind: 'public-browse' })).events.map((item) => item.id)).toEqual([event.id]);
    for (let attempt = 0; result.state !== 'deleted' && attempt < 10; attempt++) {
      result = await administration.continueDeletion(creator, deletedId, requestId);
    }
    expect(result.state).toBe('deleted');
    expect((await store.list({ kind: 'public-browse' })).events.map((item) => item.id)).toEqual([event.id]);
    await expect(readEventAccess(f.table, { kind: 'public-score', eventId: deletedId }, deletedId))
      .rejects.toMatchObject({ status: 404, code: 'PUBLIC_EVENT_NOT_AVAILABLE' });
    expect(f.rows.get(`${event.id}|event`)).toEqual(active);
  });

  it('reads past a full provider page of deletion markers in the same response', async () => {
    const f = memoryTable();
    for (let index = 0; index < 51; index++) f.seed(index < 50
      ? { partitionKey: identifier(6000 + index), rowKey: 'event', kind: 'event-deletion',
        status: index % 2 ? 'deleted' : 'deleting' }
      : { partitionKey: identifier(6000 + index), rowKey: 'event', name: 'Fictional surviving event',
        createdAt: event.createdAt, status: 'active' });
    const store = new TablePublicEventStore(f.table);
    const result = await store.list({ kind: 'public-browse' });
    expect(result.events.map((item) => item.id)).toEqual([identifier(6050)]);
    expect(result.continuationToken).toBeUndefined();
    expect(f.submit).not.toHaveBeenCalled();
  });
  it('projects dates, normalizes explicit stored clears and fails closed on malformed calendar dates', async () => {
    const f = memoryTable();
    const row = { partitionKey: event.id, rowKey: 'event', ...event, status: 'active', startDate: '2024-02-29',
      creatorObjectId: member.objectId };
    f.seed(row);
    const store = new TablePublicEventStore(f.table);
    expect((await store.list({ kind: 'public-browse' })).events[0]).toMatchObject({ startDate: '2024-02-29', role: 'viewer' });
    expect((await store.list({ kind: 'public-browse' })).events[0]).not.toHaveProperty('creatorObjectId');
    f.seed({ ...row, startDate: '' });
    expect((await store.list({ kind: 'public-browse' })).events[0]).not.toHaveProperty('startDate');
    f.seed({ ...row, startDate: '2026-02-29' });
    await expect(store.list({ kind: 'public-browse' })).rejects.toMatchObject({ status: 503 });
  });
  it('returns a small directory in one response with only active viewer summaries, no synthetic account admission', async () => {
    const f = memoryTable();
    for (let index = 0; index < 57; index++) f.seed({
      partitionKey: identifier(5000 + index), rowKey: 'event', name: `Fictional Public Event ${String(index)}`,
      createdAt: event.createdAt, status: index % 2 === 0 ? 'active' : 'archived',
      creatorTenantId: member.tenantId, creatorObjectId: member.objectId, privateAudit: 'Fictional protected history',
    });
    const store = new TablePublicEventStore(f.table);
    const charge = vi.fn(() => Promise.resolve());
    const first = await store.list({ kind: 'public-browse' }, undefined, charge);
    // 57 rows are two provider pages of 50, read and charged inside one request.
    expect(first.events).toHaveLength(29);
    expect(first.continuationToken).toBeUndefined();
    expect(charge).toHaveBeenCalledTimes(1);
    expect(new Set(first.events.map((item) => item.id)).size).toBe(29);
    for (const summary of first.events) {
      expect(summary.status).toBe('active');
      expect(summary.role).toBe('viewer');
      expect(Object.keys(summary).sort()).toEqual(['createdAt', 'etag', 'id', 'name', 'role', 'status']);
    }
    expect(JSON.stringify(first)).not.toContain('privateAudit');
    expect(JSON.stringify(first)).not.toContain(member.objectId);
    expect(f.submit).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect((await new TableEventStore(f.table).list(member)).events).toEqual([]);
    await expect(readEventAccess(f.table, member, identifier(5000))).rejects.toMatchObject({ status: 404 });
  });

  it('stops after the provider page bound and hands back a cursor that resumes without repeats', async () => {
    const f = memoryTable();
    // 260 rows are six provider pages of 50: one more than a single response may read.
    for (let index = 0; index < 260; index++) f.seed({
      partitionKey: identifier(7000 + index), rowKey: 'event', name: 'Fictional bounded event',
      createdAt: event.createdAt, ...(index < 250 ? { status: 'archived' } : {}),
    });
    const store = new TablePublicEventStore(f.table);
    const charge = vi.fn(() => Promise.resolve());
    const first = await store.list({ kind: 'public-browse' }, undefined, charge);
    expect(first.events).toEqual([]);
    expect(first.continuationToken).toBeDefined();
    expect(charge).toHaveBeenCalledTimes(4);
    const second = await store.list({ kind: 'public-browse' }, first.continuationToken, charge);
    expect(second.events).toHaveLength(10);
    expect(second.events[0]).toMatchObject({ status: 'active', role: 'viewer' });
    expect(second.continuationToken).toBeUndefined();
  });

  it('ends early with the events and cursor already read when the budget runs out between pages', async () => {
    const f = memoryTable();
    for (let index = 0; index < 51; index++) f.seed({ partitionKey: identifier(7400 + index), rowKey: 'event',
      name: 'Fictional limited event', createdAt: event.createdAt, status: 'active' });
    const store = new TablePublicEventStore(f.table);
    const spent = () => Promise.reject(new ApiError(429, 'REQUEST_LIMIT_EXCEEDED'));
    const first = await store.list({ kind: 'public-browse' }, undefined, spent);
    expect(first.events).toHaveLength(50);
    expect(first.continuationToken).toBeDefined();
    const rest = await store.list({ kind: 'public-browse' }, first.continuationToken, spent);
    expect(rest.events.map((item) => item.id)).toEqual([identifier(7450)]);
    expect(rest.continuationToken).toBeUndefined();
  });

  it('fails the whole response when charging an extra page fails for another reason', async () => {
    const f = memoryTable();
    for (let index = 0; index < 51; index++) f.seed({ partitionKey: identifier(7400 + index), rowKey: 'event',
      name: 'Fictional limited event', createdAt: event.createdAt, status: 'active' });
    const outage = () => Promise.reject(new Error('Fictional limit store outage'));
    await expect(new TablePublicEventStore(f.table).list({ kind: 'public-browse' }, undefined, outage))
      .rejects.toThrow('Fictional limit store outage');
  });

  it('rechecks all event revisions after reading the page and rejects a late archive without publishing stale data', async () => {
    const f = memoryTable();
    const first = f.seed({ partitionKey: identifier(5000), rowKey: 'event', name: 'Fictional First',
      createdAt: event.createdAt, status: 'active' });
    f.seed({ ...first, partitionKey: identifier(5001), name: 'Fictional Second' });
    const read = f.get.getMockImplementation();
    if (!read) throw new Error('Missing fictional public reader');
    f.get.mockImplementation(async (partition, key, options) => {
      if (partition === identifier(5001)) f.seed({ ...first, status: 'archived' });
      return read(partition, key, options);
    });
    await expect(new TablePublicEventStore(f.table).list({ kind: 'public-browse' }))
      .rejects.toMatchObject({ status: 404, code: 'PUBLIC_EVENT_NOT_AVAILABLE' });
  });

  it('fails closed on malformed records and storage outages and requires no JWT/organizer settings to construct the public runtime', async () => {
    const f = memoryTable();
    f.seed({ partitionKey: identifier(5000), rowKey: 'event', name: '', createdAt: event.createdAt, status: 'active' });
    const store = new TablePublicEventStore(f.table);
    await expect(store.list({ kind: 'public-browse' })).rejects.toMatchObject({ status: 503 });
    f.get.mockRejectedValue(new Error('Fictional public storage outage'));
    await expect(store.list({ kind: 'public-browse' })).rejects.toThrow('Fictional public storage outage');
    expect(() => createPublicApi({
      EVENTS_TABLE_ENDPOINT: 'https://fictional.table.core.windows.net', EVENTS_TABLE_NAME: 'Events',
    })).not.toThrow();
    for (const env of [{}, { EVENTS_TABLE_ENDPOINT: 'http://fictional.invalid', EVENTS_TABLE_NAME: 'Events' },
      { EVENTS_TABLE_ENDPOINT: 'https://fictional.invalid?secret=fictional', EVENTS_TABLE_NAME: 'Events' },
      { EVENTS_TABLE_ENDPOINT: 'https://fictional.invalid', EVENTS_TABLE_NAME: 'x' }]) {
      expect(() => createPublicApi(env)).toThrow();
    }
  });
});
