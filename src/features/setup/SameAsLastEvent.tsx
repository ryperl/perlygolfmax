import { useEffect, useRef, useState } from 'react';

/** The organizer's previous event, read only when "Same as last event" is tapped. */
export interface PreviousEventSource {
  readonly name: string;
  readonly loadPlayerIds: (signal: AbortSignal) => Promise<readonly string[]>;
}

/**
 * Copies the previous event's golfers into this draft with one read. It only adds: golfers already chosen stay,
 * and nothing is saved until Save event workspace.
 */
export function SameAsLastEvent({ source, disabled, onLoaded }: {
  readonly source: PreviousEventSource;
  readonly disabled: boolean;
  /** Adds the loaded golfers to the draft and returns what to tell the organizer. */
  readonly onLoaded: (playerIds: readonly string[]) => string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); }, []);

  async function load() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const ids = await source.loadPlayerIds(controller.signal);
      if (controller.signal.aborted) return;
      setFailed(false);
      setMessage(onLoaded(ids));
    } catch {
      if (controller.signal.aborted) return;
      setFailed(true);
      setMessage(`Couldn't load the golfers from ${source.name}. Try again.`);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="setup-same-as-last">
    <button type="button" className="button-tonal" disabled={disabled || busy} onClick={() => { void load(); }}>
      {busy ? 'Loading…' : 'Same as last event'}</button>
    <p role={failed ? 'alert' : 'status'}>{message}</p>
  </div>;
}
