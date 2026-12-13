import { useId, useState } from 'react';
import type { DotPreset, DotPresetStore } from '../../client/dot-presets';
import { DotPresetStorageError } from '../../client/dot-presets';
import type { DotsGameDefinition, DotsSpecialKind, DotsSpecialSelection } from '../../domain/dots';
import type { PresetFitRules } from './dot-preset-options';
import { builtInDotPresets, fitDotsCommon, fitPresetSpecials, leftOutNote, sameSpecials } from './dot-preset-options';

interface LoadedPresets {
  readonly store: DotPresetStore | undefined;
  readonly entries: readonly DotPreset[];
  readonly error: string | null;
}

const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Device presets could not be read. Retry reading.';
function readPresets(store: DotPresetStore | undefined): LoadedPresets {
  try { return { store, entries: store?.load() ?? [], error: null }; }
  catch (error) { return { store, entries: [], error: errorMessage(error) }; }
}

const dotsCommonId = 'dots-common';

/**
 * The preset the specials match now. Once a value or switch differs from every preset it reads Custom,
 * naming the preset last applied, if any, as the starting point.
 */
function currentPresetLabel(matchingName: string | undefined, appliedFrom: string | null): string {
  if (matchingName !== undefined) return matchingName;
  if (appliedFrom === null) return 'Custom';
  return `Custom, from ${appliedFrom}`;
}

export function DotPresetControls({ specials, mode, supportedKinds, context, onChange, store, manualSweep = false,
  highLowSweep = false }: {
  readonly specials: readonly DotsSpecialSelection[];
  readonly mode: DotsGameDefinition['mode'];
  readonly supportedKinds: readonly DotsSpecialKind[];
  readonly context: 'dots' | 'churchie';
  readonly onChange: (specials: readonly DotsSpecialSelection[]) => void;
  readonly store: DotPresetStore | undefined;
  readonly manualSweep?: boolean;
  /** The game's High/Low already adds an automatic Sweep, so presets leave Sweep out. */
  readonly highLowSweep?: boolean;
}) {
  const [loaded, setLoaded] = useState(() => readPresets(store));
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [writeBlocked, setWriteBlocked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [appliedNote, setAppliedNote] = useState<string | null>(null);
  const id = useId();
  if (loaded.store !== store) setLoaded(readPresets(store));
  const custom = loaded.store === store ? loaded.entries : [];
  const selectedPreset = selected.startsWith('built-in:')
    ? builtInDotPresets.find((preset) => `built-in:${preset.id}` === selected)
    : custom.find((preset) => `device:${preset.id}` === selected);
  const [appliedFrom, setAppliedFrom] = useState<string | null>(null);
  const rules: PresetFitRules = { mode, supportedKinds, manualSweep, highLowSweep };
  function presetSpecials(preset: DotPreset): readonly DotsSpecialSelection[] {
    if (preset.id === dotsCommonId) return fitDotsCommon([], rules, context).specials;
    return fitPresetSpecials(preset.specials, rules).specials;
  }
  function applyPreset() {
    if (!selectedPreset) return;
    // Dots common keeps the custom units of specials already chosen; other presets replace the list.
    const fit = selectedPreset.id === dotsCommonId
      ? fitDotsCommon(specials, rules, context)
      : fitPresetSpecials(selectedPreset.specials, rules);
    onChange(fit.specials);
    setAppliedNote(leftOutNote(fit.leftOut, context));
    setAppliedFrom(selectedPreset.name);
  }
  const matching = [...builtInDotPresets, ...custom].find((preset) => sameSpecials(presetSpecials(preset), specials));
  return <div className="dot-presets">
    <div className="dot-preset-apply">
      <label>Specials preset<select value={selected} onChange={(event) => {
        setSelected(event.target.value);
        setAppliedNote(null);
      }}>
        <option value="">Choose preset</option>
        <optgroup label="Built-in">{builtInDotPresets.map((preset) =>
          <option key={preset.id} value={`built-in:${preset.id}`}>{preset.name}</option>)}</optgroup>
        {custom.length > 0 && <optgroup label="This device">{custom.map((preset) =>
          <option key={preset.id} value={`device:${preset.id}`}>{preset.name}</option>)}</optgroup>}
      </select></label>
      <button type="button" disabled={!selectedPreset} onClick={applyPreset}>Apply preset</button>
    </div>
    {appliedNote !== null && <small role="status">{appliedNote}</small>}
    <p className="dot-preset-current">Preset: <strong>{currentPresetLabel(matching?.name, appliedFrom)}</strong></p>
    <details className="dot-preset-custom">
      <summary>Save a device preset</summary>
      <small>Only enabled specials and units. Stored on this device, not shared or linked to games.</small>
      <div className="dot-preset-save">
        <label htmlFor={`${id}-name`}>Preset name</label>
        <input id={`${id}-name`} maxLength={60} value={name} onChange={(event) => {
          setName(event.target.value); setSaved(false);
        }} />
        <button type="button" disabled={!store || loaded.error !== null || writeBlocked || !name.trim()} onClick={() => {
          if (!store || loaded.error !== null || writeBlocked) return;
          setSaved(false);
          const trimmed = name.trim();
          const entry: DotPreset = { id: `custom-${trimmed.toLowerCase()}`, name: trimmed,
            specials: specials.map((special) => ({ ...special })) };
          try {
            store.save(entry);
            setLoaded({ store, entries: [...custom, entry], error: null });
            setSaveError(null);
            setSaved(true);
          } catch (error) {
            setSaveError(errorMessage(error));
            setWriteBlocked(!(error instanceof DotPresetStorageError) || !['duplicate', 'invalid'].includes(error.code));
          }
        }}>Save new preset</button>
      </div>
      {saved && <small role="status">Preset saved on this device.</small>}
    </details>
    {!store && <small>Custom presets unavailable here. Built-in presets still work.</small>}
    {loaded.error !== null && <small role="alert">{loaded.error}</small>}
    {saveError !== null && <small role="alert">{saveError}</small>}
    {store && (loaded.error !== null || saveError !== null) && <button type="button" onClick={() => {
      setLoaded(readPresets(store)); setSaveError(null); setSaved(false); setWriteBlocked(false);
    }}>Retry reading presets</button>}
  </div>;
}
