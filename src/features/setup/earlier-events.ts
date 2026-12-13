import type { EventSummary } from '../../domain/events';
import type { EventSetupInput, RoundGroup, RoundSetupInput } from '../../domain/setup';
import { copyGroups, groupCapacity } from './group-board';

/** An earlier event's golfers and each round's foursomes, read only after the organizer picks that event. */
export interface EarlierEventRoster {
  readonly name: string;
  readonly playerIds: readonly string[];
  /** Each round's saved playing groups, in the event's configured round order. */
  readonly roundGroups: readonly (readonly RoundGroup[])[];
}

/**
 * Where "Copy from an earlier event" reads from. Nothing is read until the organizer opens the picker, and an
 * event's golfers and groups only once it is picked.
 */
export interface EarlierEventSource {
  /** The organizer's events in both directories. The first call may read the directory not loaded yet. */
  readonly list: (signal: AbortSignal) => Promise<readonly EventSummary[]>;
  readonly load: (eventId: string, signal: AbortSignal) => Promise<EarlierEventRoster>;
}

/** True for a dated event that starts after a dated current event, so it is not an earlier one. */
function startsAfter(event: EventSummary, current: EventSummary): boolean {
  if (current.startDate === undefined || event.startDate === undefined) return false;
  return event.startDate > current.startDate;
}

function copyable(event: EventSummary, current: EventSummary): boolean {
  if (event.id === current.id) return false;
  // Only events the organizer owns can be set up by them; shared events and Quick rounds never appear.
  if (event.role !== 'owner' || event.quickRound === true) return false;
  return !startsAfter(event, current);
}

/**
 * Latest first: dated events by start date, then undated ones, each newest created first, with the ID breaking ties.
 * Undated events go last so an event never dated can't outrank a real trip that happened.
 */
function compareLatestFirst(left: EventSummary, right: EventSummary): number {
  const leftDated = left.startDate !== undefined;
  const rightDated = right.startDate !== undefined;
  if (leftDated !== rightDated) return leftDated ? -1 : 1;
  const byDate = (right.startDate ?? '').localeCompare(left.startDate ?? '');
  if (byDate !== 0) return byDate;
  const byCreation = right.createdAt.localeCompare(left.createdAt);
  if (byCreation !== 0) return byCreation;
  return left.id.localeCompare(right.id);
}

/**
 * The organizer's own ordinary events to copy from, latest first. `current` is the saved workspace's event, so a
 * start date saved in setup counts even when the directory list still shows the old one.
 */
export function earlierEvents(events: readonly EventSummary[], current: EventSummary): readonly EventSummary[] {
  const seen = new Set<string>();
  const result: EventSummary[] = [];
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    if (copyable(event, current)) result.push(event);
  }
  return result.sort(compareLatestFirst);
}

/** What copying foursomes did, for the message under the picker. Round numbers count from 1. */
export interface FoursomeCopy {
  readonly filledRounds: readonly number[];
  /** Rounds that already had groups here; they are never overwritten. */
  readonly keptRounds: readonly number[];
  /** Copied groups missing someone who is not in this event. */
  readonly shortGroups: number;
  /** Golfers left out of a copied group because it was already a foursome. */
  readonly unplaced: number;
}

/** What copying an earlier event did to the draft. */
export interface EarlierEventCopy {
  readonly draft: EventSetupInput;
  readonly added: number;
  /** The earlier event's golfers who can't be chosen here: archived, or no longer in the organizer's golfers. */
  readonly missing: number;
  readonly foursomes?: FoursomeCopy | undefined;
}

interface RoundCopy {
  readonly groups: readonly RoundGroup[];
  readonly shortGroups: number;
  readonly unplaced: number;
}

/**
 * One round's foursomes from the earlier event, limited to golfers on this roster and to the group size. The round
 * has no groups yet, so it has no starting holes to keep; copied groups start on the round's first hole.
 */
function copyRoundGroups(source: readonly RoundGroup[], rosterIds: readonly string[]): RoundCopy {
  let shortGroups = 0;
  let unplaced = 0;
  const groups = copyGroups(source, [], rosterIds).map((group) => {
    unplaced += Math.max(0, group.playerIds.length - groupCapacity);
    return { ...group, playerIds: group.playerIds.slice(0, groupCapacity) };
  });
  for (const group of source) {
    if (group.playerIds.some((id) => !rosterIds.includes(id))) shortGroups++;
  }
  return { groups, shortGroups, unplaced };
}

/** Fills each round that has no groups yet from the earlier event's round in the same position. */
function copyFoursomes(rounds: readonly RoundSetupInput[], roster: EarlierEventRoster,
  rosterIds: readonly string[]): { readonly rounds: readonly RoundSetupInput[]; readonly copy: FoursomeCopy } {
  const filledRounds: number[] = [];
  const keptRounds: number[] = [];
  let shortGroups = 0;
  let unplaced = 0;
  const next = rounds.map((round, index) => {
    const source = roster.roundGroups[index] ?? [];
    if (source.length === 0) return round;
    if (round.groups.length > 0) {
      keptRounds.push(index + 1);
      return round;
    }
    const copied = copyRoundGroups(source, rosterIds);
    shortGroups += copied.shortGroups;
    unplaced += copied.unplaced;
    if (copied.groups.length === 0) return round;
    filledRounds.push(index + 1);
    return { ...round, groups: copied.groups };
  });
  return { rounds: next, copy: { filledRounds, keptRounds, shortGroups, unplaced } };
}

/**
 * Adds the earlier event's golfers who can still be chosen (`selectableIds`) to the draft, and with `withFoursomes`
 * its foursomes to rounds with no groups yet. It only adds: nobody is removed and no group is replaced. The draft is
 * returned unchanged when nothing changes.
 */
export function copyEarlierEvent(draft: EventSetupInput, roster: EarlierEventRoster,
  selectableIds: ReadonlySet<string>, withFoursomes: boolean): EarlierEventCopy {
  const added = roster.playerIds.filter((id) => selectableIds.has(id) && !draft.playerIds.includes(id));
  const missing = roster.playerIds.filter((id) => !selectableIds.has(id)).length;
  const playerIds = [...draft.playerIds, ...added];
  let next = added.length > 0 ? { ...draft, playerIds } : draft;
  if (!withFoursomes) return { draft: next, added: added.length, missing };
  const foursomes = copyFoursomes(next.rounds, roster, playerIds);
  if (foursomes.copy.filledRounds.length > 0) next = { ...next, rounds: foursomes.rounds };
  return { draft: next, added: added.length, missing, foursomes: foursomes.copy };
}

/** What the copy did, in a sentence or a few. */
export function earlierEventMessage(roster: EarlierEventRoster, copy: EarlierEventCopy): string {
  if (roster.playerIds.length === 0) return `${roster.name} has no golfers to copy.`;
  const parts = [golfersMessage(roster, copy)];
  if (copy.foursomes) parts.push(...foursomesMessage(roster.name, copy.foursomes));
  return parts.join(' ');
}

function golfersMessage(roster: EarlierEventRoster, copy: EarlierEventCopy): string {
  const { added, missing } = copy;
  let text = `No golfers added from ${roster.name}.`;
  if (added > 0) text = `Added ${countGolfers(added)} from ${roster.name}.`;
  else if (missing === 0) text = `Everyone from ${roster.name} is already in this event.`;
  else if (missing < roster.playerIds.length) text = `Everyone else from ${roster.name} is already in this event.`;
  if (missing === 0) return text;
  const verb = missing === 1 ? 'is' : 'are';
  return `${text} ${countGolfers(missing)} from that event ${verb} archived or no longer in your golfers.`;
}

function foursomesMessage(name: string, copy: FoursomeCopy): readonly string[] {
  const parts: string[] = [];
  if (copy.filledRounds.length > 0) parts.push(`Copied foursomes into ${roundList(copy.filledRounds)}.`);
  if (copy.keptRounds.length > 0) parts.push(`Kept the groups already in ${roundList(copy.keptRounds)}.`);
  if (parts.length === 0) parts.push(`${name} has no foursomes to copy.`);
  if (copy.shortGroups > 0) {
    const groups = copy.shortGroups === 1 ? '1 group is' : `${String(copy.shortGroups)} groups are`;
    parts.push(`${groups} short because not everyone is in this event.`);
  }
  if (copy.unplaced > 0) {
    const verb = copy.unplaced === 1 ? 'is' : 'are';
    parts.push(`${countGolfers(copy.unplaced)} didn't fit a foursome and ${verb} not in a group.`);
  }
  return parts;
}

/** "round 1", "rounds 1 and 2", "rounds 1, 2 and 3". */
function roundList(numbers: readonly number[]): string {
  const labels = numbers.map(String);
  if (labels.length === 1) return `round ${labels[0] ?? ''}`;
  const last = labels[labels.length - 1] ?? '';
  return `rounds ${labels.slice(0, -1).join(', ')} and ${last}`;
}

function countGolfers(count: number): string {
  return `${String(count)} ${count === 1 ? 'golfer' : 'golfers'}`;
}
