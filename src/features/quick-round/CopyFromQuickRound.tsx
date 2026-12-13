import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { PrivateRequestError } from '../../client/private-request';
import { eventStartDateLabel } from '../../domain/event-schedule';
import type { EventSummary } from '../../domain/events';
import { quickRoundDay, recentQuickRounds, type QuickRoundRoster, type QuickRoundSource } from './recent-quick-rounds';

const noRecentRound = 'No other active Quick round to copy golfers from.';

/** The picker shows this many rounds at first; the rest are one tap away. */
const firstShown = 5;

/** "Try again", with the wait the service asked for when it is busy. */
function failureMessage(failure: unknown, message: string): string {
  if (!(failure instanceof PrivateRequestError) || failure.status !== 429) return `${message} Try again.`;
  const seconds = String(failure.retryAfterSeconds ?? 60);
  return `${message} Wait ${seconds} seconds, then try again.`;
}

/** "December 12, 2026 · Latest" under each round's name. */
function roundDetails(event: EventSummary, latest: boolean): string {
  const day = eventStartDateLabel(quickRoundDay(event));
  if (latest) return `${day} · Latest`;
  return day;
}

/**
 * "Copy from a recent round" on the Quick round Players step. Opening it lists active Quick rounds, latest first;
 * picking one reads that round once and adds its golfers to this round's draft. Nothing is saved until the round is
 * saved as usual. The list is read once and kept, so opening the picker again costs no request.
 */
export function CopyFromQuickRound({ currentId, source, disabled, onCopied, onBusyChange }: {
  /** This round's ID, so it is never offered as its own source. */
  readonly currentId: string;
  readonly source: QuickRoundSource;
  readonly disabled: boolean;
  /** Adds the picked round's golfers to the current draft and returns what to tell the golfer. */
  readonly onCopied: (roster: QuickRoundRoster) => string;
  readonly onBusyChange: (busy: boolean) => void;
}) {
  const [listed, setListed] = useState<readonly EventSummary[] | null>(null);
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState(false);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Where focus goes after the next render: a round button by its position in the list, or back to the trigger.
  const focusTarget = useRef<number | 'trigger' | null>(null);
  const panelId = useId();
  const headingId = useId();
  // The read can outlive several edits; the latest callback adds to the draft as it is when the read finishes.
  const copied = useRef(onCopied);
  useLayoutEffect(() => { copied.current = onCopied; }, [onCopied]);
  const copying = copyingId !== null;
  useEffect(() => { onBusyChange(copying); }, [copying, onBusyChange]);
  useEffect(() => () => { pending.current?.abort(); }, []);
  useLayoutEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === 'trigger') trigger.current?.focus();
    if (typeof target !== 'number') return;
    const buttons = Array.from(list.current?.querySelectorAll('button') ?? []);
    buttons.at(target)?.focus();
  });

  const choices = listed ? recentQuickRounds(listed, currentId) : [];
  const shown = showAll ? choices : choices.slice(0, firstShown);
  const hiddenCount = choices.length - shown.length;

  /** Runs one read at a time; a failure becomes the given message. */
  async function read<T>(request: (signal: AbortSignal) => Promise<T>, failure: string): Promise<T | undefined> {
    if (pending.current) return undefined;
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await request(controller.signal);
      if (controller.signal.aborted) return undefined;
      setFailed(false);
      return result;
    } catch (error) {
      if (controller.signal.aborted) return undefined;
      setFailed(true);
      setMessage(failureMessage(error, failure));
      return undefined;
    } finally {
      pending.current = null;
    }
  }

  function showChoices(events: readonly EventSummary[]) {
    if (recentQuickRounds(events, currentId).length === 0) {
      setMessage(noRecentRound);
      return;
    }
    setOpen(true);
    focusTarget.current = 0;
  }

  async function toggle() {
    setMessage('');
    setFailed(false);
    if (open) {
      setOpen(false);
      return;
    }
    if (listed) {
      showChoices(listed);
      return;
    }
    setListing(true);
    const events = await read((signal) => source.list(signal), "Couldn't load recent rounds.");
    setListing(false);
    if (!events) return;
    setListed(events);
    showChoices(events);
  }

  async function copy(event: EventSummary) {
    setMessage('');
    setCopyingId(event.id);
    const roster = await read((signal) => source.load(event.id, signal),
      `Couldn't load the golfers from ${event.name}.`);
    setCopyingId(null);
    if (!roster) return;
    setMessage(copied.current(roster));
    setOpen(false);
    setShowAll(false);
    focusTarget.current = 'trigger';
  }

  /** Shows the rest and moves focus to the first round that was hidden, since this button goes away. */
  function showMore() {
    setShowAll(true);
    focusTarget.current = firstShown;
  }

  function close() {
    setOpen(false);
    focusTarget.current = 'trigger';
  }

  function triggerLabel(): string {
    if (listing) return 'Loading…';
    return 'Copy from a recent round';
  }

  return <div className="quick-copy-round">
    <button ref={trigger} type="button" aria-expanded={open} aria-controls={panelId}
      disabled={disabled || listing || copying} onClick={() => { void toggle(); }}>{triggerLabel()}</button>
    <section id={panelId} className="quick-copy-round-panel" hidden={!open} aria-labelledby={headingId}>
      <h4 id={headingId}>Copy golfers from</h4>
      {open && choices.length === 0 && <p>{noRecentRound}</p>}
      <ul ref={list} className="quick-copy-round-list">
        {shown.map((event, index) => <li key={event.id}>
          <button type="button" className="quick-copy-round-item"
            disabled={disabled || copying} onClick={() => { void copy(event); }}>
            <span className="quick-copy-round-name">{event.name}</span>
            <small>{copyingId === event.id ? 'Copying…' : roundDetails(event, index === 0)}</small>
          </button>
        </li>)}
      </ul>
      <div className="quick-actions">
        {hiddenCount > 0 && <button type="button" onClick={showMore}>Show {hiddenCount} more</button>}
        <button type="button" disabled={copying} onClick={close}>Cancel</button>
      </div>
    </section>
    <p role={failed ? 'alert' : 'status'}>{message}</p>
  </div>;
}
