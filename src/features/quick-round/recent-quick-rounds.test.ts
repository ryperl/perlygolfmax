import { describe, expect, it } from 'vitest';
import type { EventSummary } from '../../domain/events';
import type { EventSetupInput } from '../../domain/setup';
import { addGolferToDraft } from './quick-draft';
import { copyQuickRound, quickRoundCopyMessage, quickRoundDay, recentQuickRounds } from './recent-quick-rounds';

function id(number: number): string {
  return `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
}

function quickRound(number: number, overrides: Partial<EventSummary> = {}): EventSummary {
  return { id: id(number), name: `Fictional round ${String(number)}`, role: 'viewer', status: 'active',
    quickRound: true, etag: 'quick-v1', createdAt: '2026-11-01T12:00:00Z', ...overrides };
}

function emptyDraft(groups: EventSetupInput['rounds'][number]['groups'] = [], playerIds: readonly string[] = []):
  EventSetupInput {
  return { name: 'Fictional Saturday', location: '', playerIds, rounds: [{ id: id(900), name: 'Fictional Saturday',
    courseId: '', courseVersionId: '', teeProfileId: 0, groups }] };
}

function golfers(count: number, from = 1): readonly string[] {
  return Array.from({ length: count }, (_, index) => id(from + index));
}

describe('recent Quick rounds', () => {
  it('lists only other active Quick rounds, once each', () => {
    const current = quickRound(1);
    const ordinary: EventSummary = { id: id(2), name: 'Fictional open', role: 'viewer', status: 'active',
      etag: 'event-v1', createdAt: '2026-11-01T12:00:00Z' };
    const archived = quickRound(3, { status: 'archived' });
    const other = quickRound(4);
    const listed = recentQuickRounds([current, ordinary, archived, other, other], current.id);
    expect(listed.map((event) => event.id)).toEqual([other.id]);
  });

  it('puts the latest day first, counting an undated round from the day it was created', () => {
    const datedOld = quickRound(1, { startDate: '2026-10-01' });
    const undatedRecent = quickRound(2, { createdAt: '2026-12-10T15:00:00' });
    const datedNewest = quickRound(3, { startDate: '2026-12-12' });
    const sameDayLater = quickRound(4, { startDate: '2026-12-12', createdAt: '2026-12-12T18:00:00Z' });
    const listed = recentQuickRounds([datedOld, undatedRecent, datedNewest, sameDayLater], id(99));
    expect(listed.map((event) => event.id)).toEqual([sameDayLater.id, datedNewest.id, undatedRecent.id, datedOld.id]);
  });

  it('reads an undated round as the local day it was created', () => {
    expect(quickRoundDay(quickRound(1, { createdAt: '2026-12-10T15:00:00' }))).toBe('2026-12-10');
    expect(quickRoundDay(quickRound(1, { startDate: '2026-12-01' }))).toBe('2026-12-01');
  });
});

describe('copying a recent Quick round', () => {
  it('keeps a round of four together as one group in an empty draft', () => {
    const roster = { name: 'Fictional Friday', playerIds: golfers(4) };
    const copy = copyQuickRound(emptyDraft(), roster, new Set(golfers(4)), 1);
    expect(copy.added).toBe(4);
    expect(copy.draft.playerIds).toEqual(golfers(4));
    expect(copy.draft.rounds[0]?.groups).toEqual([{ number: 1, playerIds: golfers(4), startingHole: 1 }]);
  });

  it('skips golfers who can no longer be picked and never adds anyone twice', () => {
    const roster = { name: 'Fictional Friday', playerIds: golfers(4) };
    const alreadyIn = emptyDraft([{ number: 1, playerIds: [id(2)] }], [id(2)]);
    const selectable = new Set([id(1), id(2), id(3)]);
    const copy = copyQuickRound(alreadyIn, roster, selectable, 1);
    expect(copy).toMatchObject({ added: 2, skipped: 1 });
    expect(copy.draft.playerIds).toEqual([id(2), id(1), id(3)]);
    expect(copy.draft.rounds[0]?.groups).toEqual([{ number: 1, playerIds: [id(2), id(1), id(3)] }]);
  });

  it('never fills a group past four; extra golfers start a new group', () => {
    const roster = { name: 'Fictional Sixsome', playerIds: golfers(6) };
    const copy = copyQuickRound(emptyDraft(), roster, new Set(golfers(6)), 10);
    expect(copy.draft.rounds[0]?.groups).toEqual([
      { number: 1, playerIds: golfers(4), startingHole: 10 },
      { number: 2, playerIds: golfers(2, 5), startingHole: 10 },
    ]);
  });

  it('returns the same draft when nothing is added', () => {
    const draft = emptyDraft([{ number: 1, playerIds: [id(1)] }], [id(1)]);
    const copy = copyQuickRound(draft, { name: 'Fictional Friday', playerIds: [id(1), id(2)] }, new Set([id(1)]), 1);
    expect(copy.draft).toBe(draft);
    expect(copy).toMatchObject({ added: 0, skipped: 1 });
  });

  it('says how many were added and skipped, and that nothing is saved yet', () => {
    const roster = { name: 'Fictional Friday', playerIds: golfers(4) };
    const copy = copyQuickRound(emptyDraft(), roster, new Set(golfers(3)), 1);
    expect(quickRoundCopyMessage(roster, copy)).toBe('Added 3 golfers from Fictional Friday. '
      + '1 golfer from that round is no longer available to pick. Round setup is not saved yet.');
  });

  it('says when everyone is already in the round or the round has no golfers', () => {
    const roster = { name: 'Fictional Friday', playerIds: golfers(2) };
    const full = emptyDraft([{ number: 1, playerIds: golfers(2) }], golfers(2));
    const copy = copyQuickRound(full, roster, new Set(golfers(2)), 1);
    expect(quickRoundCopyMessage(roster, copy)).toBe('Everyone from Fictional Friday is already in this round.');
    const empty = { name: 'Fictional Empty', playerIds: [] };
    expect(quickRoundCopyMessage(empty, copyQuickRound(full, empty, new Set(), 1)))
      .toBe('Fictional Empty has no golfers to copy.');
  });

  it('says when nobody from the round can be picked any more', () => {
    const roster = { name: 'Fictional Friday', playerIds: golfers(2) };
    const copy = copyQuickRound(emptyDraft(), roster, new Set(), 1);
    expect(quickRoundCopyMessage(roster, copy)).toBe('No golfers added from Fictional Friday. '
      + '2 golfers from that round are no longer available to pick.');
  });
});

describe('adding a golfer to a Quick round draft', () => {
  it('starts a new group without a starting hole when no tee is chosen yet', () => {
    const draft = addGolferToDraft(emptyDraft(), id(1), undefined);
    expect(draft.rounds[0]?.groups).toEqual([{ number: 1, playerIds: [id(1)] }]);
  });

  it('leaves a draft with the golfer already in it unchanged', () => {
    const draft = emptyDraft([{ number: 1, playerIds: [id(1)] }], [id(1)]);
    expect(addGolferToDraft(draft, id(1), 1)).toBe(draft);
  });
});
