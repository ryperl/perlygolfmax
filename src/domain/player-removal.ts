import type { EventStatus } from './events.js';

/**
 * Where a player is still used, so the organizer knows which round to look at.
 * `deleting` means an event deletion has started but not finished.
 */
export interface PlayerUsage {
  readonly eventId: string;
  /** Null when the event is being deleted and no longer has a name. */
  readonly eventName: string | null;
  readonly status: EventStatus | 'deleting';
  readonly quickRound: boolean;
}

/**
 * - `waiting`: the player was archived moments ago; saves that read the player before then may
 *   still be running, so the check starts after `checkAfterSeconds`.
 * - `checking`: the reference check has started and needs another request to finish.
 * - `in-use`: something still uses the player, so nothing was deleted. The player stays archived.
 * - `deleted`: the player is gone from the catalog.
 */
export type PlayerDeletionState = 'waiting' | 'checking' | 'in-use' | 'deleted';

export interface PlayerDeletionResult {
  readonly playerId: string;
  readonly requestId: string;
  readonly state: PlayerDeletionState;
  /** Only for `waiting`: how long to wait before sending the same request again. */
  readonly checkAfterSeconds?: number;
  /** Stored rows checked so far, for the progress line. */
  readonly checked: number;
  /**
   * Only for `in-use`: the first events found that use the player. Empty when the only
   * mention is outside any event, which still blocks deletion.
   */
  readonly usedBy?: readonly PlayerUsage[];
  /** Only for `in-use`: the check stopped early, so other events may use the player too. */
  readonly moreMayExist?: boolean;
}
