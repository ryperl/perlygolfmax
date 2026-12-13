import { SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import type { ManualIndexInput } from '../../domain/catalog';
import { defaultManualIndex } from '../../domain/manual-index';

/** One golfer to create, with the request id a retry of the same entries reuses. */
export interface GolferAttempt {
  /** The name and index the request id belongs to; a retry of the same entries reuses the id. */
  readonly key: string;
  readonly requestId: string;
  readonly displayName: string;
  readonly initialIndex?: ManualIndexInput;
}

/** The attempt for a name and index: the previous one when the entries are unchanged, else a new request id. */
export function golferAttempt(displayName: string, indexValue: string, previous: GolferAttempt | undefined)
  : GolferAttempt {
  const key = JSON.stringify({ displayName, indexValue });
  if (previous?.key === key) return previous;
  const attempt = { key, requestId: crypto.randomUUID(), displayName };
  if (!indexValue) return attempt;
  return { ...attempt, initialIndex: defaultManualIndex(indexValue) };
}

export function isExpiredSession(failure: unknown): failure is Error {
  if (failure instanceof SessionExpiredError) return true;
  return failure instanceof PrivateRequestError && failure.status === 401;
}

/**
 * True only when this failure proves no golfer exists for the attempt: a 400 or 413 on its first try, for a golfer
 * sent without an HI. With an HI, createPlayer makes a second request to confirm it, so a refusal may come after
 * the golfer was created. A refusal of a retry says nothing about the earlier, uncertain try. A 429 never counts.
 */
export function provesNothingCreated(failure: unknown, attempt: GolferAttempt, earlierTryUncertain: boolean)
  : boolean {
  if (earlierTryUncertain || attempt.initialIndex !== undefined) return false;
  if (!(failure instanceof PrivateRequestError)) return false;
  return failure.status === 400 || failure.status === 413;
}

/** True for a 429: the organizer should wait before trying again. */
export function isTooManyRequests(failure: unknown): boolean {
  return failure instanceof PrivateRequestError && failure.status === 429;
}
