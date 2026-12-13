import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { oneFewer, oneMore, parseUnits, quickUnits } from './special-units';

export interface SpecialValueSheetProps {
  /** The special's name as shown on its chip, such as "Birdie" or "Sticky". */
  readonly label: string;
  /** The units it pays now, or would start with when it is off. */
  readonly units: number;
  /** The units "Reset to" restores. */
  readonly defaultUnits: number;
  /** Whether the special is on; choosing a value for one that is off switches it on. */
  readonly on: boolean;
  /** The number button that opened the sheet; focus goes back to it when the sheet closes. */
  readonly returnFocusTo: HTMLElement | null;
  readonly onApply: (units: number) => void;
  readonly onClose: () => void;
}

const focusableSelector = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function dotsWord(units: number): string {
  if (units === 1) return 'dot';
  return 'dots';
}

function applyLabel(label: string, units: number | null, on: boolean): string {
  if (units === null) return `Use these dots for ${label}`;
  if (on) return `Use ${String(units)} ${dotsWord(units)} for ${label}`;
  return `Turn on ${label} at ${String(units)} ${dotsWord(units)}`;
}

/**
 * Moves Tab and Shift+Tab through the sheet's enabled controls, wrapping at either end. Every press is handled
 * here, not only at the ends: Safari and WebKit leave buttons out of their own Tab order, so native traversal
 * could leave the sheet from the number box.
 */
function moveTab(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab') return;
  const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>(focusableSelector)];
  if (focusable.length === 0) return;
  event.preventDefault();
  const active = document.activeElement;
  const current = focusable.findIndex((element) => element === active);
  const step = event.shiftKey ? -1 : 1;
  // From the heading (focused on open) or anywhere else outside the list, Tab starts at the first control.
  const from = current === -1 && event.shiftKey ? 0 : current;
  const next = (from + step + focusable.length) % focusable.length;
  focusable[next]?.focus();
}

/**
 * The bottom sheet that sets what one special pays: −, a number box and +, quick values, and a reset to its
 * starting units. Nothing changes until the main button applies the value; Cancel and Esc leave it as it was.
 * Focus returns to the control that opened the sheet.
 */
export function SpecialValueSheet({ label, units, defaultUnits, on, returnFocusTo, onApply, onClose }:
  SpecialValueSheetProps) {
  const [draft, setDraft] = useState(String(units));
  const [problem, setProblem] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const parsed = parseUnits(draft);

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
    setDraft(next);
    setProblem(false);
  }
  function apply() {
    if (parsed === null) {
      setProblem(true);
      return;
    }
    dialog.current?.close();
    onApply(parsed);
  }
  function cancel() {
    dialog.current?.close();
    onClose();
  }

  return <dialog ref={dialog} className="special-sheet" aria-labelledby={`${id}-title`} onKeyDown={moveTab}
    onCancel={(event) => {
      event.preventDefault();
      cancel();
    }}>
    <span className="special-sheet-grip" aria-hidden="true" />
    <div className="special-sheet-head">
      <h3 ref={heading} tabIndex={-1} id={`${id}-title`}>{label} pays</h3>
      <button type="button" className="special-sheet-cancel" onClick={cancel}>Cancel</button>
    </div>
    <div className="special-sheet-stepper">
      <button type="button" aria-label="One dot fewer" disabled={parsed !== null && parsed <= 1}
        onClick={() => { change(String(oneFewer(draft))); }}>−</button>
      <label className="special-sheet-number">
        <input inputMode="numeric" autoComplete="off" aria-label={`${label} dots`} value={draft}
          aria-invalid={problem || undefined} aria-describedby={`${id}-hint`}
          onChange={(event) => { change(event.target.value); }}
          onKeyDown={(event) => {
            // Enter applies the value here instead of submitting the game form behind the sheet.
            if (event.key !== 'Enter') return;
            event.preventDefault();
            apply();
          }} />
        <span aria-hidden="true">{dotsWord(parsed ?? 2)}</span>
      </label>
      <button type="button" aria-label="One dot more" onClick={() => { change(String(oneMore(draft))); }}>+</button>
    </div>
    <div className="special-sheet-quick" role="group" aria-label="Quick values">
      {quickUnits.map((value) => <button type="button" key={value} aria-pressed={parsed === value}
        onClick={() => { change(String(value)); }}>{value}</button>)}
    </div>
    <p id={`${id}-hint`} className="special-sheet-hint">Whole dots, 1 or more. Starts at {defaultUnits}.</p>
    {problem && <p className="special-sheet-error" role="alert">Enter a whole number of dots, 1 or more.</p>}
    <button type="button" className="special-sheet-apply" onClick={apply}>{applyLabel(label, parsed, on)}</button>
    <button type="button" className="special-sheet-reset" onClick={() => { change(String(defaultUnits)); }}>
      Reset to {defaultUnits}
    </button>
  </dialog>;
}
