import type { GameDraft } from './game-draft';

/** True when the game has a score basis and handicap rule that stay editable after scoring starts. */
export function hasEditableHandicap(draft: GameDraft): boolean {
  switch (draft.kind) {
    case 'nassau':
    case 'match-play':
    case 'nines':
    case 'sixes':
      return true;
    case 'wolf':
      return draft.wolfVersion === 2;
    default:
      return false;
  }
}

/** True when the game has a High/Low Sweep option that stays editable after scoring starts. */
export function hasEditableSweep(draft: GameDraft): boolean {
  return draft.kind === 'sixes' || draft.kind === 'wolf' && draft.wolfVersion === 2;
}

/** True when this game shows rules that can still change after scoring starts. */
export function hasScoredRuleSettings(draft: GameDraft): boolean {
  return hasEditableHandicap(draft) || hasEditableSweep(draft);
}

export function sweepChecked(draft: GameDraft): boolean {
  if (draft.kind === 'sixes') return draft.sixesHighLowSweep === true;
  return draft.wolfHighLowSweep === true;
}

export function withSweep(draft: GameDraft, checked: boolean): GameDraft {
  if (draft.kind === 'sixes') return { ...draft, sixesHighLowSweep: checked };
  return { ...draft, wolfHighLowSweep: checked };
}

/** Strokes off the lowest golfer only applies to net play, so gross falls back to the full handicap rule. */
export function withBasis(draft: GameDraft, basis: 'gross' | 'net'): GameDraft {
  if (basis === 'gross' && draft.handicapRule === 'group-low-v1') return { ...draft, basis, handicapRule: 'full-course-v1' };
  return { ...draft, basis };
}
