import { defaultChurchieSpecialSelections } from '../../domain/churchie';
import { dotsSpecialCatalog } from '../../domain/dots';
import type { DotsGameDefinition, DotsSpecialKind, DotsSpecialSelection } from '../../domain/dots';
import type { DotPreset } from '../../client/dot-presets';

export const legacyDotsSpecialKinds: readonly DotsSpecialKind[] = dotsSpecialCatalog
  .filter((special) => special.kind !== 'other').map((special) => special.kind);

const dotsCommonId = 'dots-common';

export const builtInDotPresets: readonly DotPreset[] = [
  { id: dotsCommonId, name: 'Dots common', specials: dotsSpecialCatalog
    .map((special) => ({ kind: special.kind, units: special.defaultUnits })) },
  { id: 'churcie-default', name: 'Churchie familiar', specials: defaultChurchieSpecialSelections
    .map((special) => ({ ...special })) },
];

export const dotSpecialModeCompatible = (kind: DotsSpecialKind, mode: DotsGameDefinition['mode'], manualSweep = false): boolean =>
  (kind !== 'sweep' || manualSweep || mode === 'linked') && (kind !== 'assassin' || mode !== 'individual');

const churchieDefaultUnits: ReadonlyMap<DotsSpecialKind, number> = new Map(defaultChurchieSpecialSelections
  .map((special) => [special.kind, special.units]));

/**
 * The units a special starts with when it is switched on: Churchie's familiar units in Churchie, otherwise the
 * catalog default. The value sheet's "Reset to" uses the same number.
 */
export function defaultSpecialUnits(kind: DotsSpecialKind, context: 'dots' | 'churchie'): number {
  if (context === 'churchie') {
    const churchieUnits = churchieDefaultUnits.get(kind);
    if (churchieUnits !== undefined) return churchieUnits;
  }
  return dotsSpecialCatalog.find((special) => special.kind === kind)?.defaultUnits ?? 1;
}

export function dotSpecialLabel(kind: DotsSpecialKind, context: 'dots' | 'churchie'): string {
  return context === 'churchie' && kind === 'dime' ? 'Sticky'
    : dotsSpecialCatalog.find((special) => special.kind === kind)?.label ?? kind;
}

/** What a game's special rules allow, for fitting a preset into it. */
export interface PresetFitRules {
  readonly mode: DotsGameDefinition['mode'];
  readonly supportedKinds: readonly DotsSpecialKind[];
  readonly manualSweep: boolean;
  /** Rotating Dots version 3 with High/Low already adds an automatic High/Low Sweep. */
  readonly highLowSweep: boolean;
}

/** Why a preset's special was left out of a game. */
export type LeftOutReason = 'api' | 'mode' | 'high-low-sweep';

export interface LeftOutSpecial {
  readonly kind: DotsSpecialKind;
  readonly reason: LeftOutReason;
}

/** The specials a preset puts in a game, and the ones the game cannot use. */
export interface PresetFit {
  readonly specials: readonly DotsSpecialSelection[];
  readonly leftOut: readonly LeftOutSpecial[];
}

function leftOutReason(kind: DotsSpecialKind, rules: PresetFitRules): LeftOutReason | null {
  if (!rules.supportedKinds.includes(kind)) return 'api';
  if (!dotSpecialModeCompatible(kind, rules.mode, rules.manualSweep)) return 'mode';
  // A manual Sweep is allowed there, but a preset would repeat the Sweep that High/Low already awards.
  if (kind === 'sweep' && rules.highLowSweep) return 'high-low-sweep';
  return null;
}

/**
 * Fits a preset into a game: every special the game can use is applied as a copy, and the rest are
 * left out and named, so one special the game cannot use never blocks the whole preset.
 */
export function fitPresetSpecials(specials: readonly DotsSpecialSelection[], rules: PresetFitRules): PresetFit {
  const fitted: DotsSpecialSelection[] = [];
  const leftOut: LeftOutSpecial[] = [];
  for (const special of specials) {
    const reason = leftOutReason(special.kind, rules);
    if (reason === null) fitted.push({ ...special });
    else leftOut.push({ kind: special.kind, reason });
  }
  return { specials: fitted, leftOut };
}

/**
 * Select all, and Dots common from an empty list: adds every special the game can use at its starting units, keeps the specials
 * already chosen with their custom units, and names each special it left out and why.
 */
export function fitDotsCommon(
  specials: readonly DotsSpecialSelection[], rules: PresetFitRules, context: 'dots' | 'churchie',
): PresetFit {
  const chosen = new Set(specials.map((special) => special.kind));
  const added: DotsSpecialSelection[] = [];
  const leftOut: LeftOutSpecial[] = [];
  for (const special of dotsSpecialCatalog) {
    if (chosen.has(special.kind)) continue;
    const reason = leftOutReason(special.kind, rules);
    if (reason === null) added.push({ kind: special.kind, units: defaultSpecialUnits(special.kind, context) });
    else leftOut.push({ kind: special.kind, reason });
  }
  return { specials: [...specials.map((special) => ({ ...special })), ...added], leftOut };
}

/**
 * The specials a preset puts in a game, replacing any list there. Dots common follows the game's own starting
 * units, so in Churchie it uses Churchie's.
 */
export function fitPreset(preset: DotPreset, rules: PresetFitRules, context: 'dots' | 'churchie'): PresetFit {
  if (preset.id === dotsCommonId) return fitDotsCommon([], rules, context);
  return fitPresetSpecials(preset.specials, rules);
}

/**
 * The same preset fitted again after the game's rules changed, so a special the old rules left out (Assassin in
 * individual play) comes back. Null when the specials are not exactly a preset: the user's own choices stay.
 */
export function refitPreset(specials: readonly DotsSpecialSelection[], presets: readonly DotPreset[],
  before: PresetFitRules, after: PresetFitRules): readonly DotsSpecialSelection[] | null {
  if (specials.length === 0) return null;
  const preset = presets.find((entry) => sameSpecials(fitPreset(entry, before, 'dots').specials, specials));
  return preset === undefined ? null : fitPreset(preset, after, 'dots').specials;
}

/** The "Dots common" preset: every catalog special at its own default units. */
export function dotsCommonSpecials(): readonly DotsSpecialSelection[] {
  return dotsSpecialCatalog.map((special) => ({ kind: special.kind, units: special.defaultUnits }));
}

const leftOutReasonText: Readonly<Record<LeftOutReason, string>> = {
  api: 'not supported by this API',
  mode: 'not available in this mode',
  'high-low-sweep': 'High/Low already adds Sweep',
};

/** A short note naming the specials a preset left out, or null when it applied in full. */
export function leftOutNote(leftOut: readonly LeftOutSpecial[], context: 'dots' | 'churchie'): string | null {
  if (leftOut.length === 0) return null;
  const named = leftOut.map((entry) => `${dotSpecialLabel(entry.kind, context)} (${leftOutReasonText[entry.reason]})`);
  return `Left out: ${named.join(', ')}.`;
}

/** Whether two lists switch on the same specials with the same units, in any order. */
export function sameSpecials(first: readonly DotsSpecialSelection[], second: readonly DotsSpecialSelection[]): boolean {
  if (first.length !== second.length) return false;
  const units = new Map(first.map((special) => [special.kind, special.units]));
  return second.every((special) => units.get(special.kind) === special.units);
}
