import type { RoundGameDefinition } from './games.js';
import type { RoundGroup } from './setup.js';
import type { Scorecard } from './scoring.js';
import { reenabledClaimsConflict } from './dots.js';
import { churchieV3Records } from './churchie-v3.js';
import { dotsRecordsFor } from './game-declarations.js';

/**
 * True when changing a Dots or Churchie version 3 game from `previous` to `next` would switch a saved claim
 * back on into a conflict with another claim on the same golfer's hole. Such a conflict would make the whole
 * game unavailable, so the change has to wait until the claims are repaired. Other games never conflict.
 */
export function specialsChangeRestoresConflict(previous: RoundGameDefinition, next: RoundGameDefinition,
  groups: readonly RoundGroup[], cards: readonly Scorecard[]): boolean {
  if (previous.kind === 'dots' && next.kind === 'dots') {
    return reenabledClaimsConflict(dotsRecordsFor(next, groups, cards), previous, next);
  }
  if (previous.kind === 'churchy' && next.kind === 'churchy' && previous.version === 3 && next.version === 3) {
    return reenabledClaimsConflict(churchieV3Records(next, groups, cards), previous, next);
  }
  return false;
}
