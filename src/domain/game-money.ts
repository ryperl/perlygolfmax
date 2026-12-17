import type { RoundGameDefinition } from './games.js';
import type { DotsGameDefinition } from './dots.js';
import { isNassauLinkedDots, nassauDotPriceSetting } from './dots.js';
import type { GameHandicapRule } from './game-handicaps.js';
import type { PressMatchGameDefinition } from './nassau.js';
import { sameNassauSides } from './nassau.js';
import { changesOrder } from './order-history.js';
import { sameGameDefinitions } from './games.js';

/**
 * Settings of a money game that may change after a round's first saved score.
 *
 * Results are always recalculated from the saved game setup, so a new stake, rate per dot, handicap
 * rule or set of specials simply applies to every hole already played. A special switched off keeps its
 * saved claims on the cards; they are not counted until it is switched back on. Nassau and Match Play
 * sides may be rearranged within their playing group, and earned Wolf, Sixes, rotating Dots and Churchie
 * version 3 may change their order: hole
 * decisions, presses and Wolf choices that no longer fit are kept for review and no longer counted. Every
 * other game keeps its golfers, partner order, rotation and playing group locked once scoring starts.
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
      // Linked Dots settle at the rate of the game they are linked to, except on a Nassau, which has its own price.
      return game.mode !== 'linked' || isNassauLinkedDots(game);
    default:
      return false;
  }
}

/** True when the game's score basis and net handicap rule can still be changed after scoring starts. */
export function hasEditableHandicapAfterScoring(game: RoundGameDefinition): boolean {
  switch (game.kind) {
    case 'nassau':
    case 'match-play':
    case 'nines':
    case 'sixes':
    case 'churchy':
      return true;
    case 'wolf':
      return game.version === 2;
    default:
      return false;
  }
}

/**
 * True when anything about the game can still be changed after scoring starts: its money, its specials
 * and Sweep rules, or its handicap rule. Legacy Wolf is the only money-game kind with none of these.
 */
export function hasEditableSettingsAfterScoring(game: RoundGameDefinition): boolean {
  return hasEditableMoney(game) || hasEditableHandicapAfterScoring(game) || game.kind === 'dots';
}

/** A Nassau-linked Dots game with its price per dot copied from another; any other linked Dots is unchanged. */
function withNassauDotPriceFrom(game: DotsGameDefinition, source: DotsGameDefinition): DotsGameDefinition {
  const price = nassauDotPriceSetting(source);
  if (game.mode !== 'linked' || price === undefined || !isNassauLinkedDots(game)) return game;
  return { ...game, nassauDotPrice: price };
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
  if (game.kind === 'dots' && source.kind === 'dots' && game.mode === 'linked' && source.mode === 'linked') {
    return withNassauDotPriceFrom(game, source);
  }
  if (game.kind === 'nines' && source.kind === 'nines') return { ...game, stakeMinor: source.stakeMinor };
  if (game.kind === 'sixes' && source.kind === 'sixes') return { ...game, stakeMinor: source.stakeMinor };
  if (game.kind === 'wolf' && source.kind === 'wolf' && game.version === 2 && source.stakeMinor !== undefined) {
    return { ...game, stakeMinor: source.stakeMinor };
  }
  return game;
}

/**
 * The same value every game of a kind gets for a setting that may change after scoring, so a comparison
 * ignores that setting. Optional fields are given a value rather than removed, which keeps each game a
 * complete definition of its own kind.
 */
const neutralHandicapRule: GameHandicapRule = 'full-course-v1';

/** Returns `game` with its score basis and net handicap rule set to the same neutral values for every game. */
function withNeutralHandicap(game: RoundGameDefinition): RoundGameDefinition {
  if (!hasEditableHandicapAfterScoring(game)) return game;
  // Churchie always plays net, so only its handicap rule can differ.
  if (game.kind === 'churchy') return { ...game, handicapRule: neutralHandicapRule };
  if (game.kind === 'nassau' || game.kind === 'match-play') return { ...game, basis: 'net', handicapRule: neutralHandicapRule };
  if (game.kind === 'nines' || game.kind === 'sixes' || game.kind === 'wolf') {
    return { ...game, basis: 'net', handicapRule: neutralHandicapRule };
  }
  return game;
}

/** Returns a Dots game with its High/Low handicap rule neutral; turning High/Low on or off stays a setup change. */
function withNeutralDotsHighLow(game: DotsGameDefinition): DotsGameDefinition {
  if (game.version === 3 && game.highLow) return { ...game, highLow: { version: 2 as const, handicapRule: neutralHandicapRule } };
  if (game.version === 2 && game.highLow) return { ...game, highLow: { version: 1 as const, handicapRule: neutralHandicapRule } };
  return game;
}

/** Returns `game` with its specials and Sweep rules set to the same neutral values for every game. */
function withNeutralSpecials(game: RoundGameDefinition): RoundGameDefinition {
  if (game.kind === 'dots') return { ...withNeutralDotsHighLow(game), specials: [], sweepRule: 'manual-v1' as const };
  if (game.kind === 'churchy') return { ...game, specials: [] };
  if (game.kind === 'wolf' && game.version === 2) return { ...game, highLowSweep: true as const };
  if (game.kind === 'sixes') return { ...game, highLowSweep: true };
  return game;
}

/**
 * Returns a Nassau or Match Play game with no sides and a neutral sides version. The golfers on each side may
 * change after scoring; the API still checks that they come from the game's playing group and that the sides
 * version went up.
 */
function withNeutralSides(game: RoundGameDefinition): RoundGameDefinition {
  if (game.kind === 'nassau' || game.kind === 'match-play') return { ...game, sides: [], sidesVersion: 1 };
  return game;
}

/**
 * Returns an earned Wolf game with its golfers in a neutral order and no order history. Its Wolf order may
 * change after scoring; the foursome may not. The API checks the order history separately.
 */
function withNeutralWolfOrder(game: RoundGameDefinition): RoundGameDefinition {
  if (game.kind !== 'wolf' || game.version !== 2) return game;
  return { ...game, playerIds: [...game.playerIds].sort(), earlierOrders: [] };
}

/** Returns a Sixes game with its golfers in a neutral order and no order history; the foursome stays locked. */
function withNeutralSixesOrder(game: RoundGameDefinition): RoundGameDefinition {
  if (game.kind !== 'sixes') return game;
  return { ...game, playerIds: [...game.playerIds].sort(), earlierOrders: [] };
}

/**
 * Returns a rotating Dots or Churchie version 3 game with its golfers in a neutral order and no order history;
 * the foursome stays locked. Other Dots modes and older Churchie versions keep their order locked.
 */
function withNeutralRotationOrder(game: RoundGameDefinition): RoundGameDefinition {
  if (game.kind === 'dots' && game.mode === 'rotating') return { ...game, playerIds: [...game.playerIds].sort(), earlierOrders: [] };
  if (game.kind === 'churchy') return { ...game, playerIds: [...game.playerIds].sort(), earlierOrders: [] };
  return game;
}

/** The game with every setting that may change after scoring made neutral, leaving only what stays locked. */
function lockedOnceScored(game: RoundGameDefinition): RoundGameDefinition {
  const neutralOrders = withNeutralRotationOrder(withNeutralSixesOrder(withNeutralWolfOrder(game)));
  return withNeutralSides(withNeutralSpecials(withNeutralHandicap(neutralOrders)));
}

/**
 * `sameGameDefinitions` skips two scoring rules: Wolf's High/Low Sweep and the Dots Sweep rule. Both
 * change earned points, so a comparison of whole definitions has to check them as well.
 */
function sameSweepRules(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  const previousWolfSweep = previous.kind === 'wolf' ? previous.highLowSweep === true : undefined;
  const nextWolfSweep = next.kind === 'wolf' ? next.highLowSweep === true : undefined;
  const previousDotsSweep = previous.kind === 'dots' ? previous.sweepRule ?? null : undefined;
  const nextDotsSweep = next.kind === 'dots' ? next.sweepRule ?? null : undefined;
  return previousWolfSweep === nextWolfSweep && previousDotsSweep === nextDotsSweep;
}

/** True when two definitions are the same game with the same settings, Sweep rules included. */
export function identicalGameDefinitions(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  return sameGameDefinitions([next], [previous]) && sameSweepRules(previous, next);
}

/**
 * True when `next` may replace `previous` after scoring starts: it is the same game, and only settings
 * allowed after scoring differ (money, specials and Sweep rules, score basis and handicap rule, and
 * Nassau and Match Play sides). Other golfers, partner order, rotation and playing group must all match.
 */
export function changeAllowedAfterScoring(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  return identicalGameDefinitions(lockedOnceScored(previous), lockedOnceScored(withMoneyFrom(next, previous)));
}

/** True when the score basis or net handicap rule differs between two versions of a game. */
export function changesHandicap(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  const previousRule = 'handicapRule' in previous ? previous.handicapRule : undefined;
  const nextRule = 'handicapRule' in next ? next.handicapRule : undefined;
  return previous.basis !== next.basis || previousRule !== nextRule;
}

/** True when a Nassau or Match Play game puts different golfers on its sides, or orders them differently. */
export function changesMatchSides(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  if (!isPressMatch(previous) || !isPressMatch(next)) return false;
  return !sameNassauSides(previous, next);
}

function isPressMatch(game: RoundGameDefinition): game is PressMatchGameDefinition {
  return game.kind === 'nassau' || game.kind === 'match-play';
}

/** True when an earned Wolf game changes its Wolf order: new order history, or golfers listed in a new order. */
export function changesEarnedWolfOrder(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  if (previous.kind !== 'wolf' || next.kind !== 'wolf') return false;
  return changesOrder(previous, next);
}

/** True when a Sixes game changes its P1-P4 order: new order history, or golfers listed in a new order. */
export function changesSixesOrder(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  if (previous.kind !== 'sixes' || next.kind !== 'sixes') return false;
  return changesOrder(previous, next);
}
