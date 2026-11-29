/**
 * Browsers built before the Sixes game reject unknown game kinds and unknown score fields, so the
 * API only sends Sixes data to clients that ask for it with `sixes=1` or `sixes=2`. Older clients reading or
 * changing a round that contains Sixes get a clear "refresh to update" (426) instead of a broken
 * page, and never see `sixes` advertised.
 */
import { isRecord } from './events.js';

/**
 * `sixes=1`: the client understands the Sixes game (Sixes and 3s) and its order receipts.
 * `sixes=2`: it also understands Dots linked to a Sixes game, which older Sixes clients would show
 * as a broken Wolf link.
 */
export const sixesQuery = 'sixes=2';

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


interface LinkScan {
  readonly sixesIds: Set<unknown>;
  readonly linkedTargets: unknown[];
}

function scanLinks(value: unknown, scan: LinkScan): void {
  if (Array.isArray(value)) {
    for (const entry of value) scanLinks(entry, scan);
    return;
  }
  if (!isRecord(value)) return;
  if (value.kind === 'sixes') scan.sixesIds.add(value.id);
  if (value.kind === 'dots' && value.mode === 'linked') scan.linkedTargets.push(value.linkedGameId);
  for (const entry of Object.values(value)) scanLinks(entry, scan);
}

/**
 * True when a value holds a Dots game linked to a Sixes game: its linked game ID names a Sixes game
 * in the same value, whether or not the link is still valid.
 */
export function containsSixesLinkedDots(value: unknown): boolean {
  const scan: LinkScan = { sixesIds: new Set(), linkedTargets: [] };
  scanLinks(value, scan);
  return scan.linkedTargets.some((target) => scan.sixesIds.has(target));
}
