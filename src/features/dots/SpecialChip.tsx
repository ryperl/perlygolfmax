import type { MouseEvent } from 'react';

export interface SpecialChipProps {
  readonly label: string;
  readonly automatic: boolean;
  readonly on: boolean;
  /** What the special pays now, or would start with when it is off. */
  readonly units: number;
  /** The game cannot use this special now; the reason is the element named by `reasonId`. */
  readonly unavailable: boolean;
  readonly reasonId: string | undefined;
  readonly onToggle: (on: boolean) => void;
  readonly onOpenValue: (opener: HTMLButtonElement) => void;
}

/**
 * One special in the grid, with two tap targets: the name switches it on or off (a checkbox, so screen readers
 * hear its state), and the number opens the value sheet.
 */
export function SpecialChip({ label, automatic, on, units, unavailable, reasonId, onToggle, onOpenValue }:
  SpecialChipProps) {
  const toggleName = automatic ? `${label} · Automatic` : label;
  return <div className="dots-chip" data-on={on || undefined} data-unavailable={unavailable || undefined}>
    <label className="dots-chip-name">
      <input type="checkbox" className="dots-chip-check" checked={on} disabled={unavailable} aria-label={toggleName}
        aria-describedby={reasonId} onChange={(event) => { onToggle(event.target.checked); }} />
      <span className="dots-chip-label">{label}</span>
    </label>
    <button type="button" className="dots-chip-units" disabled={unavailable} aria-haspopup="dialog"
      aria-label={`Change ${label} dots, now ${String(units)}`}
      onClick={(event: MouseEvent<HTMLButtonElement>) => { onOpenValue(event.currentTarget); }}>
      <span className="dots-chip-mark" aria-hidden="true" />
      <span className="dots-chip-number">{units}</span>
    </button>
  </div>;
}
