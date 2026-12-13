import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import { eventStartDateLabel } from '../../domain/event-schedule';
import type { EventSummary } from '../../domain/events';
import { earlierEvents, type EarlierEventRoster, type EarlierEventSource } from './earlier-events';

const noEarlierEvent = 'No earlier event of yours to copy golfers from.';

/** The picker shows this many events at first; the rest are one tap away. */
const firstShown = 5;

function isExpiredSession(failure: unknown): failure is Error {
  if (failure instanceof SessionExpiredError) return true;
  return failure instanceof PrivateRequestError && failure.status === 401;
}

/** "October 4, 2026 · Archived · Latest" under each event's name. */
function eventDetails(event: EventSummary, latest: boolean): string {
  const parts = [event.startDate ? eventStartDateLabel(event.startDate) : 'No date'];
  if (event.status === 'archived') parts.push('Archived');
  if (latest) parts.push('Latest');
  return parts.join(' · ');
}

/**
 * "Copy from an earlier event" on the Players step. Opening it lists the organizer's earlier events, latest first;
 * picking one reads that event and copies its golfers, and with "Also copy foursomes" its playing groups. It only
 * changes the draft: nothing is saved until Save event workspace. While an event is read, the workspace blocks Save
 * and Refresh (onBusyChange).
 */
export function CopyFromEvent({ current, source, disabled, onCopied, onBusyChange, onSessionExpired }: {
  /** The saved workspace's event; events after its start date are not offered. */
  readonly current: EventSummary;
  readonly source: EarlierEventSource;
  readonly disabled: boolean;
  /** Adds the picked event's golfers (and foursomes) to the current draft and returns what to tell the organizer. */
  readonly onCopied: (roster: EarlierEventRoster, withFoursomes: boolean) => string;
  readonly onBusyChange: (busy: boolean) => void;
  readonly onSessionExpired: (failure: Error) => void;
}) {
  // Every event the directory lists, kept after the first read so opening the picker again costs no request.
  const [listed, setListed] = useState<readonly EventSummary[] | null>(null);
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState(false);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [withFoursomes, setWithFoursomes] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Where focus goes after the next render: an event button by its position in the list, or back to the trigger.
  const focusTarget = useRef<number | 'trigger' | null>(null);
  const panelId = useId();
  const headingId = useId();
  // The read can outlive several edits; the latest callbacks add to the draft as it is when the read finishes.
  const copied = useRef(onCopied);
  const expired = useRef(onSessionExpired);
  useLayoutEffect(() => {
    copied.current = onCopied;
    expired.current = onSessionExpired;
  }, [onCopied, onSessionExpired]);
  const copying = copyingId !== null;
  useEffect(() => { onBusyChange(copying); }, [copying, onBusyChange]);
  useEffect(() => () => { pending.current?.abort(); }, []);
  useLayoutEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === 'trigger') trigger.current?.focus();
    // The list can be shorter than expected: a save during the read may move this event's date earlier.
    if (typeof target !== 'number') return;
    const buttons = Array.from(list.current?.querySelectorAll('button') ?? []);
    buttons.at(target)?.focus();
  });

  const choices = listed ? earlierEvents(listed, current) : [];
  const shown = showAll ? choices : choices.slice(0, firstShown);
  const hiddenCount = choices.length - shown.length;

  /** Runs one read at a time; a failure other than an expired session becomes the given message. */
  async function read<T>(request: (signal: AbortSignal) => Promise<T>, failureMessage: string): Promise<T | undefined> {
    if (pending.current) return undefined;
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await request(controller.signal);
      if (controller.signal.aborted) return undefined;
      setFailed(false);
      return result;
    } catch (failure) {
      if (controller.signal.aborted) return undefined;
      if (isExpiredSession(failure)) expired.current(failure);
      else {
        setFailed(true);
        setMessage(failureMessage);
      }
      return undefined;
    } finally {
      pending.current = null;
    }
  }

  function showChoices(events: readonly EventSummary[]) {
    if (earlierEvents(events, current).length === 0) {
      setMessage(noEarlierEvent);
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
    const events = await read((signal) => source.list(signal), "Couldn't load your events. Try again.");
    setListing(false);
    if (!events) return;
    setListed(events);
    showChoices(events);
  }

  async function copy(event: EventSummary) {
    setMessage('');
    setCopyingId(event.id);
    const roster = await read((signal) => source.load(event.id, signal),
      `Couldn't load the golfers from ${event.name}. Try again.`);
    setCopyingId(null);
    if (!roster) return;
    setMessage(copied.current(roster, withFoursomes));
    setOpen(false);
    setShowAll(false);
    focusTarget.current = 'trigger';
  }

  /** Shows the rest and moves focus to the first event that was hidden, since this button goes away. */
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
    return 'Copy from an earlier event';
  }

  return <div className="setup-copy-event">
    <button ref={trigger} type="button" className="button-tonal" aria-expanded={open} aria-controls={panelId}
      disabled={disabled || listing || copying} onClick={() => { void toggle(); }}>{triggerLabel()}</button>
    <section id={panelId} className="setup-copy-event-panel" hidden={!open} aria-labelledby={headingId}>
      <h4 id={headingId} className="setup-roster-heading">Copy golfers from</h4>
      <label className="setup-check"><input type="checkbox" checked={withFoursomes} disabled={copying}
        onChange={(change) => { setWithFoursomes(change.target.checked); }} />Also copy foursomes</label>
      {open && choices.length === 0 && <p>{noEarlierEvent}</p>}
      <ul ref={list} className="setup-copy-event-list">
        {shown.map((event, index) => <li key={event.id}>
          <button type="button" className="setup-copy-event-item"
            disabled={disabled || copying} onClick={() => { void copy(event); }}>
            <span className="setup-copy-event-name">{event.name}</span>
            <small>{copyingId === event.id ? 'Copying…' : eventDetails(event, index === 0)}</small>
          </button>
        </li>)}
      </ul>
      <div className="setup-copy-event-actions">
        {hiddenCount > 0 && <button type="button" className="button-ghost" onClick={showMore}>
          Show {hiddenCount} more</button>}
        <button type="button" className="button-ghost" disabled={copying} onClick={close}>Cancel</button>
      </div>
    </section>
    <p role={failed ? 'alert' : 'status'}>{message}</p>
  </div>;
}
