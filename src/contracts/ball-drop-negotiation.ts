/**
 * Browsers built before Ball Drop 3 Net reject its format, and with it the whole round's games.
 * Clients that understand it ask with `ballDrop=2`; older clients reading or changing a round that
 * has a 3 Net game get a clear "refresh to update" (426) instead of a broken page.
 */
import { ballDropFormatsNeedingNegotiation } from '../domain/games.js';
import { isRecord } from './events.js';

export const ballDropQuery = 'ballDrop=2';

export const ballDropClientUpdateCode = 'BALL_DROP_CLIENT_UPDATE_REQUIRED';

function needsNegotiation(format: unknown): boolean {
  return ballDropFormatsNeedingNegotiation.some((entry) => entry === format);
}

/** True when a value holds, anywhere inside it, a Ball Drop game whose format older clients cannot read. */
export function containsNegotiatedBallDrop(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsNegotiatedBallDrop);
  if (!isRecord(value)) return false;
  if (value.kind === 'ball-drop' && needsNegotiation(value.format)) return true;
  return Object.values(value).some(containsNegotiatedBallDrop);
}
