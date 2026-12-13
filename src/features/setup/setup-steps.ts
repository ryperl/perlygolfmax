import type { EventSetupInput } from '../../domain/setup';

/** The parts of event setup the organizer walks through in order. Every step edits the same draft. */
export type SetupStep = 'event' | 'players' | 'groups' | 'games';

export interface SetupStepChoice {
  readonly step: SetupStep;
  readonly label: string;
}

export const setupSteps: readonly SetupStepChoice[] = [
  { step: 'event', label: 'Event' },
  { step: 'players', label: 'Players' },
  { step: 'groups', label: 'Groups' },
  { step: 'games', label: 'Games' },
];

/** The step after this one, or null on the last step. */
export function nextSetupStep(step: SetupStep): SetupStepChoice | null {
  const index = setupSteps.findIndex((choice) => choice.step === step);
  return setupSteps[index + 1] ?? null;
}

/** How many golfer places still need a playing group, counted once per round. */
export function placesNeedingGroup(draft: EventSetupInput): number {
  let missing = 0;
  for (const round of draft.rounds) {
    for (const playerId of draft.playerIds) {
      const grouped = round.groups.some((group) => group.playerIds.includes(playerId));
      if (!grouped) missing++;
    }
  }
  return missing;
}

function countLabel(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** The short progress note under each step's name, such as "3 rounds" or "2 need a group". */
export function setupStepSummary(step: SetupStep, draft: EventSetupInput): string {
  if (step === 'event') return countLabel(draft.rounds.length, 'round', 'rounds');
  if (step === 'players') return `${String(draft.playerIds.length)} selected`;
  // Games are saved per round, apart from this draft, and setup can finish without any.
  if (step === 'games') return 'Optional';
  const missing = placesNeedingGroup(draft);
  if (missing > 0) return `${String(missing)} need a group`;
  if (draft.playerIds.length === 0) return 'No players yet';
  return 'All grouped';
}
