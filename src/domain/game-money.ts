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

/**
 * `sameGameDefinitions` skips two scoring rules: Wolf's High/Low Sweep and the Dots Sweep rule.
 * Both change earned points, so a scored game must keep them exactly as saved.
 */
function sameSweepRules(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  const previousWolfSweep = previous.kind === 'wolf' ? previous.highLowSweep === true : undefined;
  const nextWolfSweep = next.kind === 'wolf' ? next.highLowSweep === true : undefined;
  const previousDotsSweep = previous.kind === 'dots' ? previous.sweepRule ?? null : undefined;
  const nextDotsSweep = next.kind === 'dots' ? next.sweepRule ?? null : undefined;
  return previousWolfSweep === nextWolfSweep && previousDotsSweep === nextDotsSweep;
}

/**
 * True when `next` is the same game as `previous` apart from its money settings (or identical).
 * Golfers, sides, order, specials, handicap and Sweep rules must all match.
 */
export function changesOnlyMoney(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  return sameGameDefinitions([withMoneyFrom(next, previous)], [previous]) && sameSweepRules(previous, next);
}
