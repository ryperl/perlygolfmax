import { describe, expect, it } from 'vitest';
import type { EventSummary } from '../domain/events';
import { previousOwnedEvent } from './previous-event';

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
