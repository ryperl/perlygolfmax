import { describe, expect, it } from 'vitest';
import type { EventSummary } from '../../domain/events';
import type { EventSetupInput, RoundGroup } from '../../domain/setup';
import { copyEarlierEvent, earlierEventMessage, earlierEvents, type EarlierEventRoster } from './earlier-events';

function event(id: string, overrides: Partial<EventSummary> = {}): EventSummary {
  return { id, name: `Fictional ${id}`, role: 'owner', status: 'active', etag: 'e', createdAt: '2026-01-01T00:00:00Z',
    ...overrides };
}

const current = event('current', { startDate: '2026-07-01' });

function ids(events: readonly EventSummary[]) {
  return events.map((item) => item.id);
}

describe('earlier events', () => {
  it('lists owned events latest first, leaving out events that start after this one', () => {
    const events = [
      event('spring', { startDate: '2026-04-01' }),
      event('summer', { startDate: '2026-06-01', status: 'archived' }),
      current,
      event('autumn', { startDate: '2026-09-01' }),
    ];
    expect(ids(earlierEvents(events, current))).toEqual(['summer', 'spring']);
  });

  it('leaves out Quick rounds, events the organizer does not own, and this event', () => {
    const events = [
      event('owned', { startDate: '2026-01-01' }),
      event('quick', { startDate: '2026-02-01', quickRound: true }),
      event('shared', { startDate: '2026-03-01', role: 'member' }),
      event('viewed', { startDate: '2026-03-02', role: 'viewer' }),
      current,
    ];
    expect(ids(earlierEvents(events, current))).toEqual(['owned']);
  });

  it('puts undated events after dated ones, newest created first', () => {
    const events = [
      event('undated-old', { createdAt: '2026-01-02T00:00:00Z' }),
      event('june', { startDate: '2026-06-01' }),
      event('undated-new', { createdAt: '2026-06-30T00:00:00Z' }),
      event('may', { startDate: '2026-05-01' }),
    ];
    expect(ids(earlierEvents(events, current))).toEqual(['june', 'may', 'undated-new', 'undated-old']);
  });

  it('offers every dated event when this event has no date yet', () => {
    const undatedCurrent = event('current');
    const events = [event('next-year', { startDate: '2027-05-01' }), event('last-year', { startDate: '2025-05-01' })];
    expect(ids(earlierEvents(events, undatedCurrent))).toEqual(['next-year', 'last-year']);
  });

  it('breaks a same-day tie by creation time, whatever order the list is in, and lists each event once', () => {
    const today = (id: string, hour: string) =>
      event(id, { startDate: '2026-07-01', createdAt: `2026-06-01T${hour}:00:00Z` });
    const earlier = today('earlier', '08');
    const later = today('later', '10');
    expect(ids(earlierEvents([earlier, later, earlier, current], current))).toEqual(['later', 'earlier']);
    expect(ids(earlierEvents([later, earlier, current], current))).toEqual(['later', 'earlier']);
  });

  it('finds nothing when this is the only event', () => {
    expect(earlierEvents([current], current)).toEqual([]);
  });
});

const round = (id: string, groups: readonly RoundGroup[] = []) =>
  ({ id, name: id, courseId: 'c', courseVersionId: 'v', teeProfileId: 1, groups });

function draftWith(playerIds: readonly string[], rounds = [round('r1'), round('r2')]): EventSetupInput {
  return { name: 'Fictional New', location: '', playerIds, rounds };
}

function roster(playerIds: readonly string[],
  roundGroups: readonly (readonly RoundGroup[])[] = []): EarlierEventRoster {
  return { name: 'Fictional Fall', playerIds, roundGroups };
}

const everyone = new Set(['a', 'b', 'c', 'd', 'e', 'f']);

describe('copying an earlier event', () => {
  it('adds only golfers who are not already chosen and counts archived ones', () => {
    const draft = draftWith(['a']);
    const copy = copyEarlierEvent(draft, roster(['a', 'b', 'gone']), everyone, false);
    expect(copy.draft.playerIds).toEqual(['a', 'b']);
    expect(copy.added).toBe(1);
    expect(copy.missing).toBe(1);
    expect(copy.foursomes).toBeUndefined();
    expect(earlierEventMessage(roster(['a', 'b', 'gone']), copy)).toBe(
      'Added 1 golfer from Fictional Fall. 1 golfer from that event is archived or no longer in your golfers.');
  });

  it('returns the same draft when nothing changes', () => {
    const draft = draftWith(['a', 'b']);
    const copy = copyEarlierEvent(draft, roster(['a', 'b']), everyone, false);
    expect(copy.draft).toBe(draft);
    expect(earlierEventMessage(roster(['a', 'b']), copy))
      .toBe('Everyone from Fictional Fall is already in this event.');
  });

  it('copies each round\'s foursomes into the same round, without starting holes', () => {
    const source = roster(['a', 'b', 'c', 'd', 'e'], [
      [{ number: 2, playerIds: ['e'], startingHole: 10 }, { number: 1, playerIds: ['a', 'b', 'c', 'd'] }],
      [{ number: 1, playerIds: ['a', 'e'] }],
    ]);
    const copy = copyEarlierEvent(draftWith([]), source, everyone, true);
    expect(copy.draft.rounds.map((item) => item.groups)).toEqual([
      [{ number: 1, playerIds: ['a', 'b', 'c', 'd'] }, { number: 2, playerIds: ['e'] }],
      [{ number: 1, playerIds: ['a', 'e'] }],
    ]);
    expect(earlierEventMessage(source, copy))
      .toBe('Added 5 golfers from Fictional Fall. Copied foursomes into rounds 1 and 2.');
  });

  it('places who it can from a group with a missing golfer and says the group is short', () => {
    const source = roster(['a', 'b', 'gone'], [[{ number: 1, playerIds: ['a', 'gone', 'b'] }]]);
    const copy = copyEarlierEvent(draftWith([]), source, everyone, true);
    expect(copy.draft.rounds[0]?.groups).toEqual([{ number: 1, playerIds: ['a', 'b'] }]);
    expect(copy.foursomes?.shortGroups).toBe(1);
    expect(earlierEventMessage(source, copy)).toContain(
      'Copied foursomes into round 1. 1 group is short because not everyone is in this event.');
  });

  it('never fills a group past a foursome, leaving the rest unassigned', () => {
    // An older saved event may hold an overfull group; the copy keeps the first four.
    const source = roster(['a', 'b', 'c', 'd', 'e'], [[{ number: 1, playerIds: ['a', 'b', 'c', 'd', 'e'] }]]);
    const copy = copyEarlierEvent(draftWith([]), source, everyone, true);
    expect(copy.draft.rounds[0]?.groups).toEqual([{ number: 1, playerIds: ['a', 'b', 'c', 'd'] }]);
    expect(earlierEventMessage(source, copy)).toContain("1 golfer didn't fit a foursome and is not in a group.");
  });

  it('keeps rounds that already have groups, and leaves extra rounds here alone', () => {
    const kept = [{ number: 1, playerIds: ['f'], startingHole: 5 }];
    const draft = draftWith(['f'], [round('r1', kept), round('r2'), round('r3')]);
    const source = roster(['a', 'b'], [[{ number: 1, playerIds: ['a'] }], [{ number: 1, playerIds: ['b'] }]]);
    const copy = copyEarlierEvent(draft, source, everyone, true);
    expect(copy.draft.rounds.map((item) => item.groups)).toEqual([kept, [{ number: 1, playerIds: ['b'] }], []]);
    expect(earlierEventMessage(source, copy)).toBe(
      'Added 2 golfers from Fictional Fall. Copied foursomes into round 2. Kept the groups already in round 1.');
  });

  it('says so when the earlier event has no foursomes', () => {
    const source = roster(['a'], [[]]);
    const copy = copyEarlierEvent(draftWith([]), source, everyone, true);
    expect(earlierEventMessage(source, copy)).toBe(
      'Added 1 golfer from Fictional Fall. Fictional Fall has no foursomes to copy.');
  });

  it('says so when the earlier event had no golfers', () => {
    const copy = copyEarlierEvent(draftWith([]), roster([]), everyone, true);
    expect(earlierEventMessage(roster([]), copy)).toBe('Fictional Fall has no golfers to copy.');
  });
});
