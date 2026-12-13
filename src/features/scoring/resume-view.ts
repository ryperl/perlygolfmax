import type { RoundScores } from '../../domain/scoring';
import type { RoundGroup } from '../../domain/setup';
import type { ScoreView } from '../../domain/score-location';
import { savedHole } from './entry-state';

/**
 * True while any golfer in the group has a layout hole with no saved score. Pickups, X7 and DNF count as saved:
 * the golfer finished with that hole, so only a truly unplayed hole keeps the round open.
 */
export function groupHasUnplayedHole(
  round: Pick<RoundScores, 'cards' | 'layout'>,
  group: Pick<RoundGroup, 'playerIds'>,
): boolean {
  for (const playerId of group.playerIds) {
    const card = round.cards.find((item) => item.playerId === playerId);
    if (!card) continue;
    for (const hole of round.layout) {
      if (savedHole(card, hole.number).kind === 'unplayed') return true;
    }
  }
  return false;
}

/**
 * The tab a returning golfer lands on. Someone coming back mid-round wants to score the next hole, so an
 * unfinished group they can score opens on Score even if they last looked at another tab. A finished group, or
 * one they cannot score, keeps the tab they left.
 */
export function resumedView(lastView: ScoreView, canScoreGroup: boolean, groupUnfinished: boolean): ScoreView {
  if (!canScoreGroup) return lastView;
  if (!groupUnfinished) return lastView;
  return 'entry';
}
