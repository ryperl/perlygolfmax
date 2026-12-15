import { useState } from 'react';
import type { DotPreset } from '../../client/dot-presets';
import type { DotsSpecialSelection } from '../../domain/dots';
import type { PresetFitRules } from './dot-preset-options';
import { builtInDotPresets, fitPreset, sameSpecials } from './dot-preset-options';

/** The preset a new Dots game follows, and the specials this form last put in the game. */
interface Followed {
  readonly preset: DotPreset | null;
  readonly specials: readonly DotsSpecialSelection[];
}

/** The preset a new game's form follows, and the ways the form tells it what changed. */
export interface FollowedPreset {
  /** The preset to fit again when the game's rules change, or null once the specials were changed by hand. */
  readonly preset: DotPreset | null;
  /** The specials now come from this preset. */
  readonly follow: (preset: DotPreset, specials: readonly DotsSpecialSelection[]) => void;
  /** The specials were changed by hand or by a rule change, so no preset is followed any more. */
  readonly stop: (specials: readonly DotsSpecialSelection[]) => void;
}

/**
 * The built-in preset specials set from outside this form match, such as a new game's Dots common or a template.
 * Saved games and empty lists follow nothing. Account and device presets are never guessed: two of them can hold
 * the same specials under one game's rules and differ under another's.
 */
function builtInMatch(specials: readonly DotsSpecialSelection[], rules: PresetFitRules, existing: boolean): Followed {
  if (existing || specials.length === 0) return { preset: null, specials };
  const preset = builtInDotPresets.find((entry) => sameSpecials(fitPreset(entry, rules, 'dots').specials, specials));
  return { preset: preset ?? null, specials };
}

/**
 * Tracks which preset a new Dots game's specials came from, so a mode change can fit that same preset again.
 * Any change by hand, Undo included, stops following, even when the result happens to match a preset.
 */
export function useFollowedPreset(specials: readonly DotsSpecialSelection[], rules: PresetFitRules,
  existing: boolean): FollowedPreset {
  const [followed, setFollowed] = useState<Followed>(() => builtInMatch(specials, rules, existing));
  // Specials this form did not set (a template picked above it) start the tracking again.
  let current = followed;
  if (!sameSpecials(followed.specials, specials)) {
    current = builtInMatch(specials, rules, existing);
    setFollowed(current);
  }
  return {
    preset: current.preset,
    follow: (preset, next) => { setFollowed({ preset, specials: next }); },
    stop: (next) => { setFollowed({ preset: null, specials: next }); },
  };
}
