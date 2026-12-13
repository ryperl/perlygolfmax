import type { EventSetupInput } from '../../domain/setup';

/** The Quick round setup steps, in order. Games is optional, and Score leaves setup for score entry. */
export type QuickStep = 'course' | 'players' | 'games' | 'score';

export const quickSteps: readonly { readonly step: QuickStep; readonly label: string }[] = [
  { step: 'course', label: 'Course' },
  { step: 'players', label: 'Players' },
  { step: 'games', label: 'Games' },
  { step: 'score', label: 'Score' },
];

/** What a step's progress note needs to know beyond the setup draft. */
export interface QuickStepState {
  readonly savedGames: number;
  readonly scoringStarted: boolean;
}

/** The short progress note under each Quick round step's name. */
export function quickStepSummary(step: QuickStep, draft: EventSetupInput, state: QuickStepState): string {
  if (step === 'course') return draft.rounds[0]?.courseId ? 'Chosen' : 'Not chosen';
  if (step === 'players') return `${String(draft.playerIds.length)} selected`;
  if (step === 'games') return gamesSummary(state.savedGames);
  if (state.scoringStarted) return 'Started';
  return 'Not started';
}

function gamesSummary(savedGames: number): string {
  if (savedGames === 0) return 'Optional';
  if (savedGames === 1) return '1 saved';
  return `${String(savedGames)} saved`;
}
