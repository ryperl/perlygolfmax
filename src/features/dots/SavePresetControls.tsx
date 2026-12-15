import { useEffect, useId, useRef, useState } from 'react';
import type { DotPreset } from '../../client/dot-presets';
import { DotPresetStorageError } from '../../client/dot-presets';
import type { DotsSpecialSelection } from '../../domain/dots';
import type { AccountSpecialsPresets } from './account-presets';
import { devicePresetsToCopy } from './account-presets';
import type { DevicePresets } from './use-device-presets';
import { presetErrorMessage } from './use-device-presets';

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

/**
 * Saves the selected specials as a device preset, copies device presets to the account, and explains device
 * storage that cannot be read or written.
 */
export function SavePresetControls({ specials, device, account }: {
  readonly specials: readonly DotsSpecialSelection[];
  readonly device: DevicePresets;
  /** The organizer's specials templates; absent for visitors. */
  readonly account?: AccountSpecialsPresets | undefined;
}) {
  const { store } = device;
  const [name, setName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [writeBlocked, setWriteBlocked] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const id = useId();
  const savingBlocked = device.error !== null || writeBlocked;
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
    if (!store || savingBlocked) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const entry: DotPreset = { id: `custom-${trimmed.toLowerCase()}`, name: trimmed,
      specials: specials.map((special) => ({ ...special })) };
    try {
      store.save(entry);
      device.add(entry);
      setSaveError(null);
      setSaved(trimmed);
      closeNaming();
    } catch (error) {
      setSaveError(presetErrorMessage(error));
      setWriteBlocked(!(error instanceof DotPresetStorageError) || !['duplicate', 'invalid'].includes(error.code));
    }
  }
  function retryReading() {
    device.reload();
    setSaveError(null);
    setSaved(null);
    setWriteBlocked(false);
  }
  return <div className="dot-presets">
    {store && !naming && <button type="button" className="dot-preset-save-open" disabled={savingBlocked}
      ref={openButton} onClick={() => { setNaming(true); setSaved(null); }}>
      Save as preset</button>}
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
        <button type="button" disabled={!name.trim() || savingBlocked} onClick={savePreset}>
          Save preset</button>
        <button type="button" onClick={closeNaming}>Cancel</button>
      </div>
      <small>Saves the selected specials and their dots on this device. Not shared or linked to games.</small>
    </div>}
    {account !== undefined && <CopyToAccount device={device.entries} account={account} />}
    {!store && <small>Custom presets unavailable here. Built-in presets still work.</small>}
    {device.error !== null && <small role="alert">{device.error}</small>}
    {saveError !== null && <small role="alert">{saveError}</small>}
    {store && (savingBlocked || saveError !== null) && <button type="button" ref={retryButton}
      onClick={retryReading}>Retry reading presets</button>}
  </div>;
}
