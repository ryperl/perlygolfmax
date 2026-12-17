import type { RoundGameDefinition } from '../../domain/games';
import { changeAllowedAfterScoring, changesEarnedWolfOrder, changesHandicap, changesMatchSides, changesSixesOrder,
  identicalGameDefinitions, withMoneyFrom } from '../../domain/game-money';
import { withWolfRotation, wolfOrder } from '../../domain/wolf';
import type { WolfGameDefinition, WolfOrderReceipt } from '../../domain/wolf';
import { currentSixesOrder, withSixesOrder } from '../../domain/sixes';
import type { SixesRoundInput } from '../../domain/sixes';
import { changesRotationOrder, currentRotationOrder, hasRotationOrder, withRotationOrder } from '../../domain/rotation-order';
import { hasCurrentNassauPress, withNassauSidesVersion } from '../../domain/nassau';
import type { RoundScores } from '../../domain/scoring';
import { nassauRecordsFor, wolfRecordsFor } from '../../domain/game-declarations';
import { specialsChangeRestoresConflict } from '../../domain/scored-claims';
import type { DotRoundInput } from '../../domain/dot-context';

/**
 * True when every given round's API advertises that specials, Sweep rules and handicap rules of a money
 * game may change after scoring starts. Without it only the money can change, as before.
 */
export function scoredSettingsSupported(...rounds: readonly Pick<RoundScores, 'scoredGameSettings'>[]): boolean {
  return rounds.every((round) => round.scoredGameSettings === true);
}

/** Which settings the API lets a money game change after scoring starts, beyond its money. */
export interface ScoredEditSupport {
  /** Specials, Sweep rules and handicap rules. Without it only the money can change, as before. */
  readonly settings: boolean;
  /** Nassau and Match Play sides. */
  readonly sides: boolean;
  /** The earned Wolf order. */
  readonly wolfOrder: boolean;
  /** The Sixes and 3s P1-P4 order. */
  readonly sixesOrder: boolean;
  /** The rotating Dots and Churchie version 3 P1-P4 order. */
  readonly rotationOrder: boolean;
}

type ScoredCapabilities = Pick<RoundScores,
  'scoredGameSettings' | 'scoredGameSides' | 'scoredWolfOrder' | 'scoredSixesOrder' | 'scoredRotationOrder'>;

/** What every given round's API advertises it lets a scored money game change. */
export function scoredEditSupport(...rounds: readonly ScoredCapabilities[]): ScoredEditSupport {
  return {
    settings: rounds.every((round) => round.scoredGameSettings === true),
    sides: rounds.every((round) => round.scoredGameSides === true),
    wolfOrder: rounds.every((round) => round.scoredWolfOrder === true),
    sixesOrder: rounds.every((round) => round.scoredSixesOrder === true),
    rotationOrder: rounds.every((round) => round.scoredRotationOrder === true),
  };
}

/**
 * True when `next` may replace `previous` once scoring has started: always the money, and whatever else the
 * API supports changing (see `ScoredEditSupport`).
 */
export function allowedAfterScoring(previous: RoundGameDefinition, next: RoundGameDefinition, support: ScoredEditSupport): boolean {
  if (!support.sides && changesMatchSides(previous, next)) return false;
  if (!support.wolfOrder && changesEarnedWolfOrder(previous, next)) return false;
  if (!support.sixesOrder && changesSixesOrder(previous, next)) return false;
  if (!support.rotationOrder && changesRotationOrder(previous, next)) return false;
  if (support.settings) return changeAllowedAfterScoring(previous, next);
  return identicalGameDefinitions(previous, withMoneyFrom(next, previous));
}

/**
 * Returns a Nassau or Match Play game with the sides version the API expects after `previous`: kept, or one
 * higher when the sides change after scoring. A draft never carries the version, so it is copied here.
 */
export function withSavedSidesVersion(previous: RoundGameDefinition | undefined, next: RoundGameDefinition,
  scoringStarted: boolean): RoundGameDefinition {
  if (next.kind !== 'nassau' && next.kind !== 'match-play') return next;
  if (previous?.kind !== 'nassau' && previous?.kind !== 'match-play') return next;
  return withNassauSidesVersion(previous, next, scoringStarted);
}

/** The order-related settings that can change after scoring, as words for the scorer. */
function changeableOrders(support: Pick<ScoredEditSupport, 'sides' | 'wolfOrder' | 'sixesOrder' | 'rotationOrder'>): readonly string[] {
  const parts: string[] = [];
  if (support.sides) parts.push('Nassau and Match Play sides');
  if (support.wolfOrder) parts.push('the earned Wolf order');
  if (support.sixesOrder) parts.push('the Sixes and 3s order');
  if (support.rotationOrder) parts.push('the rotating Dots and Churchie order');
  return parts;
}

/** The short note under a scored round's games, saying what can still change. */
export function scoredGamesHint(round: ScoredCapabilities): string {
  const support = scoredEditSupport(round);
  if (!support.settings) return 'Setup locked by saved scoring; stakes can still change.';
  const orders = changeableOrders(support);
  if (orders.length === 0) {
    return 'Golfers, sides and order are locked by saved scoring; stakes, specials and handicap rules can still change.';
  }
  return `Golfers are locked by saved scoring; ${[...orders, 'stakes, specials and handicap rules'].join(', ')} can still change.`;
}

/** The round details a partner order is read from. */
type OrderRoundDetails = Pick<RoundScores, 'layout' | 'groups' | 'cards' | 'playerTees'>;

/**
 * The Wolf rotation in use now, with the server's late-recovery mark: the saved player order, or the order chosen
 * on the group's first tee. Null while a first-tee order is still to be chosen.
 */
export function currentWolfOrder(game: WolfGameDefinition, round: OrderRoundDetails): WolfOrderReceipt | null {
  const records = wolfRecordsFor(game, round.groups, round.cards);
  return wolfOrder(game, { layout: round.layout, groups: round.groups }, records);
}

/**
 * The partner order an earned Wolf or Sixes game uses now: its saved order, or the one chosen on the group's
 * first hole. Null while that is still to be chosen, and for other games.
 */
export function currentPartnerOrder(game: RoundGameDefinition, round: OrderRoundDetails): readonly string[] | null {
  if (game.kind === 'wolf') {
    const records = wolfRecordsFor(game, round.groups, round.cards);
    return wolfOrder(game, { layout: round.layout, groups: round.groups }, records)?.playerIds ?? null;
  }
  if (game.kind === 'sixes') return currentSixesOrder(game, sixesRound(round));
  if (hasRotationOrder(game)) return currentRotationOrder(game, dotRound(round));
  return null;
}

function dotRound(round: OrderRoundDetails): DotRoundInput {
  return { layout: round.layout, groups: round.groups, cards: round.cards,
    playerLayouts: round.playerTees?.map((entry) => ({ playerId: entry.playerId, layout: entry.profile.holes })) ?? [] };
}

function sixesRound(round: OrderRoundDetails): SixesRoundInput {
  return { layoutNumbers: round.layout.map((hole) => hole.number), groups: round.groups, cards: round.cards };
}

/** True for an earned Wolf or Sixes game whose order can change after scoring. */
function hasChangeableOrder(game: RoundGameDefinition | undefined): boolean {
  return game?.kind === 'sixes' || game?.kind === 'wolf' && game.version === 2 || hasRotationOrder(game);
}

/** True for a scored earned Wolf or Sixes game whose order is still to be chosen on the first hole, so it cannot change. */
export function scoredOrderPending(game: RoundGameDefinition | undefined,
  round: OrderRoundDetails & Pick<RoundScores, 'setupLocked'>): boolean {
  if (!round.setupLocked || !game || !hasChangeableOrder(game)) return false;
  return currentPartnerOrder(game, round) === null;
}

/**
 * Returns an earned Wolf or Sixes game ready to save after `previous`, where its golfers are listed in the order
 * the scorer chose. A draft never carries the order history, so it is added here (see `chosenOrder`).
 */
export function withSavedOrder(previous: RoundGameDefinition | undefined, next: RoundGameDefinition,
  round: OrderRoundDetails, scoringStarted: boolean): RoundGameDefinition {
  if (next.kind === 'wolf' && previous?.kind === 'wolf' && next.version === 2) {
    const records = wolfRecordsFor(previous, round.groups, round.cards);
    return withWolfRotation(previous, next, { layout: round.layout, groups: round.groups }, records, scoringStarted);
  }
  if (next.kind === 'sixes' && previous?.kind === 'sixes') return withSixesOrder(previous, next, sixesRound(round), scoringStarted);
  if (hasRotationOrder(next) && hasRotationOrder(previous) && previous.kind === next.kind) {
    return withRotationOrder(previous, next, dotRound(round), scoringStarted);
  }
  return next;
}

/** Explains what saved scoring still allows, for a draft that changes something locked. */
export function lockedAfterScoringMessage(support: ScoredEditSupport): string {
  const games = 'Dots, Nassau, Match Play, Wolf, Nines, Sixes and 3s';
  const orders = changeableOrders(support);
  if (support.settings && orders.length > 0) {
    const changeable = [...orders, 'stakes, specials and handicap rules'].join(', ');
    return `Saved scoring locks the golfers, format and playing group of ${games}. `
      + `${changeable.charAt(0).toUpperCase()}${changeable.slice(1)} can still change. Your draft is retained.`;
  }
  if (support.settings) {
    return `Saved scoring locks the golfers, sides and order of ${games}. `
      + 'Stakes, specials and handicap rules can still change. Your draft is retained.';
  }
  return `Saved scoring locks the golfers, sides and rules of ${games}. Only the money can change. Your draft is retained.`;
}

/**
 * True when a Nassau or Match Play game has a saved manual press on its current sides, which was proved under
 * its handicap rule. Presses saved for earlier sides are no longer counted, so they lock nothing.
 */
function hasManualPress(game: RoundGameDefinition, round: Pick<RoundScores, 'groups' | 'cards'>): boolean {
  if (game.kind !== 'nassau' && game.kind !== 'match-play') return false;
  return hasCurrentNassauPress(game, nassauRecordsFor(game, round.groups, round.cards));
}

/**
 * Explains why the saved scores block an otherwise allowed change, or null when they do not. The API refuses
 * the same cases; checking here gives the scorer a message they can act on.
 */
export function scoredChangeProblem(previous: RoundGameDefinition, next: RoundGameDefinition,
  round: Pick<RoundScores, 'groups' | 'cards' | 'layout' | 'playerTees'>): string | null {
  // The new sides decide which presses still count, so `next` is checked, not `previous`.
  if (changesHandicap(previous, next) && hasManualPress(next, round)) {
    return 'This game has a manual press, which keeps its score basis and handicap rule. Your draft is retained.';
  }
  const dotRound: DotRoundInput = { layout: round.layout, groups: round.groups, cards: round.cards,
    playerLayouts: round.playerTees?.map((entry) => ({ playerId: entry.playerId, layout: entry.profile.holes })) ?? [] };
  if (specialsChangeRestoresConflict(previous, next, dotRound)) {
    return 'Switching this special back on would conflict with another special saved for the same golfer and hole. '
      + 'Correct those holes in score entry first. Your draft is retained.';
  }
  return null;
}

/**
 * True when two game lists hold the same games with the same settings, Sweep rules included. Sweep rules can
 * now be the only change in a save, so an acknowledgement must confirm them too.
 */
export function identicalGameLists(left: readonly RoundGameDefinition[], right: readonly RoundGameDefinition[]): boolean {
  return left.length === right.length && left.every((game, index) => {
    const other = right[index];
    return other !== undefined && identicalGameDefinitions(game, other);
  });
}
