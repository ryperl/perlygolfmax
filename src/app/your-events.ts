import type { EventSummary } from '../domain/events';

export interface YourEvents {
  /** Events this phone last scored, most recent first. Today that is the one remembered scoring place. */
  readonly yours: readonly EventSummary[];
  /** Every other active event, in the directory's saved date order. */
  readonly others: readonly EventSummary[];
}

/**
 * Splits the loaded directory so the golfer's own event leads. Order inside each part is kept, so the global date
 * order of the complete directory still holds for the rest.
 */
export function splitYourEvents(events: readonly EventSummary[], rememberedEventId: string | undefined): YourEvents {
  if (rememberedEventId === undefined) return { yours: [], others: events };
  const yours = events.filter((event) => event.id === rememberedEventId);
  const others = events.filter((event) => event.id !== rememberedEventId);
  return { yours, others };
}
