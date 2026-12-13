import { describe, expect, it, vi } from 'vitest';
import { emptyWorkspace, fakeSetup, fictionalWorkspace } from '../client/catalog.test-support';
import type { EventsClient } from '../client/events';
import { PrivateRequestError } from '../client/private-request';
import type { EventSummary } from '../domain/events';
import { earlierEventSource, type DirectoryCheckpoint } from './earlier-event-source';

function event(id: string, overrides: Partial<EventSummary> = {}): EventSummary {
  return { id, name: `Fictional ${id}`, role: 'owner', status: 'active', etag: 'e', createdAt: '2026-01-01T00:00:00Z',
    ...overrides };
}

const current = event('current', { startDate: '2026-07-01' });

function firstFictionalRound() {
  const round = fictionalWorkspace.rounds[0];
  if (!round) throw new Error('Missing fictional round.');
  return round;
}
const fictionalRound = firstFictionalRound();

/** An events client whose archived directory holds these events; nothing else is called here. */
function eventsWithArchived(archived: readonly EventSummary[]): EventsClient {
  return {
    capabilities: vi.fn(),
    list: vi.fn().mockResolvedValue({ events: archived }),
    create: vi.fn(),
    setStatus: vi.fn(),
  };
}

describe('earlier event source', () => {
  it('lists both directories when opened, reading only the archived one, and nothing before', async () => {
    const archivedSummer = event('archived-summer', { startDate: '2026-06-01', status: 'archived' });
    const events = eventsWithArchived([archivedSummer]);
    const setup = fakeSetup();
    const active = [event('spring', { startDate: '2026-04-01' }), current];
    const source = earlierEventSource(events, setup, active, 'active', {});
    expect(events.list).not.toHaveBeenCalled();
    const signal = new AbortController().signal;
    await expect(source.list(signal)).resolves.toEqual([...active, archivedSummer]);
    expect(events.list).toHaveBeenCalledWith(signal, undefined, 'archived');
    expect(setup.load).not.toHaveBeenCalled();
  });

  it('reads the picked event\'s golfers and each round\'s groups in round order', async () => {
    const setup = fakeSetup();
    const groups = [{ number: 1, playerIds: ['p1'] }];
    vi.mocked(setup.load).mockResolvedValue({ ...emptyWorkspace,
      event: { ...emptyWorkspace.event, name: 'Fictional Fall' },
      roster: [{ playerId: 'p1', displayName: 'Fictional P1' }],
      rounds: [{ ...fictionalRound, groups }, { ...fictionalRound, id: 'second', groups: [] }] });
    const source = earlierEventSource(eventsWithArchived([]), setup, [current], 'active', {});
    const signal = new AbortController().signal;
    await expect(source.load('fall', signal)).resolves.toEqual(
      { name: 'Fictional Fall', playerIds: ['p1'], roundGroups: [groups, []] });
    expect(setup.load).toHaveBeenCalledWith('fall', signal);
  });

  it('resumes the archived directory after a failed page instead of reading earlier pages again', async () => {
    const events = eventsWithArchived([]);
    vi.mocked(events.list)
      .mockResolvedValueOnce({ events: [event('page-one', { status: 'archived' })], continuationToken: 'next' })
      .mockRejectedValueOnce(new PrivateRequestError(429, 'busy'))
      .mockResolvedValueOnce({ events: [] });
    const checkpoint: DirectoryCheckpoint = {};
    const source = earlierEventSource(events, fakeSetup(), [current], 'active', checkpoint);
    const signal = new AbortController().signal;
    await expect(source.list(signal)).rejects.toThrow('busy');
    expect(checkpoint.progress?.cursor).toBe('next');
    await source.list(signal);
    expect(vi.mocked(events.list).mock.calls.map((call) => call[1])).toEqual([undefined, 'next', 'next']);
    expect(checkpoint.progress).toBeUndefined();
  });
});
