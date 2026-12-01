import type { GameDraft } from './game-draft';
import { lockedStakeFields } from './locked-stake-fields';

interface LockedStakeSettingsProps {
  readonly draft: GameDraft;
  readonly disabled: boolean;
  readonly onChange: (draft: GameDraft) => void;
}

/**
 * After the first saved score, golfers, sides and rules of a money game are locked, but the stake
 * can still change. Payouts for holes already played are recalculated at the new stake.
 */
export function LockedStakeSettings({ draft, disabled, onChange }: LockedStakeSettingsProps) {
  const fields = lockedStakeFields(draft);
  if (fields.length === 0) return null;
  const blankAllowed = fields.every((field) => field.blankMeansPointsOnly);
  return (
    <fieldset disabled={disabled} className="locked-stake-settings">
      <legend>Money</legend>
      {fields.map((field) => (
        <label key={field.label}>
          {field.label} ($)
          <input
            inputMode="decimal"
            value={field.value}
            {...(field.blankMeansPointsOnly ? { placeholder: 'Points only' } : {})}
            onChange={(event) => { onChange(field.update(event.target.value)); }}
          />
        </label>
      ))}
      <small>
        Changing the stake recalculates payouts for holes already played.
        {blankAllowed ? ' Blank or 0 means points only.' : ' Enter dollars and cents, including 0 for no money.'}
      </small>
    </fieldset>
  );
}
