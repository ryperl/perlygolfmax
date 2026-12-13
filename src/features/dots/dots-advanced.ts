import type { DotsSetupDraft } from './DotsSettings';

/** Whether the saved Sweep is the unmarked legacy one, which awards linked High/Low wins. */
export function hasLegacySweep(draft: DotsSetupDraft): boolean {
  return draft.dotsLegacySweep === true && draft.dotsSweepRule !== 'manual-v1';
}

/** Whether the draft is a saved rotating game on version 2 rules, which are never converted silently. */
export function onRotatingVersion2(draft: DotsSetupDraft): boolean {
  return draft.dotsMode === 'rotating' && draft.dotsVersion === 2;
}

/** Whether a rotating Dots draft plays net High/Low, so it has a High/Low handicap rule. */
export function playsHighLow(draft: DotsSetupDraft): boolean {
  return draft.dotsMode === 'rotating' && draft.dotsHighLow === true;
}

/** Whether any of the rarely changed Dots options below apply to this draft. */
export function hasDotsAdvancedSettings(draft: DotsSetupDraft): boolean {
  return playsHighLow(draft) || onRotatingVersion2(draft) || hasLegacySweep(draft);
}
