import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { QuickRoundClient } from '../../client/quick-round';
import { PrivateRequestError } from '../../client/private-request';
import { isPublicPlayerInput } from '../../contracts/quick-round';
import type { PublicPlayerInput, QuickPlayer } from '../../domain/quick-round';
import { similarPlayers } from '../../domain/player-matching';

/** Enough suggestions to spot the golfer without pushing the form off a phone screen. */
const maximumSuggestions = 5;

export function PublicPlayerForm({ create, disabled, available = true, savedPlayers = [], onCreated, onPickExisting,
  onBlockingChange }: {
  readonly create: QuickRoundClient['createPlayer'];
  readonly disabled: boolean;
  readonly available?: boolean;
  /** The whole saved directory, so a golfer who already exists can be picked instead of created again. */
  readonly savedPlayers?: readonly QuickPlayer[];
  readonly onCreated: (player: QuickPlayer) => void;
  readonly onPickExisting?: (player: QuickPlayer) => void;
  readonly onBlockingChange: (blocked: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [index, setIndex] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const [attempt, setAttempt] = useState<{ readonly id: string; readonly input: PublicPlayerInput }>();
  const [knownRejected, setKnownRejected] = useState(false);
  const [differentGolfer, setDifferentGolfer] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const created = useRef(onCreated);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const title = useId();
  const dirty = open && (name !== '' || index !== '' || Boolean(attempt));
  const entriesLocked = Boolean(attempt) && !knownRejected;
  // Once a creation is in flight the name is fixed, so the duplicate question was already answered.
  const similar = entriesLocked ? [] : similarPlayers(name, savedPlayers);
  const needsDifferentGolfer = similar.length > 0 && !differentGolfer;
  const blocked = open;
  useLayoutEffect(() => { created.current = onCreated; }, [onCreated]);
  useEffect(() => { onBlockingChange(blocked); return () => { onBlockingChange(false); }; }, [blocked, onBlockingChange]);
  useEffect(() => { if (open) heading.current?.focus(); }, [open]);
  // The trigger is disabled while the form is open (and briefly after, until the round view
  // unblocks), so focus returns once it can actually take it.
  useEffect(() => {
    const button = trigger.current;
    if (open || !returnFocus.current || !button || button.disabled || button.hidden) return;
    returnFocus.current = false;
    button.focus();
  }, [open, disabled, available]);
  useEffect(() => () => { pending.current?.abort(); }, []);
  useEffect(() => {
    if (!dirty) return;
    const leaveMessage = 'Discard new-player entries and leave? An unconfirmed creation may already exist. Stay and retry to confirm it.';
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    const previousHash = window.location.hash;
    const navigate = (event: HashChangeEvent) => {
      if (window.location.hash === previousHash) return;
      if (!window.confirm(leaveMessage)) {
        event.stopImmediatePropagation();
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${previousHash}`);
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('hashchange', navigate, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('hashchange', navigate, true);
    };
  }, [dirty]);

  function close() {
    setOpen(false); setName(''); setIndex(''); setAttempt(undefined); setKnownRejected(false); setError(''); setConfirmClose(false);
    setDifferentGolfer(false);
    returnFocus.current = true;
  }
  async function submit() {
    if (!create || !attempt && (disabled || !available) || pending.current || needsDifferentGolfer) return;
    const input = { displayName: name.trim(), handicapIndexValue: index.trim() };
    if (!isPublicPlayerInput(input)) { setError('Enter a name and a valid Handicap Index, including 0 or explicit +.'); return; }
    const changed = attempt && (attempt.input.displayName !== input.displayName || attempt.input.handicapIndexValue !== input.handicapIndexValue);
    const current = !attempt || changed && knownRejected ? { id: crypto.randomUUID(), input } : attempt;
    setAttempt(current);
    const controller = new AbortController();
    pending.current = controller; setBusy(true); setError('');
    try {
      const player = await create(current.input, current.id, controller.signal);
      if (!controller.signal.aborted) { created.current(player); close(); }
    } catch (failure) {
      if (!controller.signal.aborted) {
        // Validation/quota rejection happens before creation; uncertain responses must retain the exact attempt.
        setKnownRejected((!attempt || knownRejected) && failure instanceof PrivateRequestError && [400, 413, 429].includes(failure.status));
        setError(failure instanceof PrivateRequestError && failure.status === 429
          ? 'Too many requests. Wait before retrying. Your entries are kept.'
          : 'Player creation is not confirmed. Your entries are kept. Retry before creating another player.');
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function pickExisting(player: QuickPlayer) {
    onPickExisting?.(player);
    close();
  }
  function changeName(value: string) {
    setName(value);
    setDifferentGolfer(false);
  }
  return <div className="quick-new-player" hidden={!available && !open}>
    <button ref={trigger} type="button" hidden={!available} disabled={disabled || open || !create} onClick={() => { setOpen(true); }}>New player</button>
    {open && <section className="quick-new-player-form" role="dialog" aria-labelledby={title} aria-busy={busy}>
      <h3 ref={heading} id={title} tabIndex={-1}>New shared player</h3>
      <p>Manual GHIN entry, not verified. Creating a player does not save the round.</p>
      <form aria-label="Create shared player" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <label>Name<input required maxLength={100} autoComplete="off" disabled={busy || entriesLocked} value={name}
          onChange={(event) => { changeName(event.target.value); }} /></label>
        {similar.length > 0 && <SimilarGolfers matches={similar} typedName={name.trim()} disabled={busy}
          differentGolfer={differentGolfer} onDifferentGolfer={setDifferentGolfer}
          {...(onPickExisting ? { onPick: pickExisting } : {})} />}
        <label>GHIN Handicap Index (as entered)<input required autoComplete="off" pattern={'\\+?(0|[1-9][0-9]?)(\\.[0-9])?'}
          disabled={busy || entriesLocked} value={index} onChange={(event) => { setIndex(event.target.value); }} /></label>
        {error && <p role="alert">{error}</p>}
        {attempt && !busy && !knownRejected && <p>These entries are held while creation is unconfirmed. Retry to confirm the same player.</p>}
        <div className="quick-actions">
          <button type="submit" disabled={!create || !attempt && (disabled || !available) || busy || needsDifferentGolfer}>{busy ? 'Creating…' : attempt ? 'Retry player creation' : 'Create player'}</button>
          <button type="button" disabled={busy} onClick={() => { if (dirty) setConfirmClose(true); else close(); }}>Cancel new player</button>
        </div>
      </form>
      {confirmClose && <div role="alert">
        <p>Discard these entries? An unconfirmed creation may already exist; discarding does not undo it.</p>
        <div className="quick-actions"><button type="button" onClick={() => { setConfirmClose(false); }}>Keep entries</button>
          <button type="button" onClick={close}>Discard entries</button></div>
      </div>}
    </section>}
  </div>;
}

/**
 * Saved golfers whose name matches what is being typed. Most duplicates come from golfers
 * creating themselves again instead of picking their saved name, so offer the pick first.
 */
function SimilarGolfers({ matches, typedName, disabled, differentGolfer, onDifferentGolfer, onPick }: {
  readonly matches: readonly QuickPlayer[];
  readonly typedName: string;
  readonly disabled: boolean;
  readonly differentGolfer: boolean;
  readonly onDifferentGolfer: (different: boolean) => void;
  readonly onPick?: (player: QuickPlayer) => void;
}) {
  const shown = matches.slice(0, maximumSuggestions);
  const hidden = matches.length - shown.length;
  return <section className="quick-similar-golfers" aria-label="Saved golfers with a similar name">
    <p role="status">Already saved? Pick the golfer instead of creating them again.</p>
    <ul>{shown.map((player) => <li key={player.id}>
      {onPick
        ? <button type="button" disabled={disabled} onClick={() => { onPick(player); }}>
          Use {player.displayName} <span>(HI {player.handicapIndexValue ?? 'unknown'})</span></button>
        : <span>{player.displayName} (HI {player.handicapIndexValue ?? 'unknown'})</span>}
    </li>)}</ul>
    {hidden > 0 && <p>{hidden} more {hidden === 1 ? 'golfer matches' : 'golfers match'}. Keep typing to narrow the list.</p>}
    <label className="quick-different-golfer"><input type="checkbox" disabled={disabled} checked={differentGolfer}
      onChange={(event) => { onDifferentGolfer(event.target.checked); }} />
      {typedName || 'This golfer'} is a different person from these saved golfers</label>
  </section>;
}
