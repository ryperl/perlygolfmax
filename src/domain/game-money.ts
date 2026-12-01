import type { RoundGameDefinition } from './games.js';
import { sameGameDefinitions } from './games.js';

/**
 * Money settings that may change after a round's first saved score.
 *
 * Payouts are always recalculated from the saved game setup, so changing a stake or a rate per dot
 * simply reprices every hole already played. Everything else about a money game (golfers, sides,
 * order, specials, handicap rules) stays locked once scoring starts.
 */

/** True when the game has its own money setting that can still be changed after scoring starts. */
export function hasEditableMoney(game: RoundGameDefinition): boolean {
  switch (game.kind) {
    case 'nassau':
    case 'match-play':
    case 'nines':
    case 'sixes':
    case 'churchy':
      return true;
    case 'wolf':
      return game.version === 2;
    case 'dots':
      // Linked Dots settle at the rate of the game they are linked to.
      return game.mode !== 'linked';
    default:
      return false;
  }
}

/** Returns `game` with its money settings copied from `source`, when both are the same kind of game. */
export function withMoneyFrom(game: RoundGameDefinition, source: RoundGameDefinition): RoundGameDefinition {
  if ((game.kind === 'nassau' || game.kind === 'match-play') && source.kind === game.kind) {
    const stakes = {
      ...game.stakes,
      frontMinor: source.stakes.frontMinor,
      backMinor: source.stakes.backMinor,
      overallMinor: source.stakes.overallMinor,
    };
    return { ...game, stakes };
  }
  if (game.kind === 'churchy' && source.kind === 'churchy') {
    return { ...game, amountPerDotMinor: source.amountPerDotMinor };
  }
  if (game.kind === 'dots' && source.kind === 'dots' && game.mode !== 'linked' && source.mode !== 'linked') {
    return { ...game, stakeMinor: source.stakeMinor };
  }
  if (game.kind === 'nines' && source.kind === 'nines') return { ...game, stakeMinor: source.stakeMinor };
  if (game.kind === 'sixes' && source.kind === 'sixes') return { ...game, stakeMinor: source.stakeMinor };
  if (game.kind === 'wolf' && source.kind === 'wolf' && game.version === 2 && source.stakeMinor !== undefined) {
    return { ...game, stakeMinor: source.stakeMinor };
  }
  return game;
}

/** JSON with object keys sorted, so two definitions compare by content regardless of key order. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * True when `next` is the same game as `previous` apart from its money settings (or identical).
 *
 * When the stake is unchanged this is exactly `sameGameDefinitions`, so resaving an unchanged peer
 * game behaves as before. When the stake does change, every other field must match exactly:
 * `sameGameDefinitions` skips some rule fields (such as Wolf High/Low Sweep and the Dots Sweep rule),
 * and a stake edit must never carry a scoring change along with it.
 */
export function changesOnlyMoney(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  const withPreviousMoney = withMoneyFrom(next, previous);
  if (!sameGameDefinitions([withPreviousMoney], [previous])) return false;
  const stakeChanged = !sameGameDefinitions([next], [previous]);
  return !stakeChanged || canonicalJson(withPreviousMoney) === canonicalJson(previous);
}
