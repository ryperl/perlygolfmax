/**
 * The P1-P4 order of rotating Dots and Churchie version 3 can change after scoring starts. The saved game then
 * keeps its earlier orders (`earlierOrders`) and uses its saved player order from then on.
 *
 * Browsers built before this decode these games with a fixed set of keys and recompute results exactly, so they
 * would reject the whole round. Clients that understand changed orders ask with `rotationOrderChanges=1`; older
 * clients reading such a round get a clear "refresh to update" (426) instead of a broken page. Rounds whose order
 * never changed read exactly as before.
 */
import { isRecord } from './events.js';

export const rotationOrderChangesQuery = 'rotationOrderChanges=1';

export const rotationOrderChangesClientUpdateCode = 'ROTATION_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED';

function isChangedRotationGame(value: Record<string, unknown>): boolean {
  return (value.kind === 'dots' || value.kind === 'churchy') && Object.hasOwn(value, 'earlierOrders');
}

/** True when a value holds a rotating Dots or Churchie game whose P1-P4 order changed after scoring started. */
export function containsChangedRotationOrder(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsChangedRotationOrder);
  if (!isRecord(value)) return false;
  if (isChangedRotationGame(value)) return true;
  return Object.values(value).some(containsChangedRotationOrder);
}
