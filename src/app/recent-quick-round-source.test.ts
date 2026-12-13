import { describe, expect, it, vi } from 'vitest';
import type { EventsClient } from '../client/events';
import type { QuickRoundClient } from '../client/quick-round';
import type { EventSummary } from '../domain/events';
import { fictionalId } from '../client/catalog.test-support';
import { quickWorkspace } from '../features/quick-round/quick-round.test-support';
import { recentQuickRoundSource } from './recent-quick-round-source';

function quickRound(number: number): EventSummary {
  return { id: fictionalId(number), name: `Fictional round ${String(number)}`, role: 'viewer', status: 'active',
    quickRound: true, etag: 'quick-v1', createdAt: '2026-12-01T12:00:00Z' };
}

function reads() {
  const events = { list: vi.fn<EventsClient['list']>() };
  const quickRounds = { load: vi.fn<QuickRoundClient['load']>() };
  return { events, quickRounds, source: recentQuickRoundSource(events, quickRounds) };
}

describe('recent Quick round reads', () => {
  it('lists every page of the active public directory', async () => {
    const { events, source } = reads();
    events.list.mockResolvedValueOnce({ events: [quickRound(60)], continuationToken: 'page-2' })
      .mockResolvedValueOnce({ events: [quickRound(61)] });
    const listed = await source.list(new AbortController().signal);
    expect(listed.map((event) => event.id)).toEqual([fictionalId(60), fictionalId(61)]);
    expect(events.list.mock.calls.map((call) => [call[1], call[2]])).toEqual([[undefined, 'active'], ['page-2', 'active']]);
  });

  it('resumes after a failed page instead of reading the earlier pages again', async () => {
    const { events, source } = reads();
    events.list.mockResolvedValueOnce({ events: [quickRound(60)], continuationToken: 'page-2' })
      .mockRejectedValueOnce(new Error('Fictional busy'))
      .mockResolvedValueOnce({ events: [quickRound(61)] });
    await expect(source.list(new AbortController().signal)).rejects.toThrow('Fictional busy');
    const listed = await source.list(new AbortController().signal);
    expect(listed).toHaveLength(2);
    expect(events.list).toHaveBeenCalledTimes(3);
    expect(events.list.mock.calls[2]?.[1]).toBe('page-2');
  });

  it('reads one Quick round and keeps only its name and golfers in roster order', async () => {
    const { quickRounds, source } = reads();
    const input = { name: 'Fictional Friday', location: '', playerIds: [fictionalId(2), fictionalId(1)],
      rounds: [{ id: fictionalId(70), name: 'Fictional Friday', courseId: 'ghin:1:2', courseVersionId: fictionalId(80),
        teeProfileId: 901, groups: [{ number: 1, playerIds: [fictionalId(2), fictionalId(1)] }] }] };
    quickRounds.load.mockResolvedValue(quickWorkspace(fictionalId(60), input));
    const roster = await source.load(fictionalId(60), new AbortController().signal);
    expect(roster).toEqual({ name: 'Fictional Friday', playerIds: [fictionalId(2), fictionalId(1)] });
    expect(quickRounds.load).toHaveBeenCalledTimes(1);
  });
});
