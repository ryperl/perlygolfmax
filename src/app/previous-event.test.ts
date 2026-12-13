import { describe, expect, it, vi } from 'vitest';
import { emptyWorkspace, fakeSetup } from '../client/catalog.test-support';
import type { EventsClient } from '../client/events';
import { PrivateRequestError } from '../client/private-request';
import type { EventSummary } from '../domain/events';
import { previousEventRosterLoader, previousOwnedEvent, type DirectoryCheckpoint } from './previous-event';

function event(id: string, overrides: Partial<EventSummary> = {}): EventSummary {
  return { id, name: `Fictional ${id}`, role: 'owner', status: 'active', etag: 'e', createdAt: '2026-01-01T00:00:00Z',
    ...overrides };
}

const current = event('current', { startDate: '2026-07-01' });

describe('previous owned event', () => {
  it('picks the latest owned event before this one', () => {
    const events = [
      event('spring', { startDate: '2026-04-01' }),
      event('summer', { startDate: '2026-06-01' }),
      current,
      event('autumn', { startDate: '2026-09-01' }),
    ];
    expect(previousOwnedEvent(events, current)?.id).toBe('summer');
  });

  it('skips Quick rounds, events the organizer does not own, and this event', () => {
    const events = [
      event('owned', { startDate: '2026-01-01' }),
      event('quick', { startDate: '2026-02-01', quickRound: true }),
      event('shared', { startDate: '2026-03-01', role: 'member' }),
      current,
    ];
    expect(previousOwnedEvent(events, current)?.id).toBe('owned');
  });

  it('uses the saved event date even when the directory still lists the old one', () => {
    // Created undated in January, then given a July start date in setup; the directory has not reloaded.
    const listed = event('current', { createdAt: '2026-01-05T00:00:00Z' });
    const events = [listed, event('june', { startDate: '2026-06-01' })];
    expect(previousOwnedEvent(events, listed)).toBeUndefined();
    expect(previousOwnedEvent(events, { ...listed, startDate: '2026-07-01' })?.id).toBe('june');
  });

  it('orders undated events by the day they were created, and finds nothing when alone', () => {
    const events = [event('older', { createdAt: '2026-01-02T00:00:00Z' }), event('newer', { createdAt: '2026-03-02T00:00:00Z' })];
    expect(previousOwnedEvent(events, event('later', { createdAt: '2026-04-01T00:00:00Z' }))?.id).toBe('newer');
    expect(previousOwnedEvent([current], current)).toBeUndefined();
  });

  it('breaks a same-day tie by creation time, whatever order the list is in', () => {
    // Three events on one day: set up at 08:00, 09:00 (this one) and 10:00.
    const today = (id: string, hour: string) =>
      event(id, { startDate: '2026-07-01', createdAt: `2026-06-01T${hour}:00:00Z` });
    const thisOne = today('this-one', '09');
    const earlier = today('earlier', '08');
    const later = today('later', '10');
    expect(previousOwnedEvent([later, earlier, thisOne], thisOne)?.id).toBe('earlier');
    expect(previousOwnedEvent([earlier, later, thisOne], thisOne)?.id).toBe('earlier');
    expect(previousOwnedEvent([later, thisOne], thisOne)).toBeUndefined();
  });

  it('places an undated event on its creation day among dated ones', () => {
    const undated = event('undated', { createdAt: '2026-06-15T12:00:00Z' });
    const events = [event('june-1', { startDate: '2026-06-01' }), undated, event('june-20', { startDate: '2026-06-20' })];
    expect(previousOwnedEvent(events, current)?.id).toBe('june-20');
    expect(previousOwnedEvent(events, event('mid', { startDate: '2026-06-16' }))?.id).toBe('undated');
  });
});

/** An events client whose archived directory holds these events; nothing else is called here. */
function eventsWithArchived(archived: readonly EventSummary[]): EventsClient {
  return {
    capabilities: vi.fn(),
    list: vi.fn().mockResolvedValue({ events: archived }),
    create: vi.fn(),
    setStatus: vi.fn(),
  };
}

describe('previous event roster loader', () => {
  it('reads archived events at tap time so an archived predecessor counts', async () => {
    const events = eventsWithArchived([event('archived-summer', { startDate: '2026-06-01', status: 'archived' })]);
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue({ ...emptyWorkspace,
      roster: [{ playerId: 'p1', displayName: 'Fictional P1' }] });
    const active = [event('spring', { startDate: '2026-04-01' }), current];
    const loader = previousEventRosterLoader(events, setup, active, 'active', {});
    expect(events.list).not.toHaveBeenCalled();
    const signal = new AbortController().signal;
    await expect(loader(current, signal)).resolves.toEqual({ name: 'Fictional archived-summer', playerIds: ['p1'] });
    expect(events.list).toHaveBeenCalledWith(signal, undefined, 'archived');
    expect(setup.load).toHaveBeenCalledWith('archived-summer', signal);
  });

  it('resumes the archived directory after a failed page instead of reading earlier pages again', async () => {
    const events = eventsWithArchived([]);
    vi.mocked(events.list)
      .mockResolvedValueOnce({ events: [event('page-one', { status: 'archived' })], continuationToken: 'next' })
      .mockRejectedValueOnce(new PrivateRequestError(429, 'busy'))
      .mockResolvedValueOnce({ events: [] });
    const checkpoint: DirectoryCheckpoint = {};
    const loader = previousEventRosterLoader(events, fakeSetup(), [current], 'active', checkpoint);
    const signal = new AbortController().signal;
    await expect(loader(current, signal)).rejects.toThrow('busy');
    expect(checkpoint.progress?.cursor).toBe('next');
    await loader(current, signal);
    expect(vi.mocked(events.list).mock.calls.map((call) => call[1])).toEqual([undefined, 'next', 'next']);
    expect(checkpoint.progress).toBeUndefined();
  });

  it('returns nothing without reading a roster when there is no earlier event', async () => {
    const setup = fakeSetup();
    const loader = previousEventRosterLoader(eventsWithArchived([]), setup, [current], 'active', {});
    await expect(loader(current, new AbortController().signal)).resolves.toBeUndefined();
    expect(setup.load).not.toHaveBeenCalled();
  });
});
