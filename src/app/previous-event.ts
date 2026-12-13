import type { EventSummary } from '../domain/events';

/** The day an event happened for ordering: its start date, or the day it was created when it has none. */
function eventDay(event: EventSummary): string {
  return event.startDate ?? event.createdAt.slice(0, 10);
}

/**
 * The organizer's event before this one, for "Same as last event": an owned, ordinary event (not a Quick round),
 * no later than this event's day, latest first. Uses the already loaded directory, so it costs no request.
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
