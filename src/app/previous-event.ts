import type { EventsClient } from '../client/events';
import { loadEventDirectory } from '../client/event-directory';
import type { SetupClient } from '../client/setup';
import type { EventStatus, EventSummary } from '../domain/events';

/** The day an event happened for ordering: its start date, or the day it was created when it has none. */
function eventDay(event: EventSummary): string {
  return event.startDate ?? event.createdAt.slice(0, 10);
}

/**
 * The organizer's event before this one, for "Same as last event": an owned, ordinary event (not a Quick round),
 * no later than this event's day, latest first.
 */
export function previousOwnedEvent(events: readonly EventSummary[], eventId: string): EventSummary | undefined {
  const current = events.find((event) => event.id === eventId);
  const currentDay = current ? eventDay(current) : undefined;
  const candidates = events.filter((event) => {
    if (event.id === eventId || event.role !== 'owner' || event.quickRound === true) return false;
    return currentDay === undefined || eventDay(event) <= currentDay;
  });
  let latest: EventSummary | undefined;
  for (const event of candidates) {
    if (!latest || eventDay(event) > eventDay(latest)) latest = event;
  }
  return latest;
}

function otherStatus(status: EventStatus): EventStatus {
  return status === 'active' ? 'archived' : 'active';
}

/**
 * Reads the previous event's roster on demand. The directory already loaded holds one status only, so the other
 * status is read here, at tap time, so an archived predecessor counts. Nothing is read until the organizer taps.
 */
export function previousEventRosterLoader(events: EventsClient, setup: SetupClient, loaded: readonly EventSummary[],
  loadedStatus: EventStatus, eventId: string) {
  return async (signal: AbortSignal) => {
    const others = await loadEventDirectory(events, signal, otherStatus(loadedStatus), () => undefined);
    const previous = previousOwnedEvent([...loaded, ...others.events], eventId);
    if (!previous) return undefined;
    const workspace = await setup.load(previous.id, signal);
    return { name: previous.name, playerIds: workspace.roster.map((player) => player.playerId) };
  };
}
