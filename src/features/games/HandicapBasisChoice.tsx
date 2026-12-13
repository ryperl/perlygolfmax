import { useId } from 'react';
import type { GameDraft } from './game-draft';
import type { BasisContext } from './handicap-basis';
import { basisChoices, basisHint, currentBasis, withHandicapBasis } from './handicap-basis';

interface HandicapBasisChoiceProps {
  readonly draft: GameDraft;
  readonly context: BasisContext;
  /** The accessible name of the group: the card's title. */
  readonly label: string;
  readonly onChange: (draft: GameDraft) => void;
}

/** Churchie and Wolf compare net balls but pay their specials on gross scores. */
function specialsStayGross(draft: GameDraft): boolean {
  return draft.basis === 'net' && (draft.kind === 'churchy' || draft.kind === 'wolf');
}

/**
 * Gross, Full handicap or Strokes off low as one row of equal buttons. They are native radios, so
 * arrow keys move between them and a screen reader announces the one chosen.
 */
export function HandicapBasisChoice({ draft, context, label, onChange }: HandicapBasisChoiceProps) {
  const name = useId();
  const hintId = useId();
  const current = currentBasis(draft);
  const choices = basisChoices(draft, context);
  return (
    <>
      <div className="game-basis" role="radiogroup" aria-label={label} aria-describedby={hintId}>
        {choices.map((choice) => (
          <label key={choice.value} className="game-basis-option">
            <input type="radio" name={name} value={choice.value} checked={choice.value === current}
              disabled={choice.disabled} onChange={() => { onChange(withHandicapBasis(draft, choice.value)); }} />
            <span>{choice.label}</span>
          </label>
        ))}
      </div>
      <small id={hintId}>
        {basisHint(current)}
        {specialsStayGross(draft) && ' Specials stay personal gross.'}
        {!context.gameHandicapsSupported && ' Handicap rules are temporarily unavailable in this app version.'}
      </small>
    </>
  );
}
