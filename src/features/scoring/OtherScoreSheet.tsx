import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { HoleScore } from '../../domain/scoring';
import { maximumExactHoleStrokes } from '../../domain/scoring';
import {
  initialOtherStrokes, initialPickedUp, otherScoreDescription, otherScoreText, parseOtherStrokes,
} from './other-score';

export interface OtherScoreSheetProps {
  readonly displayName: string;
  readonly holeNumber: number;
  /** The golfer's personal par on this hole. */
  readonly par: number;
  /** The score as typed or saved now; null when the typed text is not a valid score. */
  readonly score: HoleScore | null;
  /** The Other button that opened the sheet; focus goes back to it when the sheet closes. */
  readonly returnFocusTo: HTMLElement | null;
  /** Receives the entry text for the draft: a number, X and a number for a pickup, or "" to clear. */
  readonly onApply: (text: string) => void;
  readonly onClose: () => void;
  /**
   * True while the group cannot take score changes (a save is running, or a refresh made it read-only).
   * The sheet then keeps the typed number but cannot apply or clear it.
   */
  readonly unavailable?: boolean;
}

const focusableSelector = 'button:not([disabled]), input:not([disabled])';

/**
 * Moves Tab and Shift+Tab through the sheet's controls, wrapping at either end. Every press is handled here:
 * WebKit leaves buttons out of its own Tab order, so native traversal could leave the sheet.
 */
function moveTab(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab') return;
  const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>(focusableSelector)];
  if (focusable.length === 0) return;
  event.preventDefault();
  const current = focusable.findIndex((element) => element === document.activeElement);
  const step = event.shiftKey ? -1 : 1;
  const from = current === -1 && event.shiftKey ? 0 : current;
  focusable[(from + step + focusable.length) % focusable.length]?.focus();
}

function applyLabel(displayName: string, strokes: number | null, pickedUp: boolean): string {
  if (strokes === null) return `Use this score for ${displayName}`;
  return `Use ${otherScoreText(strokes, pickedUp)} for ${displayName}`;
}

function pickupHint(strokes: number | null, pickedUp: boolean): string {
  if (!pickedUp) return 'Off: the number is a finished score.';
  const shown = strokes === null ? 'its number' : `X${String(strokes)}`;
  return `A pickup: ${shown} counts in totals, never as a finished score.`;
}

/**
 * The score sheet behind a golfer's Other button: a number with − and +, and one "Picked up / didn't finish"
 * switch that keeps the number as a pickup (X7). It only changes the draft; Save & Next saves it. Cancel and Esc
 * leave the score as it was. It never writes DNF, but says so when it would replace one.
 */
export function OtherScoreSheet({
  displayName, holeNumber, par, score, returnFocusTo, onApply, onClose, unavailable = false,
}: OtherScoreSheetProps) {
  const [text, setText] = useState(() => String(initialOtherStrokes(score, par)));
  const [pickedUp, setPickedUp] = useState(() => initialPickedUp(score));
  const [problem, setProblem] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const strokes = parseOtherStrokes(text);
  // An invalid typed draft (score null) can be cleared too; only a blank score has nothing to clear.
  const clearable = score?.kind !== 'unplayed';

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    heading.current?.focus();
    return () => {
      element?.close();
      returnFocusTo?.focus();
    };
  }, [returnFocusTo]);

  function change(next: string) {
    setText(next);
    setProblem(false);
  }
  function step(delta: number) {
    const base = strokes ?? initialOtherStrokes(null, par);
    const next = Math.min(maximumExactHoleStrokes, Math.max(1, base + delta));
    change(String(next));
  }
  function apply() {
    if (unavailable) return;
    if (strokes === null) {
      setProblem(true);
      return;
    }
    dialog.current?.close();
    onApply(otherScoreText(strokes, pickedUp));
  }
  function clear() {
    if (unavailable) return;
    dialog.current?.close();
    onApply('');
  }
  function cancel() {
    dialog.current?.close();
    onClose();
  }

  return <dialog ref={dialog} className="other-score-sheet" aria-labelledby={`${id}-title`} onKeyDown={moveTab}
    onCancel={(event) => {
      event.preventDefault();
      cancel();
    }}>
    <span className="other-score-grip" aria-hidden="true" />
    <div className="other-score-head">
      <div>
        <h3 ref={heading} tabIndex={-1} id={`${id}-title`}>{displayName} · hole {holeNumber}</h3>
        <p>Par {par}</p>
      </div>
      <button type="button" className="other-score-cancel" onClick={cancel}>Cancel</button>
    </div>
    <div className="other-score-stepper">
      <button type="button" aria-label="One stroke fewer" disabled={strokes !== null && strokes <= 1}
        onClick={() => { step(-1); }}>−</button>
      <input inputMode="numeric" autoComplete="off" aria-label={`Strokes for ${displayName}`} value={text}
        aria-invalid={problem || undefined} aria-describedby={`${id}-name`}
        onChange={(event) => { change(event.target.value); }}
        onKeyDown={(event) => {
          // Enter applies the number here instead of saving the hole behind the sheet.
          if (event.key !== 'Enter') return;
          event.preventDefault();
          apply();
        }} />
      <button type="button" aria-label="One stroke more" onClick={() => { step(1); }}>+</button>
    </div>
    <p id={`${id}-name`} className="other-score-name">
      {strokes === null ? 'Enter whole strokes, 1 or more.' : otherScoreDescription(strokes, par)}
    </p>
    {problem && <p className="other-score-error" role="alert">Enter a whole number of strokes, 1 or more.</p>}
    <label className="other-score-pickup">
      <span>
        <b>Picked up / didn&apos;t finish</b>
        <small id={`${id}-pickup`}>{pickupHint(strokes, pickedUp)}</small>
      </span>
      <input type="checkbox" role="switch" checked={pickedUp} aria-describedby={`${id}-pickup`}
        onChange={(event) => { setPickedUp(event.target.checked); }} />
    </label>
    {score?.kind === 'did-not-finish' && <p className="other-score-note">Now DNF. Using a number replaces it.</p>}
    {unavailable && <p className="other-score-note" role="status">
      Scores can&apos;t change right now. Your number stays here until you cancel.
    </p>}
    <button type="button" className="other-score-apply" disabled={unavailable} onClick={apply}>
      {applyLabel(displayName, strokes, pickedUp)}
    </button>
    {clearable && <button type="button" className="other-score-clear" disabled={unavailable}
      onClick={clear}>
      Clear {displayName}&apos;s score
    </button>}
  </dialog>;
}
