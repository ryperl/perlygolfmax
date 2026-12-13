import type { DotsSetupDraft } from './DotsSettings';
import { hasLegacySweep, onRotatingVersion2, playsHighLow } from './dots-advanced';

interface HighLowRuleProps {
  readonly draft: DotsSetupDraft;
  readonly onChange: (patch: DotsSetupDraft) => void;
  readonly disabled: boolean;
}

/** The High/Low handicap rule: full Course Handicap, or SO off the lowest golfer in the saved group. */
export function HighLowRuleSelect({ draft, onChange, disabled }: HighLowRuleProps) {
  return <label>High/Low net strokes<select value={draft.dotsHighLowHandicapRule ?? 'full-course-v1'}
    disabled={disabled} onChange={(event) => {
      const rule = event.target.value;
      if (rule === 'full-course-v1' || rule === 'group-low-v1') onChange({ dotsHighLowHandicapRule: rule });
    }}>
    <option value="full-course-v1">Full Course Handicap</option>
    <option value="group-low-v1">SO · Off lowest player in saved group</option>
  </select></label>;
}

interface RotatingUpgradeProps {
  readonly onChange: (patch: DotsSetupDraft) => void;
}

/** The explicit, opt-in move of a saved version 2 rotating game to the updated rules. */
export function RotatingUpgradeButton({ onChange }: RotatingUpgradeProps) {
  return <button type="button" onClick={() => { onChange({ dotsVersion: 3, dotsOrderMode: 'tee-flip' }); }}>
    Use updated team and scoring rules</button>;
}

interface LegacySweepProps {
  readonly onChange: (patch: DotsSetupDraft) => void;
  readonly manualSweepSupported: boolean;
}

/** Explains a saved legacy Sweep and offers the explicit switch to manual Sweep. */
export function LegacySweepControls({ onChange, manualSweepSupported }: LegacySweepProps) {
  return <>
    <p>Saved legacy Sweep awards linked High/Low wins. It stays automatic until you explicitly change it before scoring.</p>
    {manualSweepSupported && <button type="button" onClick={() => {
      onChange({ dotsSweepRule: 'manual-v1', dotsLegacySweep: false });
    }}>Use manual Sweep</button>}
  </>;
}

export interface DotsAdvancedSettingsProps {
  readonly draft: DotsSetupDraft;
  readonly onChange: (patch: DotsSetupDraft) => void;
  readonly v3Supported: boolean;
  readonly highLowSupported: boolean;
  readonly manualSweepSupported: boolean;
  /** Saved scoring locks the rules version; the High/Low rule and Sweep stay editable. */
  readonly locked: boolean;
}

/** The High/Low net rule for a version 3 game needs version 3 support, and High/Low support otherwise. */
function highLowRuleAvailable(draft: DotsSetupDraft, v3Supported: boolean, highLowSupported: boolean): boolean {
  if (draft.dotsVersion === 3) return v3Supported;
  return highLowSupported;
}

/**
 * Rarely changed Dots options for the game form's Advanced section: the SO High/Low rule, saved
 * version 2 rotating rules and a saved legacy Sweep. Saved rules stay as they are until changed here.
 */
export function DotsAdvancedSettings({ draft, onChange, v3Supported, highLowSupported, manualSweepSupported,
  locked }: DotsAdvancedSettingsProps) {
  const upgradable = onRotatingVersion2(draft) && v3Supported && !locked;
  return <div className="dots-advanced">
    {playsHighLow(draft) && <HighLowRuleSelect draft={draft} onChange={onChange}
      disabled={!highLowRuleAvailable(draft, v3Supported, highLowSupported)} />}
    {onRotatingVersion2(draft) && <p>Saved version 2 team rules stay unchanged unless you update them.</p>}
    {upgradable && <RotatingUpgradeButton onChange={onChange} />}
    {hasLegacySweep(draft) && <LegacySweepControls onChange={onChange} manualSweepSupported={manualSweepSupported} />}
  </div>;
}
