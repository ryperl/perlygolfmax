/**
 * Nassau and Match Play sides can change after scoring starts. The saved game then carries a
 * `sidesVersion`, its matches get new IDs, and hole decisions and presses saved for the earlier sides are
 * listed for review instead of counted.
 *
 * Browsers built before this decode game definitions with a fixed set of keys and recompute results
 * exactly, so they would reject the whole round. Clients that understand changed sides ask with
 * `gameSides=1`; older clients reading a round with changed sides get a clear "refresh to update" (426)
 * instead of a broken page. Rounds whose sides never changed read exactly as before.
 */
import { isRecord } from './events.js';

export const gameSidesQuery = 'gameSides=1';

export const gameSidesClientUpdateCode = 'GAME_SIDES_CLIENT_UPDATE_REQUIRED';

function isChangedSidesGame(value: Record<string, unknown>): boolean {
  return (value.kind === 'nassau' || value.kind === 'match-play') && Object.hasOwn(value, 'sidesVersion');
}

/** True when a value holds a Nassau or Match Play game whose sides changed after scoring started. */
export function containsChangedMatchSides(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsChangedMatchSides);
  if (!isRecord(value)) return false;
  if (isChangedSidesGame(value)) return true;
  return Object.values(value).some(containsChangedMatchSides);
}
