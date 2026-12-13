import { useId } from 'react';
import type { DotsSetupDraft } from './DotsSettings';
import { hasLegacySweep, onOlderRotatingRules } from './dots-advanced';

interface HighLowRuleProps {
  readonly draft: DotsSetupDraft;
  readonly onChange: (patch: DotsSetupDraft) => void;
  readonly disabled: boolean;
}

/** The High/Low handicap rule as two equal choices: full Course Handicap, or strokes off the lowest golfer in the saved group. */
export function HighLowRuleSelect({ draft, onChange, disabled }: HighLowRuleProps) {
  const name = useId();
  const current = draft.dotsHighLowHandicapRule ?? 'full-course-v1';
  const choices = [{ value: 'full-course-v1', label: 'Full handicap' }, { value: 'group-low-v1', label: 'Strokes off low' }] as const;
  return <div className="game-basis" role="radiogroup" aria-label="High/Low net strokes">
    {choices.map((choice) => <label key={choice.value} className="game-basis-option">
      <input type="radio" name={name} value={choice.value} checked={choice.value === current} disabled={disabled}
        onChange={() => { onChange({ dotsHighLowHandicapRule: choice.value }); }} />
      <span>{choice.label}</span>
    </label>)}
  </div>;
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
  readonly manualSweepSupported: boolean;
  /** Saved scoring locks the rules version; the High/Low rule and Sweep stay editable. */
  readonly locked: boolean;
}

/**
 * Rarely changed Dots options for the game form's Advanced section: saved version 2 rotating rules and
 * a saved legacy Sweep. Saved rules stay as they are until changed here.
 */
export function DotsAdvancedSettings({ draft, onChange, v3Supported, manualSweepSupported,
  locked }: DotsAdvancedSettingsProps) {
  const olderRules = onOlderRotatingRules(draft, v3Supported);
  return <div className="dots-advanced">
    {olderRules && <p>Saved version 2 team rules stay unchanged unless you update them.</p>}
    {olderRules && !locked && <RotatingUpgradeButton onChange={onChange} />}
    {hasLegacySweep(draft) && <LegacySweepControls onChange={onChange} manualSweepSupported={manualSweepSupported} />}
  </div>;
}
