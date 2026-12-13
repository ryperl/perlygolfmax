import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import type { EventSummary } from '../../domain/events';

/** The golfers of the organizer's previous event, found and read only when "Same as last event" is tapped. */
export interface PreviousEventRoster {
  readonly name: string;
  readonly playerIds: readonly string[];
}

/**
 * Resolves the event before `current`, archived ones included, and reads its roster. Undefined when there is none.
 * `current` is the saved workspace's event, so dates saved in setup count even before the directory reloads.
 */
export type LoadPreviousEventRoster = (current: EventSummary, signal: AbortSignal)
  => Promise<PreviousEventRoster | undefined>;

/** The shortcut's own read, with the current event already chosen. */
type LoadRoster = (signal: AbortSignal) => Promise<PreviousEventRoster | undefined>;

function isExpiredSession(failure: unknown): failure is Error {
  if (failure instanceof SessionExpiredError) return true;
  return failure instanceof PrivateRequestError && failure.status === 401;
}

/**
 * Copies the previous event's golfers into this draft. It only adds: golfers already chosen stay, and nothing is
 * saved until Save event workspace. While it reads, the workspace blocks Save and Refresh (onBusyChange).
 */
export function SameAsLastEvent({ load, disabled, onLoaded, onBusyChange, onSessionExpired }: {
  readonly load: LoadRoster;
  readonly disabled: boolean;
  /** Adds the loaded golfers to the current draft and returns what to tell the organizer. */
  readonly onLoaded: (roster: PreviousEventRoster) => string;
  readonly onBusyChange: (busy: boolean) => void;
  readonly onSessionExpired: (failure: Error) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  // The read can outlive several edits; the latest callbacks add to the draft as it is when the read finishes.
  const loaded = useRef(onLoaded);
  const expired = useRef(onSessionExpired);
  useLayoutEffect(() => {
    loaded.current = onLoaded;
    expired.current = onSessionExpired;
  }, [onLoaded, onSessionExpired]);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => { pending.current?.abort(); }, []);

  async function copy() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const roster = await load(controller.signal);
      if (controller.signal.aborted) return;
      setFailed(false);
      setMessage(roster ? loaded.current(roster) : 'No earlier event of yours to copy golfers from.');
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (isExpiredSession(failure)) {
        expired.current(failure);
        return;
      }
      setFailed(true);
      setMessage("Couldn't load the golfers from your last event. Try again.");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="setup-same-as-last">
    <button type="button" className="button-tonal" disabled={disabled || busy} onClick={() => { void copy(); }}>
      {busy ? 'Loading…' : 'Same as last event'}</button>
    <p role={failed ? 'alert' : 'status'}>{message}</p>
  </div>;
}
