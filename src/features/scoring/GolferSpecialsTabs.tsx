import { useId, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { specialsHeldLabel } from './after-hole-step';
import { golferInitials } from './golfer-initials';

/** One golfer's tab on the specials step. */
export interface SpecialsTabGolfer {
  readonly playerId: string;
  readonly name: string;
  /** The hole score as typed or saved, such as "5", "X7" or "" for unplayed. */
  readonly scoreText: string;
  /** Dots specials held on this hole; absent when the group's game does not count them here. */
  readonly specialsHeld?: number | undefined;
}

export interface GolferSpecialsTabsProps {
  readonly golfers: readonly SpecialsTabGolfer[];
  readonly selectedId: string;
  readonly onSelect: (playerId: string) => void;
  readonly children: ReactNode;
}

function scoreLine(scoreText: string): string {
  if (scoreText === '') return 'No score';
  return `Score ${scoreText}`;
}

function tabLabel(golfer: SpecialsTabGolfer): string {
  const parts = [golfer.name, scoreLine(golfer.scoreText)];
  if (golfer.specialsHeld !== undefined) parts.push(specialsHeldLabel(golfer.specialsHeld));
  return parts.join(' · ');
}

/**
 * The number of specials held, in a fixed-size circle: filled once the golfer holds one, hollow at zero. The tab's
 * accessible name already says the count in words, so the circle is hidden from assistive technology.
 */
function SpecialsCount({ count }: { readonly count: number }) {
  return <span className="specials-tab-count" aria-hidden="true" data-held={count > 0 || undefined}>
    {String(count)}
  </span>;
}

/** The index a tab-list arrow key moves to, wrapping at both ends; null for other keys. */
function movedIndex(key: string, index: number, count: number): number | null {
  if (key === 'ArrowRight') return (index + 1) % count;
  if (key === 'ArrowLeft') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/**
 * Golfers across the top, the selected golfer's specials below: the group calls specials one golfer at a
 * time after the hole. A standard tab list: arrows, Home and End move between golfers.
 */
export function GolferSpecialsTabs({ golfers, selectedId, onSelect, children }: GolferSpecialsTabsProps) {
  const id = useId();
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabId = (playerId: string) => `${id}-tab-${playerId}`;
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = movedIndex(event.key, index, golfers.length);
    const golfer = next === null ? undefined : golfers[next];
    if (next === null || !golfer) return;
    event.preventDefault();
    onSelect(golfer.playerId);
    tabs.current[next]?.focus();
  }
  return <div className="specials-tabs">
    <div className="specials-tab-list" role="tablist" aria-label="Golfer">
      {golfers.map((golfer, index) => {
        const selected = golfer.playerId === selectedId;
        return <button key={golfer.playerId} id={tabId(golfer.playerId)} type="button" role="tab"
          aria-selected={selected} aria-controls={`${id}-panel`} aria-label={tabLabel(golfer)}
          tabIndex={selected ? 0 : -1} ref={(element) => { tabs.current[index] = element; }}
          onClick={() => { onSelect(golfer.playerId); }} onKeyDown={(event) => { onKeyDown(event, index); }}>
          <span className="golfer-avatar" aria-hidden="true">{golferInitials(golfer.name)}</span>
          <span className="specials-tab-name"><span>{golfer.name}</span></span>
          <span className="specials-tab-score">{scoreLine(golfer.scoreText)}</span>
          {golfer.specialsHeld !== undefined && <SpecialsCount count={golfer.specialsHeld} />}
        </button>;
      })}
    </div>
    <div className="specials-tab-panel" id={`${id}-panel`} role="tabpanel" aria-labelledby={tabId(selectedId)}>
      {children}
    </div>
  </div>;
}
