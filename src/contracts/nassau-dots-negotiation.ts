/**
 * A Dots game may link to a Nassau (`nassauDotPrice` on a linked Dots definition, and on its own settlement).
 *
 * Browsers built before this decode Dots definitions with fixed keys and only know Wolf, Nines and Sixes links,
 * so they would reject the whole round or show a broken link. Clients that understand it ask with
 * `nassauDots=1`; older clients get a clear "refresh to update" (426) for a round holding one, before any write.
 * Rounds without one read and write as before.
 */
import { isRecord } from './events.js';

export const nassauDotsMarker = 'nassauDots';
export const nassauDotsVersion = '1';
export const nassauDotsQuery = `${nassauDotsMarker}=${nassauDotsVersion}`;

export const nassauDotsClientUpdateCode = 'NASSAU_DOTS_CLIENT_UPDATE_REQUIRED';

interface LinkScan {
  readonly nassauIds: Set<unknown>;
  readonly linkedTargets: unknown[];
  priced: boolean;
}

function scanLinks(value: unknown, scan: LinkScan): void {
  if (Array.isArray(value)) {
    for (const entry of value) scanLinks(entry, scan);
    return;
  }
  if (!isRecord(value)) return;
  // The price marks the link on a definition and on its settlement, whatever its value.
  if (Object.hasOwn(value, 'nassauDotPrice')) scan.priced = true;
  if (value.kind === 'nassau') scan.nassauIds.add(value.id);
  if (value.kind === 'dots' && value.mode === 'linked') scan.linkedTargets.push(value.linkedGameId);
  for (const entry of Object.values(value)) scanLinks(entry, scan);
}

/**
 * True when a value holds Dots linked to a Nassau: a Nassau price anywhere, or a linked Dots game whose linked
 * game ID names a Nassau in the same value, whether or not the link is valid.
 */
export function containsNassauDots(value: unknown): boolean {
  const scan: LinkScan = { nassauIds: new Set(), linkedTargets: [], priced: false };
  scanLinks(value, scan);
  return scan.priced || scan.linkedTargets.some((target) => scan.nassauIds.has(target));
}
