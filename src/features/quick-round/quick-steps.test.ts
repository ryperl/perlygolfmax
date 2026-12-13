import { describe, expect, it } from 'vitest';
import type { EventSetupInput } from '../../domain/setup';
import { quickStepSummary, quickSteps } from './quick-steps';

function draft(courseId: string, playerIds: readonly string[]): EventSetupInput {
  return { name: 'Fictional Quick round', location: '', playerIds,
    rounds: [{ id: 'round', name: 'Fictional Quick round', courseId, courseVersionId: '', teeProfileId: 0, groups: [] }] };
}

const unscored = { savedGames: 0, scoringStarted: false };

describe('Quick round steps', () => {
  it('runs Course, Players, Games, then Score', () => {
    expect(quickSteps.map((choice) => choice.label)).toEqual(['Course', 'Players', 'Games', 'Score']);
  });

  it('says whether a course is chosen and how many golfers are selected', () => {
    expect(quickStepSummary('course', draft('', []), unscored)).toBe('Not chosen');
    expect(quickStepSummary('course', draft('course', []), unscored)).toBe('Chosen');
    expect(quickStepSummary('players', draft('course', ['a', 'b']), unscored)).toBe('2 selected');
  });

  it('calls games optional until one is saved, and counts saved games', () => {
    expect(quickStepSummary('games', draft('course', []), unscored)).toBe('Optional');
    expect(quickStepSummary('games', draft('course', []), { ...unscored, savedGames: 1 })).toBe('1 saved');
    expect(quickStepSummary('games', draft('course', []), { ...unscored, savedGames: 3 })).toBe('3 saved');
  });

  it('says whether scoring has started', () => {
    expect(quickStepSummary('score', draft('course', []), unscored)).toBe('Not started');
    expect(quickStepSummary('score', draft('course', []), { ...unscored, scoringStarted: true })).toBe('Started');
  });
});
