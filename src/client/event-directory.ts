import type { EventPage, EventStatus, EventSummary } from '../domain/events';
import { sortEventsByStartDate } from '../domain/event-schedule';
import type { EventsClient } from './events';
import { PrivateRequestError } from './private-request';

export interface EventDirectoryProgress {
  readonly events: readonly EventSummary[];
  readonly cursor?: string;
  readonly cursors: readonly string[];
}

export async function loadEventDirectory(
  client: Pick<EventsClient, 'list'>,
  signal: AbortSignal,
  status: EventStatus,
  onProgress: (progress: EventDirectoryProgress) => void,
  resume?: EventDirectoryProgress,
): Promise<EventPage> {
  let progress: EventDirectoryProgress = resume ?? { events: [], cursors: [] };
  for (;;) {
    signal.throwIfAborted();
    const page = await client.list(signal, progress.cursor, status);
    signal.throwIfAborted();
    const cursor = page.continuationToken;
    if (cursor && progress.cursors.includes(cursor)) throw new Error('Event pagination repeated a cursor. Refresh the directory to restart safely.');
    const events = new Map(progress.events.map((event) => [event.id, event]));
    page.events.forEach((event) => { events.set(event.id, event); });
    progress = { events: [...events.values()], ...(cursor ? { cursor } : {}),
      cursors: cursor ? [...progress.cursors, cursor] : progress.cursors };
    onProgress(progress);
    if (!cursor) return { events: sortEventsByStartDate(progress.events) };
  }
}

/**
 * Plain words for a directory read that stopped part way. Pages already read are kept, so Try again resumes;
 * no partial list is shown because events are only sorted once every page has arrived.
 */
const unreachableMessage = "We couldn't load events right now. Check your connection and try again.";
/** Used when a busy (429) answer gives no Retry-After. */
const defaultBusyWaitSeconds = 60;

/** Plain player wording for a failed events read: busy says how long to wait, anything else says check and retry. */
export function eventDirectoryFailure(error: unknown): string {
  const busy = error instanceof PrivateRequestError && error.status === 429;
  if (!busy) return unreachableMessage;
  const seconds = error.retryAfterSeconds ?? defaultBusyWaitSeconds;
  return `Events are busy right now. Wait ${secondsLabel(seconds)}, then try again.`;
}

function secondsLabel(seconds: number): string {
  if (seconds === 1) return '1 second';
  return `${String(seconds)} seconds`;
}
