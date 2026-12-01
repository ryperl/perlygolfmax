import type { RoundGameDefinition } from '../../domain/games';
import { changeAllowedAfterScoring, changesHandicap, identicalGameDefinitions, withMoneyFrom } from '../../domain/game-money';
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

/**
 * True when `next` may replace `previous` once scoring has started: always the money, and the specials,
 * Sweep rules and handicap rule when the API supports changing them.
 */
export function allowedAfterScoring(previous: RoundGameDefinition, next: RoundGameDefinition, settingsSupported: boolean): boolean {
  if (settingsSupported) return changeAllowedAfterScoring(previous, next);
  return identicalGameDefinitions(previous, withMoneyFrom(next, previous));
}

/** Explains what saved scoring still allows, for a draft that changes something locked. */
export function lockedAfterScoringMessage(settingsSupported: boolean): string {
  const games = 'Dots, Nassau, Match Play, Wolf, Nines, Sixes and 3s';
  if (settingsSupported) {
    return `Saved scoring locks the golfers, sides and order of ${games}. `
      + 'Stakes, specials and handicap rules can still change. Your draft is retained.';
  }
  return `Saved scoring locks the golfers, sides and rules of ${games}. Only the money can change. Your draft is retained.`;
}

/** True when a Nassau or Match Play game has a saved manual press, which was proved under its handicap rule. */
function hasManualPress(game: RoundGameDefinition, round: Pick<RoundScores, 'groups' | 'cards'>): boolean {
  if (game.kind !== 'nassau' && game.kind !== 'match-play') return false;
  return nassauRecordsFor(game, round.groups, round.cards).some((record) => record.presses.length > 0);
}

/**
 * Explains why the saved scores block an otherwise allowed change, or null when they do not. The API refuses
 * the same cases; checking here gives the scorer a message they can act on.
 */
export function scoredChangeProblem(previous: RoundGameDefinition, next: RoundGameDefinition,
  round: Pick<RoundScores, 'groups' | 'cards' | 'layout' | 'playerTees'>): string | null {
  if (changesHandicap(previous, next) && hasManualPress(previous, round)) {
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
