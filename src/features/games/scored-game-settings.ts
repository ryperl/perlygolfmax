import type { RoundGameDefinition } from '../../domain/games';
import { changeAllowedAfterScoring, changesHandicap, changesMatchSides, identicalGameDefinitions, withMoneyFrom }
  from '../../domain/game-money';
import { hasCurrentNassauPress, withNassauSidesVersion } from '../../domain/nassau';
import type { RoundScores } from '../../domain/scoring';
import { nassauRecordsFor } from '../../domain/game-declarations';
import { specialsChangeRestoresConflict } from '../../domain/scored-claims';
import type { DotRoundInput } from '../../domain/dot-context';

/**
 * True when every given round's API advertises that specials, Sweep rules and handicap rules of a money
 * game may change after scoring starts. Without it only the money can change, as before.
 */
export function scoredSettingsSupported(...rounds: readonly Pick<RoundScores, 'scoredGameSettings'>[]): boolean {
  return rounds.every((round) => round.scoredGameSettings === true);
}

/** True when every given round's API advertises that Nassau and Match Play sides may change after scoring starts. */
export function scoredSidesSupported(...rounds: readonly Pick<RoundScores, 'scoredGameSides'>[]): boolean {
  return rounds.every((round) => round.scoredGameSides === true);
}

/**
 * True when `next` may replace `previous` once scoring has started: always the money; the specials, Sweep
 * rules and handicap rule when the API supports changing them; and Nassau and Match Play sides when it
 * supports that too.
 */
export function allowedAfterScoring(previous: RoundGameDefinition, next: RoundGameDefinition, settingsSupported: boolean,
  sidesSupported = false): boolean {
  if (!sidesSupported && changesMatchSides(previous, next)) return false;
  if (settingsSupported) return changeAllowedAfterScoring(previous, next);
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

/** The short note under a scored round's games, saying what can still change. */
export function scoredGamesHint(round: Pick<RoundScores, 'scoredGameSettings' | 'scoredGameSides'>): string {
  if (round.scoredGameSettings !== true) return 'Setup locked by saved scoring; stakes can still change.';
  if (round.scoredGameSides !== true) {
    return 'Golfers, sides and order are locked by saved scoring; stakes, specials and handicap rules can still change.';
  }
  return 'Golfers and order are locked by saved scoring; Nassau and Match Play sides, stakes, specials and '
    + 'handicap rules can still change.';
}

/** Explains what saved scoring still allows, for a draft that changes something locked. */
export function lockedAfterScoringMessage(settingsSupported: boolean, sidesSupported = false): string {
  const games = 'Dots, Nassau, Match Play, Wolf, Nines, Sixes and 3s';
  if (settingsSupported && sidesSupported) {
    return 'Saved scoring locks the golfers and order of Dots, Wolf, Nines, Sixes and 3s, and the format and '
      + 'playing group of Nassau and Match Play. Sides, stakes, specials and handicap rules can still change. '
      + 'Your draft is retained.';
  }
  if (settingsSupported) {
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
