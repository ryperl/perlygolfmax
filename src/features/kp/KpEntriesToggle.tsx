import { useEffect, useId, useRef, useState } from 'react';
import { holeListLabel } from './kp-close-guard';

/**
 * Closes or reopens KP entries. Closing stops KP entry for every group, so it asks first, keeps
 * "Keep KP open" as the default choice and names the par 3s some group has not scored yet.
 * Reopening is one step: it never loses an entry.
 */
export function KpEntriesToggle({ status, unfinishedHoles, disabled, focusWhenSaved = null, onFocused, onToggle }: {
  readonly status: 'open' | 'closed';
  /** Par 3s that some group has not scored yet, from saved scores only. */
  readonly unfinishedHoles: readonly number[];
  readonly disabled: boolean;
  /** After a close or reopen, focus this control once the saved status reaches this value. */
  readonly focusWhenSaved?: 'open' | 'closed' | null;
  readonly onFocused?: () => void;
  readonly onToggle: (status: 'open' | 'closed') => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const reopen = useRef<HTMLButtonElement>(null);
  const keepOpen = useRef<HTMLButtonElement>(null);
  // Set on cancel, so focus goes back to the trigger once it renders again.
  const returnFocus = useRef(false);
  const headingId = useId();

  useEffect(() => {
    if (confirming) {
      keepOpen.current?.focus();
      return;
    }
    if (returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [confirming]);

  useEffect(() => {
    if (focusWhenSaved !== status || disabled) return;
    const target = status === 'closed' ? reopen.current : trigger.current;
    target?.focus();
    onFocused?.();
  }, [focusWhenSaved, status, disabled, onFocused]);

  if (status === 'closed') {
    return <button ref={reopen} type="button" disabled={disabled} onClick={() => { onToggle('open'); }}>
      Reopen KP entries
    </button>;
  }

  function cancel() {
    returnFocus.current = true;
    setConfirming(false);
  }

  function confirmClose() {
    setConfirming(false);
    onToggle('closed');
  }

  if (!confirming) {
    return <button ref={trigger} type="button" className="kp-close-trigger" disabled={disabled}
      onClick={() => { setConfirming(true); }}>Close KP entries</button>;
  }

  return <div role="group" aria-labelledby={headingId} className="kp-close-confirm"
    onKeyDown={(event) => { if (event.key === 'Escape') cancel(); }}>
    <p id={headingId}><strong>Close KP for every group?</strong></p>
    <p>No group can enter KP on any par 3 until it is reopened here.</p>
    {unfinishedHoles.length > 0 && <p className="kp-close-warning">
      <WarningIcon />{holeListLabel(unfinishedHoles)} not scored by every group yet.
    </p>}
    <div className="kp-actions">
      <button ref={keepOpen} type="button" className="kp-keep-open" onClick={cancel}>Keep KP open</button>
      <button type="button" className="kp-close-anyway" disabled={disabled} onClick={confirmClose}>
        Close KP for every group
      </button>
    </div>
  </div>;
}

function WarningIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M12 3 2 21h20L12 3Zm0 7v5m0 3v.01" />
  </svg>;
}

/**
 * Explains in score entry why the KP control will not open: KP entries are closed for the round.
 * Names where to reopen them for viewers who may, and who to ask otherwise.
 */
export function KpClosedNotice({ canReopen }: { readonly canReopen: boolean }) {
  return <p className="kp-closed-notice">KP entries are closed. {reopenHint(canReopen)}</p>;
}

function reopenHint(canReopen: boolean): string {
  if (canReopen) return 'Reopen them on the KP screen.';
  return 'Ask the organizer to reopen them.';
}
