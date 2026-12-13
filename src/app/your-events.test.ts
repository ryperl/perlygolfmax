import { describe, expect, it } from 'vitest';
import type { EventSummary } from '../domain/events';
import { splitYourEvents } from './your-events';

function event(id: string): EventSummary {
  return { id, name: `Fictional ${id}`, role: 'viewer', status: 'active', etag: id, createdAt: '2026-01-01T00:00:00Z' };
}

describe('splitYourEvents', () => {
  it('moves the remembered event first and keeps the saved order of the rest', () => {
    const events = [event('a'), event('b'), event('c')];
    const split = splitYourEvents(events, 'b');
    expect(split.yours.map((item) => item.id)).toEqual(['b']);
    expect(split.others.map((item) => item.id)).toEqual(['a', 'c']);
  });

  it('leaves every event in the rest when nothing is remembered or the event is gone', () => {
    const events = [event('a'), event('b')];
    expect(splitYourEvents(events, undefined)).toEqual({ yours: [], others: events });
    expect(splitYourEvents(events, 'z').yours).toEqual([]);
    expect(splitYourEvents(events, 'z').others).toHaveLength(2);
  });
});
