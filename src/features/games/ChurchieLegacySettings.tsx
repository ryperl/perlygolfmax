import type { ChurchieSpecialKey } from '../../domain/churchie';
import { defaultChurchieSpecials } from '../../domain/churchie';
import type { GameDraft } from './game-draft';

/** The fixed dots each version 2 special pays, as shown next to its switch. */
function version2Units(key: ChurchieSpecialKey): string {
  if (key === 'birdie') return '2';
  if (key === 'eagle') return '4';
  if (key === 'murphy') return '1 / 2 / 3';
  if (key === 'sweep') return 'current stake';
  return '1';
}

function specialLabel(key: ChurchieSpecialKey): string {
  return `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
}

interface ChurchieLegacySettingsProps {
  readonly draft: GameDraft;
  readonly onChange: (draft: GameDraft) => void;
  /** Saved scoring locks the foursome and order. */
  readonly locked: boolean;
  /** Saved scoring locks the enabled specials too, unless the API takes scored settings edits. */
  readonly settingsLocked: boolean;
  readonly v3Supported: boolean;
  /** Moves an unstarted version 2 game to version 3, only when the organizer asks. */
  readonly onUpgrade: () => void;
}

/**
 * Settings that only saved version 1 and 2 Churchie games have. They stay readable and editable in
 * the Advanced section, and are never converted or rescored; only an explicit upgrade changes the version.
 */
export function ChurchieLegacySettings({ draft, onChange, locked, settingsLocked, v3Supported,
  onUpgrade }: ChurchieLegacySettingsProps) {
  const version = draft.churchieVersion;
  if (version !== 1 && version !== 2) return null;
  const enabled = draft.churchieSpecials ?? defaultChurchieSpecials;
  function toggle(key: ChurchieSpecialKey, on: boolean) {
    const next = on ? [...enabled, key] : enabled.filter((entry) => entry !== key);
    onChange({ ...draft, churchieSpecials: next });
  }
  return <section className="churchie-legacy" aria-label="Legacy Churchie rules">
    <p>Saved Churchie version {version} rules stay unchanged. They keep printed-hole partners and stakes.</p>
    {version === 2 && <fieldset disabled={settingsLocked}><legend>Enabled specials · fixed dots</legend>
      {defaultChurchieSpecials.map((key) => <label key={key}><input type="checkbox"
        checked={enabled.includes(key)} onChange={(event) => { toggle(key, event.target.checked); }} />
        {specialLabel(key)} · {version2Units(key)}</label>)}
      <small>Other dots always available.</small>
    </fieldset>}
    {version === 2 && v3Supported && !locked && <>
      <p>Updated rules add approach ordering, shared specials and par-or-better Sandy.</p>
      <button type="button" onClick={onUpgrade}>Use updated Churchie rules</button>
    </>}
  </section>;
}
