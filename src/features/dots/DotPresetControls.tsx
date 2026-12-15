import { useEffect, useId, useRef, useState } from 'react';
import type { DotPreset, DotPresetStore } from '../../client/dot-presets';
import { DotPresetStorageError } from '../../client/dot-presets';
import type { DotsGameDefinition, DotsSpecialKind, DotsSpecialSelection } from '../../domain/dots';
import type { AccountSpecialsPresets } from './account-presets';
import { devicePresetsToCopy } from './account-presets';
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

/** The preset a select value names: `built-in:`, `account:` or `device:` followed by its ID. */
function findPreset(value: string, device: readonly DotPreset[], account: readonly DotPreset[]): DotPreset | undefined {
  if (value.startsWith('built-in:')) return builtInDotPresets.find((preset) => `built-in:${preset.id}` === value);
  if (value.startsWith('account:')) return account.find((preset) => `account:${preset.id}` === value);
  return device.find((preset) => `device:${preset.id}` === value);
}

/**
 * The preset the specials match now. Once a value or switch differs from every preset it reads Custom,
 * naming the preset last applied, if any, as the starting point.
 */
function currentPresetLabel(matchingName: string | undefined, appliedFrom: string | null): string {
  if (matchingName !== undefined) return matchingName;
  if (appliedFrom === null) return 'Custom';
  return `Custom, from ${appliedFrom}`;
}

function copyFailure(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'The copy could not be confirmed. Try again.';
}

/**
 * A one-time copy of device presets to the organizer's account. A preset leaves this list once the account has
 * a template with its name; the device copy always stays where it is.
 */
function CopyToAccount({ device, account }: {
  readonly device: readonly DotPreset[];
  readonly account: AccountSpecialsPresets;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = devicePresetsToCopy(device, account.takenNames);
  if (waiting.length === 0 && status === null) return null;
  async function copy(preset: DotPreset) {
    setBusy(preset.id);
    setError(null);
    setStatus(null);
    try {
      await account.saveToAccount(preset);
      setStatus(`Saved ${preset.name} to your account. It stays on this device too.`);
    } catch (failure) {
      setError(copyFailure(failure));
    } finally {
      setBusy(null);
    }
  }
  return <details className="dot-preset-account">
    <summary>Save device presets to your account</summary>
    <small>Your account keeps a copy you can use on any device. Nothing is removed from this device.</small>
    <ul aria-label="Device presets not yet in your account">
      {waiting.map((preset) => <li key={preset.id}>
        <span>{preset.name}</span>
        <button type="button" disabled={busy !== null} aria-label={`Save ${preset.name} to my account`}
          onClick={() => { void copy(preset); }}>{busy === preset.id ? 'Saving…' : 'Save to my account'}</button>
      </li>)}
    </ul>
    {status !== null && <small role="status">{status}</small>}
    {error !== null && <small role="alert">{error}</small>}
  </details>;
}

export function DotPresetControls({ specials, mode, supportedKinds, context, onChange, store, account,
  manualSweep = false, highLowSweep = false }: {
  readonly specials: readonly DotsSpecialSelection[];
  readonly mode: DotsGameDefinition['mode'];
  readonly supportedKinds: readonly DotsSpecialKind[];
  readonly context: 'dots' | 'churchie';
  readonly onChange: (specials: readonly DotsSpecialSelection[]) => void;
  readonly store: DotPresetStore | undefined;
  /** The organizer's specials templates; absent for visitors. */
  readonly account?: AccountSpecialsPresets | undefined;
  readonly manualSweep?: boolean;
  /** The game's High/Low already adds an automatic Sweep, so presets leave Sweep out. */
  readonly highLowSweep?: boolean;
}) {
  const [loaded, setLoaded] = useState(() => readPresets(store));
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [writeBlocked, setWriteBlocked] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const [appliedNote, setAppliedNote] = useState<string | null>(null);
  const id = useId();
  if (loaded.store !== store) setLoaded(readPresets(store));
  const custom = loaded.store === store ? loaded.entries : [];
  const accountPresets = account?.presets ?? [];
  const selectedPreset = findPreset(selected, custom, accountPresets);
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
  /**
   * Hides the name field and puts focus back on the button that opened it. A blocked-storage error stays shown,
   * with its retry, because saving cannot work again until storage is read afresh.
   */
  function closeNaming() {
    setNaming(false);
    setName('');
    if (!writeBlocked) setSaveError(null);
    returnFocus.current = true;
  }
  useEffect(() => {
    if (naming || !returnFocus.current) return;
    returnFocus.current = false;
    // A disabled button cannot take focus, so after a blocked save focus goes to the retry that unblocks it.
    if (writeBlocked) retryButton.current?.focus();
    else openButton.current?.focus();
  }, [naming, writeBlocked]);
  function savePreset() {
    if (!store || loaded.error !== null || writeBlocked) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const entry: DotPreset = { id: `custom-${trimmed.toLowerCase()}`, name: trimmed,
      specials: specials.map((special) => ({ ...special })) };
    try {
      store.save(entry);
      setLoaded({ store, entries: [...custom, entry], error: null });
      setSaveError(null);
      setSaved(trimmed);
      closeNaming();
    } catch (error) {
      setSaveError(errorMessage(error));
      setWriteBlocked(!(error instanceof DotPresetStorageError) || !['duplicate', 'invalid'].includes(error.code));
    }
  }
  const matching = [...builtInDotPresets, ...accountPresets, ...custom].find((preset) => sameSpecials(presetSpecials(preset), specials));
  return <div className="dot-presets">
    <div className="dot-preset-apply">
      <label>Specials preset<select value={selected} onChange={(event) => {
        setSelected(event.target.value);
        setAppliedNote(null);
      }}>
        <option value="">Choose preset</option>
        <optgroup label="Built-in">{builtInDotPresets.map((preset) =>
          <option key={preset.id} value={`built-in:${preset.id}`}>{preset.name}</option>)}</optgroup>
        {accountPresets.length > 0 && <optgroup label="Your templates">{accountPresets.map((preset) =>
          <option key={preset.id} value={`account:${preset.id}`}>{preset.name}</option>)}</optgroup>}
        {custom.length > 0 && <optgroup label="This device">{custom.map((preset) =>
          <option key={preset.id} value={`device:${preset.id}`}>{preset.name}</option>)}</optgroup>}
      </select></label>
      <button type="button" disabled={!selectedPreset} onClick={applyPreset}>Apply preset</button>
    </div>
    {appliedNote !== null && <small role="status">{appliedNote}</small>}
    <div className="dot-preset-current-row">
      <p className="dot-preset-current">Preset: <strong>{currentPresetLabel(matching?.name, appliedFrom)}</strong></p>
      {store && !naming && <button type="button" className="dot-preset-save-open" disabled={loaded.error !== null || writeBlocked}
        ref={openButton} onClick={() => { setNaming(true); setSaved(null); }}>
        Save as preset</button>}
    </div>
    {saved !== null && <small role="status">Saved {saved} on this device.</small>}
    {store && naming && <div className="dot-preset-custom" role="group" aria-label="Save these specials as a preset">
      <div className="dot-preset-save">
        <label htmlFor={`${id}-name`}>Preset name</label>
        <input id={`${id}-name`} maxLength={60} value={name} autoFocus onChange={(event) => { setName(event.target.value); }}
          onKeyDown={(event) => {
            // Enter saves the preset here rather than submitting the whole game form. While an IME composition
            // is open, Enter confirms the candidate instead, so the name is not finished yet.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            savePreset();
          }} />
        <button type="button" disabled={!name.trim() || loaded.error !== null || writeBlocked} onClick={savePreset}>
          Save preset</button>
        <button type="button" onClick={closeNaming}>Cancel</button>
      </div>
      <small>Saves the selected specials and their dots on this device. Not shared or linked to games.</small>
    </div>}
    {account !== undefined && <CopyToAccount device={custom} account={account} />}
    {!store && <small>Custom presets unavailable here. Built-in presets still work.</small>}
    {loaded.error !== null && <small role="alert">{loaded.error}</small>}
    {saveError !== null && <small role="alert">{saveError}</small>}
    {store && (loaded.error !== null || saveError !== null || writeBlocked) && <button type="button" ref={retryButton} onClick={() => {
      setLoaded(readPresets(store)); setSaveError(null); setSaved(null); setWriteBlocked(false);
    }}>Retry reading presets</button>}
  </div>;
}
