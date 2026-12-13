import type { ChurchieGameDefinition, ChurchieSpecials } from '../domain/churchie.js';
import type { RoundGameResult } from '../domain/games.js';
import { isRecord, isUuid } from './events.js';
import { boundedText } from './catalog.js';
import { dotsSpecialCatalog } from '../domain/dots.js';
import { isChurchieV3HoleRecord } from './dots.js';
import { isChurchieV3Result } from './churchie-v3.js';
import { isGameHandicapSettings } from './game-handicaps.js';
import { isOrderHistory } from './order-history.js';

function exact(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function keys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).length === allowed.length && allowed.every((key) => Object.hasOwn(value, key));
}

function definitionKeys(value: Record<string, unknown>): readonly string[] {
  const optional = ['handicapRule', 'earlierOrders'].filter((key) => Object.hasOwn(value, key));
  return ['id', 'name', 'kind', 'version', 'basis', 'currency', 'groupNumber',
    'amountPerDotMinor', 'playerIds', 'orderMode', 'specials', ...optional];
}

function isSpecialSelection(entry: unknown): boolean {
  return isRecord(entry) && keys(entry, ['kind', 'units'])
    && dotsSpecialCatalog.some((special) => special.kind === entry.kind) && exact(entry.units) && entry.units > 0;
}

/**
 * A saved Churchie game. Only version 3 decodes: versions 1 and 2 were retired on 2026-12-13, so a saved
 * version 1 or 2 game fails closed instead of being converted.
 */
export function isChurchieDefinition(value: unknown): value is ChurchieGameDefinition {
  if (!isRecord(value) || !isGameHandicapSettings(value) || value.version !== 3) return false;
  const { basis, currency, amountPerDotMinor, orderMode } = value;
  return keys(value, definitionKeys(value))
    && (!Object.hasOwn(value, 'earlierOrders') || isOrderHistory(value.earlierOrders, value.playerIds))
    && boundedText(value.name) && basis === 'net' && currency === 'USD' && exact(amountPerDotMinor)
    && (orderMode === 'tee' || orderMode === 'approach')
    && isUuid(value.id) && value.kind === 'churchy' && exact(value.groupNumber) && value.groupNumber > 0
    && Array.isArray(value.playerIds) && value.playerIds.length === 4 && value.playerIds.every(isUuid)
    && new Set(value.playerIds).size === 4 && Array.isArray(value.specials)
    && value.specials.every(isSpecialSelection)
    && new Set(value.specials.map((entry: { readonly kind: string }) => entry.kind)).size === value.specials.length;
}

/** Version 3 Churchie extras on a score; the retired version 1 and 2 shapes no longer decode. */
export function isChurchieSpecials(value: unknown): value is ChurchieSpecials {
  if (!isRecord(value) || value.version !== 3) return false;
  const record = Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'version'));
  return isChurchieV3HoleRecord(record);
}

/** Full receipts are recomputed against captured round inputs in isRoundScores. */
export function isChurchieResult(value: unknown, game: ChurchieGameDefinition): value is RoundGameResult {
  return isChurchieV3Result(value, game);
}
