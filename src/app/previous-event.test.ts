import { describe, expect, it, vi } from 'vitest';
import { emptyWorkspace, fakeSetup } from '../client/catalog.test-support';
import type { EventsClient } from '../client/events';
import type { EventSummary } from '../domain/events';
import { previousEventRosterLoader, previousOwnedEvent } from './previous-event';

function event(id: string, overrides: Partial<EventSummary> = {}): EventSummary {
  return { id, name: `Fictional ${id}`, role: 'owner', status: 'active', etag: 'e', createdAt: '2026-01-01T00:00:00Z',
    ...overrides };
}

describe('previous owned event', () => {
  it('picks the latest owned event on or before this one', () => {
    const events = [
      event('spring', { startDate: '2026-04-01' }),
      event('summer', { startDate: '2026-06-01' }),
      event('current', { startDate: '2026-07-01' }),
      event('autumn', { startDate: '2026-09-01' }),
    ];
    expect(previousOwnedEvent(events, 'current')?.id).toBe('summer');
  });

  it('skips Quick rounds, events the organizer does not own, and this event', () => {
    const events = [
      event('owned', { startDate: '2026-01-01' }),
      event('quick', { startDate: '2026-02-01', quickRound: true }),
      event('shared', { startDate: '2026-03-01', role: 'member' }),
      event('current', { startDate: '2026-04-01' }),
    ];
    expect(previousOwnedEvent(events, 'current')?.id).toBe('owned');
  });

  it('orders undated events by the day they were created, and finds nothing when alone', () => {
    const events = [event('older', { createdAt: '2026-01-02T00:00:00Z' }), event('newer', { createdAt: '2026-03-02T00:00:00Z' })];
    expect(previousOwnedEvent(events, 'missing')?.id).toBe('newer');
    expect(previousOwnedEvent([event('current')], 'current')).toBeUndefined();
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
    const active = [event('spring', { startDate: '2026-04-01' }), event('current', { startDate: '2026-07-01' })];
    const loader = previousEventRosterLoader(events, setup, active, 'active', 'current');
    expect(events.list).not.toHaveBeenCalled();
    const signal = new AbortController().signal;
    await expect(loader(signal)).resolves.toEqual({ name: 'Fictional archived-summer', playerIds: ['p1'] });
    expect(events.list).toHaveBeenCalledWith(signal, undefined, 'archived');
    expect(setup.load).toHaveBeenCalledWith('archived-summer', signal);
  });

  it('returns nothing without reading a roster when there is no earlier event', async () => {
    const setup = fakeSetup();
    const loader = previousEventRosterLoader(eventsWithArchived([]), setup, [event('current')], 'active', 'current');
    await expect(loader(new AbortController().signal)).resolves.toBeUndefined();
    expect(setup.load).not.toHaveBeenCalled();
  });
});
