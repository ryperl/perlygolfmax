import { useEffect, useId, useRef, useState } from 'react';
import { isHandicapIndex } from '../../contracts/catalog';
import { EventChangedError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import type { QuickHandicapFixInput, QuickHandicapFixResult } from '../../domain/quick-round';
import { useLeaveGuard } from './use-leave-guard';

/** A golfer on the saved round, with the HI the round uses now: captured once scoring started, else the saved HI. */
export interface FixableGolfer {
  readonly id: string;
  readonly displayName: string;
  readonly handicapIndexValue: string | null;
}

export interface QuickHandicapFixProps {
  readonly golfers: readonly FixableGolfer[];
  /** The saved round revision the golfers were read from; a fix is conditional on it. */
  readonly revision: string;
  readonly disabled: boolean;
  /** Sends the fix and reloads the round. The same request ID means "check the same fix again". */
  readonly onFix: (playerId: string, input: QuickHandicapFixInput, requestId: string, revision: string,
    signal: AbortSignal) => Promise<QuickHandicapFixResult>;
  /** True while a fix form is open, so the round keeps this section mounted and holds other actions. */
  readonly onBlockingChange?: (blocking: boolean) => void;
}

/** One unconfirmed fix, kept so a retry after an uncertain answer repeats the same request. */
interface FixAttempt {
  readonly playerId: string;
  readonly input: QuickHandicapFixInput;
  readonly requestId: string;
  readonly revision: string;
}

const handicapPattern = '\\+?(0|[1-9][0-9]?)(\\.[0-9])?';
const leaveMessage = 'Leave with an unconfirmed HI fix? It may already be saved. Stay and retry to confirm it.';

function shownIndex(value: string | null): string {
  return value ?? 'unknown';
}

/**
 * A refusal the server gives only after checking this request's receipt means the held fix did not commit, so a
 * new request ID is safe. A quota refusal (429) comes before that check, so it says nothing about an earlier
 * uncertain attempt; it and anything else keep the attempt held.
 */
function refused(failure: unknown): boolean {
  if (failure instanceof EventChangedError) return true;
  return failure instanceof PrivateRequestError && [400, 409, 426].includes(failure.status);
}

function failureText(failure: unknown): string {
  if (failure instanceof EventChangedError) {
    return 'The round changed while saving. The golfer\'s saved HI may already be fixed. '
      + 'Refresh, then fix this round again.';
  }
  if (failure instanceof Error) return failure.message;
  return 'The HI fix is not confirmed. Retry to check the same fix.';
}

function successText(golfer: FixableGolfer, result: QuickHandicapFixResult): string {
  const where = result.roundUpdated ? 'The rest of this round' : 'This round';
  return `${golfer.displayName}'s HI is now ${result.handicapIndexValue}. ${where} and their future rounds use it.`;
}

/**
 * Lets anyone in a Quick round correct a golfer's HI. A fix applies to the rest of this round, unless it is
 * finished, and to the golfer's future rounds. It never edits a round's original capture or saved cards.
 */
export function QuickHandicapFix({ golfers, revision, disabled, onFix, onBlockingChange }: QuickHandicapFixProps) {
  const [openId, setOpenId] = useState<string>();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  // An unconfirmed fix may still commit, so it stays locked until confirmed, refused or explicitly discarded.
  const [attempt, setAttempt] = useState<FixAttempt>();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const formId = useId();
  useEffect(() => () => { pending.current?.abort(); }, []);
  const open = golfers.find((golfer) => golfer.id === openId);
  const blocking = openId !== undefined;
  useEffect(() => {
    onBlockingChange?.(blocking);
    return () => { onBlockingChange?.(false); };
  }, [blocking, onBlockingChange]);
  useLeaveGuard(Boolean(attempt), leaveMessage);

  function start(golfer: FixableGolfer) {
    setOpenId(golfer.id);
    setValue(golfer.handicapIndexValue ?? '');
    setError('');
    setStatus('');
  }
  function close() {
    setOpenId(undefined);
    setValue('');
    setError('');
    setAttempt(undefined);
    setConfirmDiscard(false);
  }
  function cancel() {
    if (attempt) setConfirmDiscard(true);
    else close();
  }
  /** The attempt to send: the held unconfirmed one, or a new one from the typed HI. */
  function nextAttempt(golfer: FixableGolfer): FixAttempt | undefined {
    if (attempt) return attempt;
    const input: QuickHandicapFixInput = {
      handicapIndexValue: value.trim(), expectedHandicapIndexValue: golfer.handicapIndexValue,
    };
    if (!isHandicapIndex(input.handicapIndexValue)) {
      setError('Enter a valid Handicap Index, including 0 or explicit +.');
      return undefined;
    }
    if (input.handicapIndexValue === golfer.handicapIndexValue) {
      setError('That is already this golfer\'s HI. Nothing was changed.');
      return undefined;
    }
    return { playerId: golfer.id, input, requestId: crypto.randomUUID(), revision };
  }
  async function submit(golfer: FixableGolfer) {
    if (pending.current) return;
    const current = nextAttempt(golfer);
    if (!current) return;
    setAttempt(current);
    setConfirmDiscard(false);
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const result = await onFix(golfer.id, current.input, current.requestId, current.revision, controller.signal);
      if (controller.signal.aborted) return;
      close();
      setStatus(successText(golfer, result));
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (refused(failure)) setAttempt(undefined);
      setError(failureText(failure));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function submitLabel(): string {
    if (busy) return 'Saving HI…';
    if (attempt) return 'Retry HI fix';
    return 'Save HI';
  }

  return <section className="quick-handicap-fix" aria-labelledby={`${formId}-title`}>
    <h3 id={`${formId}-title`}>Handicaps</h3>
    <ul>{golfers.map((golfer) => <li key={golfer.id}>
      <span>{golfer.displayName} · HI {shownIndex(golfer.handicapIndexValue)}</span>
      <button type="button" disabled={disabled || busy || Boolean(open)} aria-label={`Fix HI for ${golfer.displayName}`}
        onClick={() => { start(golfer); }}>Fix HI</button>
    </li>)}</ul>
    {open && <form aria-label={`Fix HI for ${open.displayName}`} aria-busy={busy}
      onSubmit={(event) => { event.preventDefault(); void submit(open); }}>
      <label>New Handicap Index for {open.displayName}
        <input required autoComplete="off" inputMode="decimal" pattern={handicapPattern} disabled={busy || Boolean(attempt)}
          value={value}
          onChange={(event) => { setValue(event.target.value); }} /></label>
      <p>Applies to the rest of this round and {open.displayName}&apos;s future rounds.</p>
      {error && <p role="alert">{error}</p>}
      {attempt && !busy && <p>This fix is held until it is confirmed. Retry to check the same fix.</p>}
      <div className="quick-actions">
        {/* A held fix can always be retried: confirming it is how the round gets unblocked. */}
        <button type="submit" disabled={busy || !attempt && disabled}>{submitLabel()}</button>
        <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
      </div>
      {confirmDiscard && <div role="alert">
        <p>Discard this fix? It may already be saved; discarding does not undo it.</p>
        <div className="quick-actions">
          <button type="button" onClick={() => { setConfirmDiscard(false); }}>Keep fix</button>
          <button type="button" onClick={close}>Discard fix</button>
        </div>
      </div>}
    </form>}
    {status && <p role="status">{status}</p>}
  </section>;
}
