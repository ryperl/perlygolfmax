import type { EventsClient } from '../client/events';
import { loadEventDirectory, type EventDirectoryProgress } from '../client/event-directory';
import type { QuickRoundClient } from '../client/quick-round';
import type { EventSummary } from '../domain/events';
import type { QuickRoundRoster, QuickRoundSource } from '../features/quick-round';

/**
 * Reads for "Copy from a recent round", made only once the picker is opened. The list is the public active-event
 * directory, which already flags ready Quick rounds; a round's golfers come from one public Quick round read. A
 * failed or rate-limited directory read resumes from the pages already read instead of charging them again.
 */
export function recentQuickRoundSource(events: Pick<EventsClient, 'list'>,
  quickRounds: Pick<QuickRoundClient, 'load'>): QuickRoundSource {
  let checkpoint: EventDirectoryProgress | undefined;
  return {
    list: async (signal): Promise<readonly EventSummary[]> => {
      const page = await loadEventDirectory(events, signal, 'active', (progress) => { checkpoint = progress; }, checkpoint);
      checkpoint = undefined;
      return page.events;
    },
    load: async (eventId, signal): Promise<QuickRoundRoster> => {
      const workspace = await quickRounds.load(eventId, signal);
      return { name: workspace.event.name, playerIds: workspace.roster.map((player) => player.playerId) };
    },
  };
}
