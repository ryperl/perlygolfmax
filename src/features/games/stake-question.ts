import type { RoundGroup } from '../../domain/setup';
import { dotsStakeApplies } from '../dots';
import type { GameDraft } from './game-draft';

/**
 * Whether this game asks for a stake in setup. Stableford, Skins, Ball Drop and Stroke Play pay through
 * the event purse, legacy Wolf has no dollar settlement, and linked or solo Dots has no stake of its own.
 */
export function hasStakeQuestion(draft: GameDraft, groups: readonly RoundGroup[]): boolean {
  switch (draft.kind) {
    case 'nassau':
    case 'match-play':
    case 'churchy':
    case 'nines':
    case 'sixes':
      return true;
    case 'wolf':
      return draft.wolfVersion === 2;
    case 'dots':
      return dotsStakeApplies(draft, groups);
    default:
      return false;
  }
}
