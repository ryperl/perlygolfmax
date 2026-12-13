import { describe, expect, it } from 'vitest';
import { newGameDraft } from './game-draft';
import { hasScoredRuleSettings, withSweep } from './scored-rule-fields';

describe('rules a scored money game can still change', () => {
  it('offers them for money games with a handicap or Sweep rule, never for legacy Wolf or Stableford', () => {
    expect(hasScoredRuleSettings({ ...newGameDraft(), kind: 'nassau' })).toBe(true);
    expect(hasScoredRuleSettings({ ...newGameDraft(), kind: 'wolf', wolfVersion: 2 })).toBe(true);
    expect(hasScoredRuleSettings({ ...newGameDraft(), kind: 'wolf', wolfVersion: 1 })).toBe(false);
    expect(hasScoredRuleSettings(newGameDraft())).toBe(false);
  });

  it('sets the Sweep option of the game being edited', () => {
    expect(withSweep({ ...newGameDraft(), kind: 'sixes' }, true).sixesHighLowSweep).toBe(true);
    expect(withSweep({ ...newGameDraft(), kind: 'wolf', wolfVersion: 2 }, true).wolfHighLowSweep).toBe(true);
  });
});
