/**
 * Specials can be switched on or off after scoring starts. A special switched off keeps its saved claims
 * on the cards, untouched, and newer clients simply do not count them; switching it back on counts them
 * again.
 *
 * Browsers built before this validate every saved claim against the game's enabled specials and
 * recompute results exactly. A claim for a switched-off special would make them mark the whole game
 * unavailable, disagree with the API and reject the round. Clients that skip such claims ask with
 * `gameSettings=1`; older clients reading a round that holds one get a clear "refresh to update" (426)
 * instead of a broken page. Rounds without such a claim read exactly as before.
 */
import { hasUncountedChurchieClaims } from '../domain/churchie.js';
import type { ChurchieGameDefinition, ChurchieSpecials } from '../domain/churchie.js';
import { hasUncountedDotsClaims } from '../domain/dots.js';
import type { DotsGameDefinition, DotsHoleRecord } from '../domain/dots.js';
import { isChurchieDefinition, isChurchieSpecials } from './churchie.js';
import { isDotsDefinition, isDotsHoleRecord } from './dots.js';
import { isRecord } from './events.js';

export const gameSettingsQuery = 'gameSettings=1';

export const gameSettingsClientUpdateCode = 'GAME_SETTINGS_CLIENT_UPDATE_REQUIRED';

interface ClaimScan {
  /**
   * Every Dots and Churchie definition seen, by game ID. A response can hold more than one: a game-save
   * replay carries its historical change receipt next to the latest round, so no single definition may
   * hide another.
   */
  readonly games: Map<string, (DotsGameDefinition | ChurchieGameDefinition)[]>;
  readonly dotsRecords: DotsHoleRecord[];
  readonly churchieExtras: ChurchieSpecials[];
}

function rememberGame(game: DotsGameDefinition | ChurchieGameDefinition, found: ClaimScan): void {
  found.games.set(game.id, [...found.games.get(game.id) ?? [], game]);
}

function scanHoleScore(value: Record<string, unknown>, found: ClaimScan): void {
  if (Array.isArray(value.dots)) {
    for (const record of value.dots) {
      if (isDotsHoleRecord(record)) found.dotsRecords.push(record);
    }
  }
  if (isChurchieSpecials(value.churchy)) found.churchieExtras.push(value.churchy);
}

function scan(value: unknown, found: ClaimScan): void {
  if (Array.isArray(value)) {
    for (const entry of value) scan(entry, found);
    return;
  }
  if (!isRecord(value)) return;
  if (value.kind === 'dots' && isDotsDefinition(value)) rememberGame(value, found);
  if (value.kind === 'churchy' && isChurchieDefinition(value)) rememberGame(value, found);
  scanHoleScore(value, found);
  for (const entry of Object.values(value)) scan(entry, found);
}

/**
 * Older browsers reject any record holding both Dime and Super Dime, even without its game alongside (a
 * score-history page, say). A newer save can keep a switched-off Dime next to a counted Super Dime.
 */
function holdsDimeAndSuperDime(record: DotsHoleRecord): boolean {
  return record.players.some((player) => (player.counts.dime ?? 0) > 0 && (player.counts['super-dime'] ?? 0) > 0);
}

function dotsRecordUncounted(record: DotsHoleRecord, games: readonly (DotsGameDefinition | ChurchieGameDefinition)[]): boolean {
  return games.some((game) => game.kind === 'dots' && hasUncountedDotsClaims(record, game));
}

function churchieExtrasUncounted(extras: ChurchieSpecials,
  games: readonly (DotsGameDefinition | ChurchieGameDefinition)[]): boolean {
  return games.some((game) => game.kind === 'churchy' && hasUncountedChurchieClaims(extras, game));
}

/**
 * True when a value holds a Dots or Churchie game together with a saved claim for one of its specials
 * that is switched off, or any record with both Dime and Super Dime. Without the game alongside, an older
 * client has nothing else to recount.
 */
export function containsUncountedSpecialClaim(value: unknown): boolean {
  const found: ClaimScan = { games: new Map(), dotsRecords: [], churchieExtras: [] };
  scan(value, found);
  const records = [...found.dotsRecords, ...found.churchieExtras.flatMap((extras) => extras.version === 3 ? [extras] : [])];
  if (records.some(holdsDimeAndSuperDime)) return true;
  if (found.games.size === 0) return false;
  return found.dotsRecords.some((record) => dotsRecordUncounted(record, found.games.get(record.gameId) ?? []))
    || found.churchieExtras.some((extras) => churchieExtrasUncounted(extras, found.games.get(extras.gameId) ?? []));
}
