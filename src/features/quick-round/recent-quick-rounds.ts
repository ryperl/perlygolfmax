import type { EventSummary } from '../../domain/events';
import type { EventSetupInput } from '../../domain/setup';
import { addGolferToDraft } from './quick-draft';

/** A recent Quick round's golfers, in its saved roster order, read only after someone picks that round. */
export interface QuickRoundRoster {
  readonly name: string;
  readonly playerIds: readonly string[];
}

/**
 * Where "Copy from a recent round" reads from: the public active-event directory and one public Quick round. Both
 * are reads anyone can already make, so the picker shows nothing a visitor couldn't open. Nothing is read until the
 * picker opens, and a round's golfers only once it is picked.
 */
export interface QuickRoundSource {
  readonly list: (signal: AbortSignal) => Promise<readonly EventSummary[]>;
  readonly load: (eventId: string, signal: AbortSignal) => Promise<QuickRoundRoster>;
}

/**
 * The day a Quick round was played. Most Quick rounds have no saved date and are set up on the day, so an undated
 * round counts from the local day it was created (unlike event setup, which ranks undated events last).
 */
export function quickRoundDay(event: EventSummary): string {
  if (event.startDate !== undefined) return event.startDate;
  const created = new Date(event.createdAt);
  const month = String(created.getMonth() + 1).padStart(2, '0');
  const day = String(created.getDate()).padStart(2, '0');
  return `${String(created.getFullYear())}-${month}-${day}`;
}

/** Latest day first, then newest created, with the ID breaking ties so the order never shuffles. */
function compareLatestFirst(left: EventSummary, right: EventSummary): number {
  const byDay = quickRoundDay(right).localeCompare(quickRoundDay(left));
  if (byDay !== 0) return byDay;
  const byCreation = right.createdAt.localeCompare(left.createdAt);
  if (byCreation !== 0) return byCreation;
  return left.id.localeCompare(right.id);
}

/**
 * Active Quick rounds other than this one, latest first. Archived rounds are left out: the public directory never
 * lists them and public readers can't open them.
 */
export function recentQuickRounds(events: readonly EventSummary[], currentId: string): readonly EventSummary[] {
  const seen = new Set<string>();
  const result: EventSummary[] = [];
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    if (event.id === currentId) continue;
    if (event.quickRound !== true || event.status !== 'active') continue;
    result.push(event);
  }
  return result.sort(compareLatestFirst);
}

/** What copying a recent round did to the draft. */
export interface QuickRoundCopy {
  readonly draft: EventSetupInput;
  readonly added: number;
  /** The round's golfers who can't be chosen any more, such as archived ones. */
  readonly skipped: number;
}

/**
 * Adds the round's golfers who can still be chosen (`selectableIds`) to the draft, in its saved order, each joining
 * the first group with room. A round of four or fewer copied into an empty draft so stays one group; nothing else
 * about the old grouping is copied. Golfers already in the draft are left where they are.
 */
export function copyQuickRound(draft: EventSetupInput, roster: QuickRoundRoster, selectableIds: ReadonlySet<string>,
  startingHole: number | undefined): QuickRoundCopy {
  let next = draft;
  let added = 0;
  let skipped = 0;
  for (const playerId of roster.playerIds) {
    if (!selectableIds.has(playerId)) {
      skipped++;
      continue;
    }
    if (next.playerIds.includes(playerId)) continue;
    next = addGolferToDraft(next, playerId, startingHole);
    added++;
  }
  return { draft: next, added, skipped };
}

function countGolfers(count: number): string {
  return `${String(count)} ${count === 1 ? 'golfer' : 'golfers'}`;
}

function addedMessage(roster: QuickRoundRoster, copy: QuickRoundCopy): string {
  if (copy.added > 0) return `Added ${countGolfers(copy.added)} from ${roster.name}.`;
  if (copy.skipped === 0) return `Everyone from ${roster.name} is already in this round.`;
  if (copy.skipped < roster.playerIds.length) return `Everyone else from ${roster.name} is already in this round.`;
  return `No golfers added from ${roster.name}.`;
}

/** What the copy did, in a sentence or two. The round itself is not saved until the next step. */
export function quickRoundCopyMessage(roster: QuickRoundRoster, copy: QuickRoundCopy): string {
  if (roster.playerIds.length === 0) return `${roster.name} has no golfers to copy.`;
  const parts = [addedMessage(roster, copy)];
  if (copy.skipped > 0) {
    const verb = copy.skipped === 1 ? 'is' : 'are';
    parts.push(`${countGolfers(copy.skipped)} from that round ${verb} no longer available to pick.`);
  }
  if (copy.added > 0) parts.push('Round setup is not saved yet.');
  return parts.join(' ');
}
