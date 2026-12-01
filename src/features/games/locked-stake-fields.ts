import type { GameDraft } from './game-draft';

export interface StakeField {
  readonly label: string;
  readonly value: string;
  /** Nassau and Match Play need an explicit amount (0 for no money); the other games accept blank. */
  readonly blankMeansPointsOnly: boolean;
  readonly update: (value: string) => GameDraft;
}

/** Nassau keeps front, back and overall stakes in that order; Match Play uses only the overall slot. */
function nassauStakeField(draft: GameDraft, label: string, position: number): StakeField {
  return {
    label,
    value: draft.nassauStakes?.[position] ?? '',
    blankMeansPointsOnly: false,
    update: (value) => ({
      ...draft,
      nassauStakes: [0, 1, 2].map((index) => index === position ? value : draft.nassauStakes?.[index] ?? ''),
    }),
  };
}

function singleStakeField(draft: GameDraft, label: string): StakeField {
  return {
    label,
    value: draft.stake ?? '',
    blankMeansPointsOnly: true,
    update: (value) => ({ ...draft, stake: value }),
  };
}

/** The stake inputs that stay editable for this game once scoring has started. */
export function lockedStakeFields(draft: GameDraft): readonly StakeField[] {
  switch (draft.kind) {
    case 'nassau':
      return [
        nassauStakeField(draft, 'Front stake per side', 0),
        nassauStakeField(draft, 'Back stake per side', 1),
        nassauStakeField(draft, 'Overall stake per side', 2),
      ];
    case 'match-play':
      return [nassauStakeField(draft, 'Match stake per side', 2)];
    case 'wolf':
      return draft.wolfVersion === 2 ? [singleStakeField(draft, 'Stake per dot difference')] : [];
    case 'dots':
      return draft.dotsMode === 'linked' ? [] : [singleStakeField(draft, 'Stake per dot difference')];
    case 'nines':
    case 'sixes':
      return [singleStakeField(draft, 'Stake per point')];
    default:
      return [];
  }
}
