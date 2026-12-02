/**
 * The Wolf order of an earned Wolf game can change after scoring starts. The saved game then keeps its
 * earlier rotations (`earlierOrders`), and each later Wolf choice records the order it was made under
 * (`orderVersion`), so a choice made for a different Wolf is kept for review instead of counted.
 *
 * Browsers built before this decode games and Wolf choices with a fixed set of keys and recompute results
 * exactly, so they would reject the whole round. Clients that understand changed orders ask with
 * `wolfOrderChanges=1`; older clients reading such a round get a clear "refresh to update" (426) instead of a
 * broken page. Rounds whose Wolf order never changed read exactly as before.
 */
import { isRecord } from './events.js';

export const wolfOrderChangesQuery = 'wolfOrderChanges=1';

export const wolfOrderChangesClientUpdateCode = 'WOLF_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED';

function isChangedOrderValue(value: Record<string, unknown>): boolean {
  if (value.kind === 'wolf' && Object.hasOwn(value, 'earlierOrders')) return true;
  return isRecord(value.choice) && Object.hasOwn(value.choice, 'orderVersion');
}

/**
 * True when a value holds an earned Wolf game whose order changed after scoring, or a Wolf choice made under
 * such a changed order (a card can outlive its deleted game).
 */
export function containsChangedWolfOrder(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsChangedWolfOrder);
  if (!isRecord(value)) return false;
  if (isChangedOrderValue(value)) return true;
  return Object.values(value).some(containsChangedWolfOrder);
}
