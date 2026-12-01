import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition } from '../../domain/dots';
import { allowedAfterScoring, lockedAfterScoringMessage, scoredSettingsSupported } from './scored-game-settings';

const dots: DotsGameDefinition = { id: '00000000-0000-4000-8000-000000039000', name: 'Fictional Dots', kind: 'dots', version: 1,
  groupNumber: 1, playerIds: ['00000000-0000-4000-8000-000000039001'], mode: 'individual', stakeMinor: null,
  specials: [{ kind: 'other', units: 1 }] };

describe('what a scored game may still change', () => {
  it('needs every round to advertise settings after scoring', () => {
    expect(scoredSettingsSupported({ scoredGameSettings: true }, { scoredGameSettings: true })).toBe(true);
    expect(scoredSettingsSupported({ scoredGameSettings: true }, {})).toBe(false);
  });

  it('allows specials only when the API supports it, and the stake either way', () => {
    const otherSpecials = { ...dots, specials: [{ kind: 'other' as const, units: 2 }] };
    expect(allowedAfterScoring(dots, otherSpecials, true)).toBe(true);
    expect(allowedAfterScoring(dots, otherSpecials, false)).toBe(false);
    expect(allowedAfterScoring(dots, { ...dots, stakeMinor: 50 }, false)).toBe(true);
  });

  it('never allows different golfers', () => {
    expect(allowedAfterScoring(dots, { ...dots, playerIds: ['00000000-0000-4000-8000-000000039002'] }, true)).toBe(false);
  });

  it('says what can still change', () => {
    expect(lockedAfterScoringMessage(true)).toMatch(/specials and handicap rules can still change/);
    expect(lockedAfterScoringMessage(false)).toMatch(/Only the money can change/);
  });
});
