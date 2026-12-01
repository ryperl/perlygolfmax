import { describe, expect, it } from 'vitest';
import { newGameDraft } from './game-draft';
import { hasScoredRuleSettings, withBasis, withSweep } from './scored-rule-fields';

describe('rules a scored money game can still change', () => {
  it('offers them for money games with a handicap or Sweep rule, never for legacy Wolf or Stableford', () => {
    expect(hasScoredRuleSettings({ ...newGameDraft(), kind: 'nassau' })).toBe(true);
    expect(hasScoredRuleSettings({ ...newGameDraft(), kind: 'wolf', wolfVersion: 2 })).toBe(true);
    expect(hasScoredRuleSettings({ ...newGameDraft(), kind: 'wolf', wolfVersion: 1 })).toBe(false);
    expect(hasScoredRuleSettings(newGameDraft())).toBe(false);
  });

  it('falls back to the full handicap when strokes-off play turns gross', () => {
    const draft = { ...newGameDraft(), kind: 'nines' as const, basis: 'net' as const, handicapRule: 'group-low-v1' as const };
    expect(withBasis(draft, 'gross')).toMatchObject({ basis: 'gross', handicapRule: 'full-course-v1' });
    expect(withBasis({ ...draft, handicapRule: 'full-course-v1' }, 'gross').handicapRule).toBe('full-course-v1');
  });

  it('sets the Sweep option of the game being edited', () => {
    expect(withSweep({ ...newGameDraft(), kind: 'sixes' }, true).sixesHighLowSweep).toBe(true);
    expect(withSweep({ ...newGameDraft(), kind: 'wolf', wolfVersion: 2 }, true).wolfHighLowSweep).toBe(true);
  });
});
