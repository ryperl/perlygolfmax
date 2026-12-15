import { useId } from 'react';
import './dots-settings.css';

export type FirstTeamsMethod = 'tee-flip' | 'approach';

const choices = [
  { value: 'tee-flip', label: 'Tee flip' },
  { value: 'approach', label: 'Approach rank' },
] as const;

interface FirstTeamsChoiceProps {
  readonly value: FirstTeamsMethod;
  readonly disabled?: boolean;
  readonly onChange: (method: FirstTeamsMethod) => void;
}

/**
 * How a rotating game picks its first teams, as two equal buttons in one row.
 * They are native radios, so arrow keys move between them and screen readers hear one choice of two.
 */
export function FirstTeamsChoice({ value, disabled = false, onChange }: FirstTeamsChoiceProps) {
  const name = useId();
  const labelId = useId();
  return <div className="first-teams-choice">
    <span id={labelId}>Choose first teams by</span>
    <div className="game-basis" role="radiogroup" aria-labelledby={labelId}>
      {choices.map((choice) => <label key={choice.value} className="game-basis-option">
        <input type="radio" name={name} value={choice.value} checked={choice.value === value} disabled={disabled}
          onChange={() => { onChange(choice.value); }} />
        <span>{choice.label}</span>
      </label>)}
    </div>
  </div>;
}
