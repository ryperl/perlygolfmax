/**
 * Browsers built before the Sixes game reject unknown game kinds and unknown score fields, so the
 * API only sends Sixes data to clients that ask for it with `sixes=1`. Older clients reading or
 * changing a round that contains Sixes get a clear "refresh to update" (426) instead of a broken
 * page, and never see `sixes` advertised.
 */
import { isRecord } from './events.js';

/** `sixes=1`: the client understands the Sixes game (Sixes and 3s) and its order receipts. */
export const sixesQuery = 'sixes=1';

export const sixesClientUpdateCode = 'SIXES_CLIENT_UPDATE_REQUIRED';

/**
 * True when a value holds a Sixes game definition or result, or a hole score carrying Sixes order
 * receipts, anywhere inside it. The receipts matter on their own: score history and score write
 * acknowledgements can carry a hole score without the round's games.
 */
export function containsSixesGame(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsSixesGame);
  if (!isRecord(value)) return false;
  if (value.kind === 'sixes') return true;
  if (Array.isArray(value.sixes) && value.sixes.length > 0) return true;
  return Object.values(value).some(containsSixesGame);
}

