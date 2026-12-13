import type { EventsClient } from '../client/events';
import { loadEventDirectory, type EventDirectoryProgress } from '../client/event-directory';
import type { SetupClient } from '../client/setup';
import type { EventStatus, EventSummary } from '../domain/events';

/** The day an event happened for ordering: its start date, or the day it was created when it has none. */
function eventDay(event: EventSummary): string {
  return event.startDate ?? event.createdAt.slice(0, 10);
}

/**
 * The organizer's event before `current`, for "Same as last event": an owned, ordinary event (not a Quick round),
 * no later than the current event's day, latest first. `current` is the saved workspace's event, so a start date
 * saved in setup counts even when the directory list still shows the old one.
 */
export function previousOwnedEvent(events: readonly EventSummary[], current: EventSummary): EventSummary | undefined {
  const currentDay = eventDay(current);
  const candidates = events.filter((event) => {
    if (event.id === current.id || event.role !== 'owner' || event.quickRound === true) return false;
    return eventDay(event) <= currentDay;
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
 * Pages of the other-status directory already read by an earlier tap. A failed or rate-limited read resumes from
 * here instead of fetching and charging the earlier pages again. Cleared once a read completes.
 */
export interface DirectoryCheckpoint {
  /** Which directory the pages belong to; pages of the other status are never mixed in. */
  status?: EventStatus | undefined;
  progress?: EventDirectoryProgress | undefined;
}

/**
 * Reads the previous event's roster on demand. The directory already loaded holds one status only, so the other
 * status is read here, at tap time, so an archived predecessor counts. Nothing is read until the organizer taps.
 */
export function previousEventRosterLoader(events: EventsClient, setup: SetupClient, loaded: readonly EventSummary[],
  loadedStatus: EventStatus, checkpoint: DirectoryCheckpoint) {
  return async (current: EventSummary, signal: AbortSignal) => {
    const status = otherStatus(loadedStatus);
    const resume = checkpoint.status === status ? checkpoint.progress : undefined;
    const others = await loadEventDirectory(events, signal, status, (progress) => {
      checkpoint.status = status;
      checkpoint.progress = progress;
    }, resume);
    checkpoint.status = undefined;
    checkpoint.progress = undefined;
    const previous = previousOwnedEvent([...loaded, ...others.events], current);
    if (!previous) return undefined;
    const workspace = await setup.load(previous.id, signal);
    return { name: previous.name, playerIds: workspace.roster.map((player) => player.playerId) };
  };
}
