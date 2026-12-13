import { defaultChurchieSpecialSelections } from '../../domain/churchie';
import { dotsSpecialCatalog } from '../../domain/dots';
import type { DotsGameDefinition, DotsSpecialKind, DotsSpecialSelection } from '../../domain/dots';
import type { DotPreset } from '../../client/dot-presets';

export const legacyDotsSpecialKinds: readonly DotsSpecialKind[] = dotsSpecialCatalog
  .filter((special) => special.kind !== 'other').map((special) => special.kind);

export const builtInDotPresets: readonly DotPreset[] = [
  { id: 'dots-common', name: 'Dots common', specials: dotsSpecialCatalog
    .map((special) => ({ kind: special.kind, units: special.defaultUnits })) },
  { id: 'churcie-default', name: 'Churchie familiar', specials: defaultChurchieSpecialSelections
    .map((special) => ({ ...special })) },
];

export const dotSpecialModeCompatible = (kind: DotsSpecialKind, mode: DotsGameDefinition['mode'], manualSweep = false): boolean =>
  (kind !== 'sweep' || manualSweep || mode === 'linked') && (kind !== 'assassin' || mode !== 'individual');

export function allDotSelections(
  specials: readonly DotsSpecialSelection[], mode: DotsGameDefinition['mode'], supportedKinds: readonly DotsSpecialKind[],
  context: 'dots' | 'churchie', manualSweep = false,
): readonly DotsSpecialSelection[] {
  const defaults = context === 'churchie' ? new Map(defaultChurchieSpecialSelections.map((special) => [special.kind, special.units])) : undefined;
  return [...specials.map((special) => ({ ...special })), ...dotsSpecialCatalog.filter((special) =>
    supportedKinds.includes(special.kind) && dotSpecialModeCompatible(special.kind, mode, manualSweep)
      && !specials.some((entry) => entry.kind === special.kind)).map((special) => ({
    kind: special.kind, units: defaults?.get(special.kind) ?? special.defaultUnits,
  }))];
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
