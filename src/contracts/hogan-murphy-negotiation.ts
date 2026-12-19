/**
 * A golfer may claim a Hogan together with a Murphy called for birdie on the same hole.
 *
 * Browsers built before this treat that pair as impossible. They would mark a rotating Dots or Churchie game
 * unavailable, disagree with the API and reject the round. Clients that accept it ask with `hoganMurphy=1`;
 * older clients get a clear "refresh to update" (426) for a round holding the pair, before any write.
 * Rounds without the pair read and write as before.
 */
import { isRecord } from './events.js';

export const hoganMurphyMarker = 'hoganMurphy';
export const hoganMurphyVersion = '1';
export const hoganMurphyQuery = `${hoganMurphyMarker}=${hoganMurphyVersion}`;

export const hoganMurphyClientUpdateCode = 'HOGAN_MURPHY_CLIENT_UPDATE_REQUIRED';

function claimsHogan(counts: unknown): boolean {
  return isRecord(counts) && typeof counts.hogan === 'number' && counts.hogan > 0;
}

function callsBirdieMurphy(calls: unknown): boolean {
  return Array.isArray(calls)
    && calls.some((call: unknown) => isRecord(call) && call.kind === 'murphy' && call.murphyTarget === 'birdie');
}

/** True when any golfer's declaration inside the value pairs a Hogan with a Murphy called for birdie. */
export function containsHoganBirdieMurphy(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsHoganBirdieMurphy);
  if (!isRecord(value)) return false;
  if (claimsHogan(value.counts) && callsBirdieMurphy(value.calls)) return true;
  return Object.values(value).some(containsHoganBirdieMurphy);
}
