import { describe, expect, it } from 'vitest';
import type { EventSetupInput, RoundSetupInput } from '../../domain/setup';
import { nextSetupStep, placesNeedingGroup, setupStepSummary } from './setup-steps';

function round(id: string, groups: RoundSetupInput['groups']): RoundSetupInput {
  return { id, name: `Fictional ${id}`, courseId: 'course', courseVersionId: 'version', teeProfileId: 1, groups };
}

function draft(playerIds: readonly string[], rounds: readonly RoundSetupInput[]): EventSetupInput {
  return { name: 'Fictional event', location: '', playerIds, rounds };
}

describe('setup steps', () => {
  it('names the next step and stops after Games', () => {
    expect(nextSetupStep('event')).toEqual({ step: 'players', label: 'Players' });
    expect(nextSetupStep('players')).toEqual({ step: 'groups', label: 'Groups' });
    expect(nextSetupStep('groups')).toEqual({ step: 'games', label: 'Games' });
    expect(nextSetupStep('games')).toBeNull();
  });

  it('counts each round separately when golfers still need a group', () => {
    const rounds = [
      round('one', [{ number: 1, playerIds: ['a', 'b'] }]),
      round('two', [{ number: 1, playerIds: ['a'] }]),
    ];
    expect(placesNeedingGroup(draft(['a', 'b', 'c'], rounds))).toBe(3);
  });

  it('summarizes rounds, selected players and grouping progress', () => {
    const grouped = draft(['a'], [round('one', [{ number: 1, playerIds: ['a'] }])]);
    expect(setupStepSummary('event', grouped)).toBe('1 round');
    expect(setupStepSummary('event', draft([], []))).toBe('0 rounds');
    expect(setupStepSummary('players', grouped)).toBe('1 selected');
    expect(setupStepSummary('groups', grouped)).toBe('All grouped');
    expect(setupStepSummary('groups', draft(['a', 'b'], grouped.rounds))).toBe('1 need a group');
    expect(setupStepSummary('groups', draft([], []))).toBe('No players yet');
    expect(setupStepSummary('games', draft([], []))).toBe('Optional');
  });
});
