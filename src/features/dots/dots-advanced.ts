import type { DotsSetupDraft } from './DotsSettings';

/** Whether the saved Sweep is the unmarked legacy one, which awards linked High/Low wins. */
export function hasLegacySweep(draft: DotsSetupDraft): boolean {
  return draft.dotsLegacySweep === true && draft.dotsSweepRule !== 'manual-v1';
}

/**
 * Whether a rotating draft keeps version 2 rules while the API offers version 3. Such a game is never
 * converted silently. Without version 3 support, version 2 is simply the current rules.
 */
export function onOlderRotatingRules(draft: DotsSetupDraft, v3Supported: boolean): boolean {
  return v3Supported && draft.dotsMode === 'rotating' && draft.dotsVersion === 2;
}

/** Whether a rotating Dots draft plays net High/Low, so it has a High/Low handicap rule. */
export function playsHighLow(draft: DotsSetupDraft): boolean {
  return draft.dotsMode === 'rotating' && draft.dotsHighLow === true;
}

/** Whether any of the rarely changed Dots options below apply to this draft. */
export function hasDotsAdvancedSettings(draft: DotsSetupDraft, v3Supported: boolean): boolean {
  // The High/Low rule is its own setup step now, so it no longer opens Advanced.
  return onOlderRotatingRules(draft, v3Supported) || hasLegacySweep(draft);
}
