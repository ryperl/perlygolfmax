import type { RoundGameDefinition } from '../../domain/games';
import { changeAllowedAfterScoring, identicalGameDefinitions, withMoneyFrom } from '../../domain/game-money';
import type { RoundScores } from '../../domain/scoring';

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
