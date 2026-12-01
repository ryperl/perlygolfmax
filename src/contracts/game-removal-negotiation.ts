/**
 * A saved game can be deleted from a round, before or after scoring starts. Its records on the
 * scorecards (Nassau presses, Wolf choices and orders, Dots declarations, Sixes orders and Churchie
 * extras, all keyed by the game's ID) stay stored, because raw cards are never rewritten, and newer
 * clients ignore them.
 *
 * Browsers built before this reject a round whose cards hold a Wolf order, a Sixes order or Churchie
 * version 2 or 3 extras for a game that is not configured, so the whole round would fail to load.
 * Clients that understand deleted games ask with `gameRemoval=1`; older clients reading a round with
 * such left-over records get a clear "refresh to update" (426) instead of a broken page. Records of
 * every kind count, not only the three that break, so no left-over record is ever checked by
 * rules written before games could be deleted.
 */
import { isRecord } from './events.js';

export const gameRemovalQuery = 'gameRemoval=1';

export const gameRemovalClientUpdateCode = 'GAME_REMOVAL_CLIENT_UPDATE_REQUIRED';

/** The game definitions of a round value: a plain list (server input) or a saved configuration. */
function configuredGames(games: unknown): readonly unknown[] | null {
  const list: unknown = isRecord(games) && isRecord(games.configuration) ? games.configuration.games : games;
  if (!Array.isArray(list)) return null;
  const entries: readonly unknown[] = list;
  return entries;
}

function recordGameIds(score: Record<string, unknown>): unknown[] {
  const ids: unknown[] = [];
  for (const key of ['nassau', 'dots', 'sixes']) {
    const records = score[key];
    if (!Array.isArray(records)) continue;
    for (const record of records) if (isRecord(record)) ids.push(record.gameId);
  }
  if (Array.isArray(score.wolf)) {
    for (const record of score.wolf) if (isRecord(record) && isRecord(record.choice)) ids.push(record.choice.gameId);
  }
  // Legacy Churchie version 1 extras were always ignored without their game, so only versions 2 and 3 count.
  const churchie = score.churchy;
  if (isRecord(churchie) && (churchie.version === 2 || churchie.version === 3)) ids.push(churchie.gameId);
  return ids;
}

/** True when one round's cards hold a game record whose game is not among its configured games. */
function roundHasOrphanedRecords(games: readonly unknown[], cards: readonly unknown[]): boolean {
  const configured = new Set(games.map((game) => isRecord(game) ? game.id : undefined));
  for (const card of cards) {
    if (!isRecord(card) || !Array.isArray(card.holes)) continue;
    for (const hole of card.holes) {
      if (!isRecord(hole) || !isRecord(hole.score)) continue;
      if (recordGameIds(hole.score).some((id) => !configured.has(id))) return true;
    }
  }
  return false;
}

/**
 * True when a value holds a round whose scorecards keep records of a deleted game. Only values with
 * both the round's games and its cards count; without the games an older client has nothing to
 * check the records against.
 */
export function containsOrphanedGameRecords(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsOrphanedGameRecords);
  if (!isRecord(value)) return false;
  const games = configuredGames(value.games);
  if (games && Array.isArray(value.cards) && roundHasOrphanedRecords(games, value.cards)) return true;
  return Object.values(value).some(containsOrphanedGameRecords);
}
