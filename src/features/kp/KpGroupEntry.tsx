import { useRef, useState } from 'react';
import type { KpEntry } from '../../domain/kp';
import { KpGroupSheet } from './KpGroupSheet';
import { kpEntryLabel } from './kp-presentation';
import type { KpSheetGolfer } from './kp-sheet-state';
import { extraMeasuredGolfers, groupKpHolder } from './kp-sheet-state';
import './kp.css';

/**
 * The group's one KP for a hole: who holds it and how close. Tapping it opens the KP sheet.
 * Changes stay marked unsaved until the hole's score save acknowledges them.
 */
export function KpGroupEntry({ holeNumber, golfers, disabled, readOnly = false, onChange, onOpen }: {
  readonly holeNumber: number;
  /** Every golfer in the group, in playing order. */
  readonly golfers: readonly KpSheetGolfer[];
  readonly disabled: boolean;
  readonly readOnly?: boolean;
  readonly onChange: (playerId: string, entry: KpEntry | null) => void;
  readonly onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const readonlyValue = useRef<HTMLParagraphElement>(null);
  const holder = groupKpHolder(golfers);
  const unsaved = golfers.some((golfer) => golfer.unsaved);
  // Two scorers can save different golfers at once; flag it until someone keeps one.
  const savedKps = holder ? 1 + extraMeasuredGolfers(golfers).length : 0;
  const locked = disabled || readOnly;

  function close() {
    setOpen(false);
    const returnTo = readOnly ? readonlyValue.current : trigger.current;
    returnTo?.focus();
  }

  // The visible text is the accessible name, so screen readers hear who holds the KP too.
  const summary = <>
    KP · {holder ? `${holder.name} · ` : ''}
    <span className="kp-entry-value" data-measured={holder !== null || undefined}>{kpEntryLabel(holder?.value)}</span>
    {unsaved && <small className="kp-entry-draft"> unsaved</small>}
    {savedKps > 1 && <small className="kp-group-warning"> · {savedKps} KPs saved</small>}
  </>;
  return <div className="kp-entry kp-group-entry">
    {readOnly
      ? <p ref={readonlyValue} tabIndex={-1} className="kp-entry-readonly">{summary}</p>
      : <button ref={trigger} type="button" disabled={locked} onClick={() => {
        onOpen?.();
        setOpen(true);
      }}>{summary}</button>}
    {open && <KpGroupSheet holeNumber={holeNumber} golfers={golfers} readOnly={locked}
      onClose={close} onSave={(changes) => {
        for (const change of changes) onChange(change.playerId, change.entry);
        close();
      }} />}
  </div>;
}
