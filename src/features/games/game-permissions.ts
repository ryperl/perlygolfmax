import type { RoundScores } from '../../domain/scoring';
import { scorePermissions, supportsDotsSpecials, supportsIndividualDotsPlayerCount, supportsDotsGameRules } from '../../domain/scoring';
import type { RoundGameDefinition } from '../../domain/games';
import { hasEditableMoney, hasEditableSettingsAfterScoring } from '../../domain/game-money';
import { scoredSettingsSupported } from './scored-game-settings';

export function canManageAllRoundGames(round: RoundScores): boolean {
  const permissions = scorePermissions(round);
  return permissions.canManageGames
    && (permissions.role === 'owner' || permissions.role === 'public' && round.quickRound === true);
}

export function canManageRoundGames(round: RoundScores): boolean {
  const permissions = scorePermissions(round);
  return canManageAllRoundGames(round) || permissions.role === 'public' && round.internalGamesSupported === true
    && permissions.canManageInternalGames === true && !round.setupLocked && round.eventStatus !== 'archived';
}

/**
 * Whether this viewer may delete a saved game. Deleting never changes a kept game's rules, so the
 * scored setup lock does not apply; public visitors in organizer-run events keep their narrower
 * scope, which the API ends at the first score.
 */
export function canDeleteGame(round: RoundScores, game: RoundGameDefinition): boolean {
  if (round.eventStatus === 'archived' || round.gameRemoval !== true) return false;
  if (game.kind === 'churchy' && round.churchyEnabled !== true) return false;
  if (canManageAllRoundGames(round)) return true;
  return canManageRoundGames(round) && (game.kind === 'dots' || game.kind === 'wolf' && game.version === 2
    || game.kind === 'churchy');
}

export function canManageGame(round: RoundScores, game: RoundGameDefinition): boolean {
  if (round.eventStatus === 'archived') return false;
  if (game.kind === 'wolf' && game.version === 2 && !round.wolfRulesVersions?.includes(2)) return false;
  if (game.kind === 'wolf' && game.version === 2 && game.highLowSweep === true && round.wolfHighLowSweep !== true) return false;
  if (game.kind === 'dots' && !supportsDotsGameRules(round, game)) return false;
  if (game.kind === 'dots' && game.mode === 'individual' && !supportsIndividualDotsPlayerCount(round, game.playerIds.length)) return false;
  if (game.kind === 'dots' && !supportsDotsSpecials(round, game.specials)) return false;
  if (game.kind === 'dots' && game.sweepRule === 'manual-v1' && round.dotsManualSweep !== true) return false;
  if (game.kind === 'ball-drop' && game.format === 'ball-drop-three-net' && round.ballDropThreeNet !== true) return false;
  if (game.kind === 'churchy' && (round.churchyEnabled !== true || game.version !== 1 && !round.churchyRulesVersions?.includes(game.version))) return false;
  // Money games lock once scoring starts, matching the API's setup lock. Their stake, and where the API
  // supports it their specials and handicap rule, stay editable; a game with none of these cannot be edited.
  if (game.kind === 'dots' || game.kind === 'wolf' || game.kind === 'nassau' || game.kind === 'match-play'
    || game.kind === 'nines' || game.kind === 'sixes') {
    const editable = scoredSettingsSupported(round) ? hasEditableSettingsAfterScoring(game) : hasEditableMoney(game);
    if (round.setupLocked && !editable) return false;
  }
  if (canManageAllRoundGames(round)) return true;
  return canManageRoundGames(round) && (game.kind === 'dots' || game.kind === 'wolf' && game.version === 2
    || game.kind === 'churchy' && round.churchyEnabled === true);
}
