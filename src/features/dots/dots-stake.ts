import type { RoundGroup } from '../../domain/setup';
import type { DotsSetupDraft } from './DotsSettings';

/**
 * Whether a Dots game has a stake of its own. Linked Dots settles at its base game's stake, and solo
 * Dots is stats only, so neither shows a stake field.
 */
export function dotsStakeApplies(draft: DotsSetupDraft, groups: readonly RoundGroup[]): boolean {
  const mode = draft.dotsMode ?? 'individual';
  if (mode === 'linked') return false;
  const group = groups.find((entry) => entry.number === draft.groupNumber);
  const solo = mode === 'individual' && group?.playerIds.length === 1;
  return !solo;
}
