import type { EventsClient } from '../client/events';
import { loadEventDirectory, type EventDirectoryProgress } from '../client/event-directory';
import type { SetupClient } from '../client/setup';
import type { EventStatus, EventSummary } from '../domain/events';
import type { EarlierEventRoster, EarlierEventSource } from '../features/setup';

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
 * Reads for "Copy from an earlier event". The directory already loaded holds one status only, so the other status
 * is read when the organizer opens the picker, so archived events can be picked. An event's setup is read only once
 * it is picked. Nothing is read before the organizer taps.
 */
export function earlierEventSource(events: EventsClient, setup: SetupClient, loaded: readonly EventSummary[],
  loadedStatus: EventStatus, checkpoint: DirectoryCheckpoint): EarlierEventSource {
  return {
    list: async (signal) => {
      const status = otherStatus(loadedStatus);
      const resume = checkpoint.status === status ? checkpoint.progress : undefined;
      const others = await loadEventDirectory(events, signal, status, (progress) => {
        checkpoint.status = status;
        checkpoint.progress = progress;
      }, resume);
      checkpoint.status = undefined;
      checkpoint.progress = undefined;
      return [...loaded, ...others.events];
    },
    load: async (eventId, signal): Promise<EarlierEventRoster> => {
      const workspace = await setup.load(eventId, signal);
      return {
        name: workspace.event.name,
        playerIds: workspace.roster.map((player) => player.playerId),
        roundGroups: workspace.rounds.map((round) => round.groups),
      };
    },
  };
}
