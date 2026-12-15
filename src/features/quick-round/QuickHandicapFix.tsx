import { useEffect, useId, useRef, useState } from 'react';
import { isHandicapIndex } from '../../contracts/catalog';
import { EventChangedError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import type { QuickHandicapFixInput, QuickHandicapFixResult } from '../../domain/quick-round';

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
}

/** One unconfirmed fix, kept so a retry after an uncertain answer repeats the same request. */
interface FixAttempt {
  readonly playerId: string;
  readonly input: QuickHandicapFixInput;
  readonly requestId: string;
  readonly revision: string;
}

const handicapPattern = '\\+?(0|[1-9][0-9]?)(\\.[0-9])?';

function shownIndex(value: string | null): string {
  return value ?? 'unknown';
}

function sameAttempt(attempt: FixAttempt | undefined, playerId: string, input: QuickHandicapFixInput,
  revision: string): boolean {
  if (!attempt || attempt.playerId !== playerId || attempt.revision !== revision) return false;
  return attempt.input.handicapIndexValue === input.handicapIndexValue
    && attempt.input.expectedHandicapIndexValue === input.expectedHandicapIndexValue;
}

/** A refusal (409) changed nothing for that request, so a new request ID is safe; anything else may have saved. */
function refused(failure: unknown): boolean {
  if (failure instanceof EventChangedError) return true;
  return failure instanceof PrivateRequestError && [400, 409, 426, 429].includes(failure.status);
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
export function QuickHandicapFix({ golfers, revision, disabled, onFix }: QuickHandicapFixProps) {
  const [openId, setOpenId] = useState<string>();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [attempt, setAttempt] = useState<FixAttempt>();
  const pending = useRef<AbortController | null>(null);
  const formId = useId();
  useEffect(() => () => { pending.current?.abort(); }, []);
  const open = golfers.find((golfer) => golfer.id === openId);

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
  }
  async function submit(golfer: FixableGolfer) {
    if (pending.current) return;
    const input: QuickHandicapFixInput = {
      handicapIndexValue: value.trim(), expectedHandicapIndexValue: golfer.handicapIndexValue,
    };
    if (!isHandicapIndex(input.handicapIndexValue)) {
      setError('Enter a valid Handicap Index, including 0 or explicit +.');
      return;
    }
    if (input.handicapIndexValue === golfer.handicapIndexValue) {
      setError('That is already this golfer\'s HI. Nothing was changed.');
      return;
    }
    const current = sameAttempt(attempt, golfer.id, input, revision) && attempt
      ? attempt
      : { playerId: golfer.id, input, requestId: crypto.randomUUID(), revision };
    setAttempt(current);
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
        <input required autoComplete="off" inputMode="decimal" pattern={handicapPattern} disabled={busy} value={value}
          onChange={(event) => { setValue(event.target.value); }} /></label>
      <p>Applies to the rest of this round and {open.displayName}&apos;s future rounds.</p>
      {error && <p role="alert">{error}</p>}
      <div className="quick-actions">
        <button type="submit" disabled={disabled || busy}>{submitLabel()}</button>
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
      </div>
    </form>}
    {status && <p role="status">{status}</p>}
  </section>;
}
