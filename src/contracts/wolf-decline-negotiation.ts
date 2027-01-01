/**
 * In earned Wolf the golfer the Wolf picks may decline and play alone against the other three
 * (`mode: 'declined'`, with the decliner as `partnerId`).
 *
 * Browsers built before this know only partner, Blind Wolf and PIG, so they would reject the whole round.
 * Clients that understand a decline ask with `wolfDecline=1`; older clients get a clear "refresh to update"
 * (426) for a round holding one, before any write. Rounds without a decline read and write as before.
 */
import { isRecord } from './events.js';

export const wolfDeclineMarker = 'wolfDecline';
export const wolfDeclineVersion = '1';
export const wolfDeclineQuery = `${wolfDeclineMarker}=${wolfDeclineVersion}`;

export const wolfDeclineClientUpdateCode = 'WOLF_DECLINE_CLIENT_UPDATE_REQUIRED';

/** True when the value holds a Wolf choice, or a Wolf hole result, where the picked partner declined. */
export function containsWolfDecline(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsWolfDecline);
  if (!isRecord(value)) return false;
  if (value.mode === 'declined') return true;
  return Object.values(value).some(containsWolfDecline);
}
