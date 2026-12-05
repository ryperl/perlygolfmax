import { useId, useLayoutEffect, useRef, useState } from 'react';
import { kpEntryLabel } from './kp-presentation';
import type { KpChange, KpGroupDraft, KpSheetGolfer, KpSheetProblem } from './kp-sheet-state';
import { extraMeasuredGolfers, groupKpChanges, initialGroupDraft } from './kp-sheet-state';

const problemMessages: Record<KpSheetProblem, string> = {
  'choose-golfer': "Choose who's closest.",
  'enter-distance': 'Enter the distance, or Cancel.',
  'invalid-distance': 'Enter whole feet, and inches from 0 to 11.',
};

/**
 * Remove shows while the sheet holds a golfer or distance, and also while an editable golfer
 * still has a saved entry, such as an older "No measurement", until a removal is staged.
 */
function showRemove(golfers: readonly KpSheetGolfer[], draft: KpGroupDraft): boolean {
  if (draft.holderId !== null || draft.feet !== '' || draft.inches !== '') return true;
  if (draft.dirty) return false;
  return golfers.some((golfer) => golfer.editable && golfer.value != null);
}

/**
 * The group's one KP for a hole: choose who's closest and type the distance.
 * Save stages it into the hole's next score save and removes any other golfer's entry.
 */
export function KpGroupSheet({ holeNumber, golfers, readOnly, onSave, onClose }: {
  readonly holeNumber: number;
  readonly golfers: readonly KpSheetGolfer[];
  readonly readOnly: boolean;
  readonly onSave: (changes: readonly KpChange[]) => void;
  readonly onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => initialGroupDraft(golfers));
  const [problem, setProblem] = useState<KpSheetProblem | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const extras = extraMeasuredGolfers(golfers);
  const canRemove = showRemove(golfers, draft);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    heading.current?.focus();
    return () => { element?.close(); };
  }, []);

  // Close the modal before the caller moves focus: while it is open, everything else is inert.
  function closeThen(next: () => void) {
    dialog.current?.close();
    next();
  }
  function edit(patch: Partial<KpGroupDraft>) {
    setDraft((current) => ({ ...current, ...patch, dirty: true }));
    setProblem(null);
  }
  function save() {
    const result = groupKpChanges(golfers, draft, () => crypto.randomUUID());
    if (result.kind === 'problem') {
      setProblem(result.problem);
      return;
    }
    closeThen(() => { onSave(result.changes); });
  }

  return <dialog ref={dialog} className="kp-dialog kp-sheet" aria-labelledby={`${id}-heading`} onCancel={(event) => {
    event.preventDefault();
    closeThen(onClose);
  }}>
    <h3 ref={heading} tabIndex={-1} id={`${id}-heading`}>KP · hole {holeNumber}</h3>
    <fieldset className="kp-sheet-golfers" disabled={readOnly}>
      <legend>Who's closest in your group, on the green?</legend>
      {golfers.map((golfer) => <label key={golfer.playerId} className="kp-sheet-golfer">
        <input type="radio" name={`${id}-holder`} value={golfer.playerId} disabled={!golfer.editable}
          checked={draft.holderId === golfer.playerId} onChange={() => { edit({ holderId: golfer.playerId }); }} />
        <span className="kp-sheet-name">{golfer.name}</span>
        {golfer.unsaved && <small className="kp-entry-draft">unsaved</small>}
      </label>)}
    </fieldset>
    <div className="kp-fields">
      <label>Feet<input inputMode="numeric" autoComplete="off" disabled={readOnly} value={draft.feet}
        aria-invalid={problem === 'invalid-distance' || undefined}
        onChange={(event) => { edit({ feet: event.target.value }); }} /></label>
      <label>Inches<input inputMode="numeric" autoComplete="off" disabled={readOnly} value={draft.inches}
        aria-invalid={problem === 'invalid-distance' || undefined}
        onChange={(event) => { edit({ inches: event.target.value }); }} /></label>
    </div>
    {problem && <p className="kp-sheet-error" role="alert">{problemMessages[problem]}</p>}
    <div className="kp-actions">
      <button type="button" disabled={readOnly} onClick={() => { edit({ feet: '0', inches: '0' }); }}>Hole-in-one</button>
      {canRemove && <button type="button" disabled={readOnly} onClick={() => {
        edit({ holderId: null, feet: '', inches: '' });
      }}>Remove</button>}
    </div>
    {extras.length > 0 && <p className="kp-sheet-hint">
      Also entered: {extras.map((golfer) => `${golfer.name} (${kpEntryLabel(golfer.value)})`).join(', ')}.
      Saving a change keeps one KP for the group and removes the others.
    </p>}
    <p className="kp-sheet-hint">Missed the green? Leave it blank.</p>
    {readOnly && <p role="status">KP entry is now read-only. Cancel to return to the group.</p>}
    <div className="kp-actions kp-sheet-actions">
      <button type="button" className="kp-sheet-save" disabled={readOnly} onClick={save}>Save</button>
      <button type="button" onClick={() => { closeThen(onClose); }}>Cancel</button>
    </div>
  </dialog>;
}
