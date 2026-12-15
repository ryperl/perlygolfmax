import { useRef, useState } from 'react';
import type { DotPreset } from '../../client/dot-presets';
import type { DotsSpecialSelection } from '../../domain/dots';
import type { PresetFitRules } from './dot-preset-options';
import { builtInDotPresets, fitPreset, leftOutNote, sameSpecials } from './dot-preset-options';

interface PresetOption {
  /** The select value: `built-in:`, `account:` or `device:` followed by the preset's ID. */
  readonly value: string;
  readonly preset: DotPreset;
}

/** The last preset picked, and what it replaced. It counts only while the specials are still as it left them. */
interface AppliedPreset {
  readonly value: string;
  readonly specials: readonly DotsSpecialSelection[];
  readonly note: string | null;
  /** The game's rules when the pick was made: specials restored under other rules may no longer be allowed. */
  readonly rules: string;
  /** Specials set by hand that the pick replaced, for Undo; null when it replaced nothing of the user's own. */
  readonly replaced: ReplacedSpecials | null;
}

interface ReplacedSpecials {
  readonly specials: readonly DotsSpecialSelection[];
  readonly startedFrom: string | null;
}

interface SpecialsPresetPickerProps {
  readonly specials: readonly DotsSpecialSelection[];
  readonly rules: PresetFitRules;
  readonly context: 'dots' | 'churchie';
  readonly accountPresets: readonly DotPreset[];
  readonly devicePresets: readonly DotPreset[];
  /** Called with the specials, and with the preset when the change is a pick from the list. */
  readonly onChange: (specials: readonly DotsSpecialSelection[], picked?: DotPreset) => void;
}

/** The rules a preset is fitted to, as one comparable value. */
function rulesKey(rules: PresetFitRules): string {
  return [rules.mode, String(rules.manualSweep), String(rules.highLowSweep), ...rules.supportedKinds].join('|');
}

function presetOptions(source: string, presets: readonly DotPreset[]): readonly PresetOption[] {
  return presets.map((preset) => ({ value: `${source}:${preset.id}`, preset }));
}

function PresetOptionGroup({ label, options }: {
  readonly label: string;
  readonly options: readonly PresetOption[];
}) {
  if (options.length === 0) return null;
  return <optgroup label={label}>
    {options.map(({ value, preset }) => <option key={value} value={value}>{preset.name}</option>)}
  </optgroup>;
}

/** What the list reads when the specials match no preset. */
function unmatchedLabel(specials: readonly DotsSpecialSelection[], startedFrom: string | null): string {
  if (specials.length === 0) return 'Choose preset';
  if (startedFrom === null) return 'Custom';
  return `Custom, from ${startedFrom}`;
}

function appliedMessage(applied: AppliedPreset): string {
  const replaced = applied.replaced === null ? null : 'Replaced your own specials.';
  return [replaced, applied.note].filter((part) => part !== null).join(' ');
}

/**
 * The specials preset list. Picking a preset puts its specials in the game at once, and the list always shows
 * the preset the specials match now. Specials set by hand can be put back with Undo until the next change.
 */
export function SpecialsPresetPicker({ specials, rules, context, accountPresets, devicePresets, onChange }:
SpecialsPresetPickerProps) {
  const select = useRef<HTMLSelectElement>(null);
  const [lastApplied, setLastApplied] = useState<AppliedPreset | null>(null);
  // The list value picked last. Unlike Undo it outlives a rule change: Individual can make two presets read the
  // same, and the list must still show the one the game follows.
  const [lastPicked, setLastPicked] = useState<string | null>(null);
  const builtIn = presetOptions('built-in', builtInDotPresets);
  const account = presetOptions('account', accountPresets);
  const device = presetOptions('device', devicePresets);
  const options = [...builtIn, ...account, ...device];

  function matches(option: PresetOption): boolean {
    // With nothing selected, a preset this game cannot use at all would also look like a match.
    if (specials.length === 0) return false;
    return sameSpecials(fitPreset(option.preset, rules, context).specials, specials);
  }
  const appliedStillHolds = lastApplied !== null && lastApplied.rules === rulesKey(rules)
    && sameSpecials(lastApplied.specials, specials);
  const applied = appliedStillHolds ? lastApplied : null;
  // Two presets can hold the same specials, so the one the user picked wins over the first in the list.
  const picked = options.find((option) => option.value === lastPicked);
  const current = picked !== undefined && matches(picked) ? picked : options.find(matches);

  const [startedFrom, setStartedFrom] = useState<string | null>(current?.preset.name ?? null);
  if (current !== undefined && current.preset.name !== startedFrom) setStartedFrom(current.preset.name);

  function replacedSpecials(): ReplacedSpecials | null {
    // Arrow keys in a closed list pick one preset after another; Undo still returns to the user's own specials.
    if (applied !== null && applied.replaced !== null) return applied.replaced;
    if (current !== undefined || specials.length === 0) return null;
    return { specials, startedFrom };
  }
  function pick(value: string) {
    const option = options.find((entry) => entry.value === value);
    if (option === undefined) return;
    const fit = fitPreset(option.preset, rules, context);
    setLastPicked(value);
    setLastApplied({ value, specials: fit.specials, note: leftOutNote(fit.leftOut, context), rules: rulesKey(rules),
      replaced: replacedSpecials() });
    onChange(fit.specials, option.preset);
  }
  function undo(replaced: ReplacedSpecials) {
    setLastApplied(null);
    setLastPicked(null);
    setStartedFrom(replaced.startedFrom);
    onChange(replaced.specials);
    // The Undo button goes away, so keyboard focus moves to the list it belongs to.
    select.current?.focus();
  }

  const message = applied === null ? '' : appliedMessage(applied);
  const replaced = applied?.replaced ?? null;
  return <div className="dot-preset-picker">
    <label>Specials preset<select ref={select} value={current?.value ?? ''}
      onChange={(event) => { pick(event.target.value); }}>
      {current === undefined && <option value="">{unmatchedLabel(specials, startedFrom)}</option>}
      <PresetOptionGroup label="Built-in" options={builtIn} />
      <PresetOptionGroup label="Your templates" options={account} />
      <PresetOptionGroup label="This device" options={device} />
    </select></label>
    {message !== '' && <div className="dot-preset-applied">
      <small role="status">{message}</small>
      {replaced !== null && <button type="button" onClick={() => { undo(replaced); }}>Undo</button>}
    </div>}
  </div>;
}
