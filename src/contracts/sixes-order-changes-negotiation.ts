/**
 * The P1-P4 order of a Sixes or 3s game can change after scoring starts. The saved game then keeps its earlier
 * orders (`earlierOrders`) and uses its saved player order from then on.
 *
 * Browsers built before this decode Sixes games with a fixed set of keys and recompute results exactly, so they
 * would reject the whole round. Clients that understand changed orders ask with `sixesOrderChanges=1`; older
 * clients reading such a round get a clear "refresh to update" (426) instead of a broken page. Rounds whose
 * Sixes order never changed read exactly as before.
 */
import { isRecord } from './events.js';

export const sixesOrderChangesQuery = 'sixesOrderChanges=1';

export const sixesOrderChangesClientUpdateCode = 'SIXES_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED';

/** True when a value holds a Sixes game whose P1-P4 order changed after scoring started. */
export function containsChangedSixesOrder(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsChangedSixesOrder);
  if (!isRecord(value)) return false;
  if (value.kind === 'sixes' && Object.hasOwn(value, 'earlierOrders')) return true;
  return Object.values(value).some(containsChangedSixesOrder);
}
