/**
 * A Nassau may opt in to the turn press (`turnPress` on its definition). With it, Front and Back follow the
 * group's starting hole, and the side exactly 1 down after the first nine may double its second nine with a
 * receipt saved on the canonical group-first card (`turnPresses` on a Nassau hole record).
 *
 * Browsers built before this decode definitions and hole records with fixed keys, so they would reject the
 * whole round, or score its nines in printed order and disagree with the API. Clients that understand the turn
 * press ask with `nassauTurnPress=1`; older clients get a clear "refresh to update" (426) for a round holding
 * either, before any write. Rounds without them read and write as before.
 */
import { isRecord } from './events.js';
import { nassauTurnPressProofPrefix } from './nassau.js';

export const nassauTurnPressMarker = 'nassauTurnPress';
export const nassauTurnPressVersion = '1';
export const nassauTurnPressQuery = `${nassauTurnPressMarker}=${nassauTurnPressVersion}`;

export const nassauTurnPressClientUpdateCode = 'NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED';

/** A Nassau definition carrying the turn-press setting, whatever its value: an unknown one is no safer. */
function isTurnPressDefinition(value: Record<string, unknown>): boolean {
  return value.kind === 'nassau' && Object.hasOwn(value, 'turnPress');
}

/** A hole record holding turn-press receipts, or a single receipt (its proof names the rule). */
function isTurnPressReceipt(value: Record<string, unknown>): boolean {
  if (Object.hasOwn(value, 'turnPresses')) return true;
  return typeof value.proof === 'string' && value.proof.startsWith(nassauTurnPressProofPrefix);
}

/** True when a value holds a Nassau with the turn-press setting, or a saved or proposed turn press. */
export function containsNassauTurnPress(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsNassauTurnPress);
  if (!isRecord(value)) return false;
  if (isTurnPressDefinition(value) || isTurnPressReceipt(value)) return true;
  return Object.values(value).some(containsNassauTurnPress);
}
