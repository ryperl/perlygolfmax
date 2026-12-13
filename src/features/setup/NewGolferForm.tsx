import { useEffect, useId, useRef, useState } from 'react';
import type { CatalogClient } from '../../client/catalog';
import { PrivateRequestError } from '../../client/private-request';
import type { ManualIndexInput, PlayerProfile } from '../../domain/catalog';
import { defaultManualIndex } from '../../domain/manual-index';
import { similarPlayers } from '../../domain/player-matching';
import { indexText } from './roster-labels';

/** Same rule as the catalog: optional +, then 0–99 with at most one decimal. */
const indexPattern = /^\+?(0|[1-9][0-9]?)(\.[0-9])?$/;
const maximumSuggestions = 5;

interface Attempt {
  /** The name and index the request id belongs to; a retry of the same entries reuses the id. */
  readonly key: string;
  readonly requestId: string;
  readonly displayName: string;
  readonly initialIndex?: ManualIndexInput;
}

function attemptFor(displayName: string, indexValue: string, previous: Attempt | undefined): Attempt {
  const key = JSON.stringify({ displayName, indexValue });
  if (previous?.key === key) return previous;
  const attempt = { key, requestId: crypto.randomUUID(), displayName };
  if (!indexValue) return attempt;
  return { ...attempt, initialIndex: defaultManualIndex(indexValue) };
}

/**
 * "New golfer" inside the Players step: creates the catalog player and selects them, without leaving setup.
 * A retry after an unconfirmed response reuses the same request id, so it can never create the golfer twice.
 */
export function NewGolferForm({ client, players, selectedIds, disabled, onCreated, onPickExisting }: {
  readonly client: CatalogClient;
  /** The organizer's saved golfers, to catch a golfer who already exists before creating them again. */
  readonly players: readonly PlayerProfile[];
  /** Golfers already in this event: a similar name among them is noted, not offered to add again. */
  readonly selectedIds: readonly string[];
  readonly disabled: boolean;
  readonly onCreated: (player: PlayerProfile) => void;
  readonly onPickExisting: (player: PlayerProfile) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [indexValue, setIndexValue] = useState('');
  const [differentGolfer, setDifferentGolfer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** True once a create request failed without a clear answer, so the button offers to retry the same golfer. */
  const [unconfirmed, setUnconfirmed] = useState(false);
  const returnFocus = useRef(false);
  const attempt = useRef<Attempt | undefined>(undefined);
  const pending = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const similar = similarPlayers(name, players);
  const needsDifferentGolfer = similar.length > 0 && !differentGolfer;
  useEffect(() => { if (open) heading.current?.focus(); }, [open]);
  useEffect(() => () => { pending.current?.abort(); }, []);
  // The trigger is disabled while the form is open, so focus goes back once it is enabled again.
  useEffect(() => {
    if (open || !returnFocus.current) return;
    returnFocus.current = false;
    trigger.current?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    setName('');
    setIndexValue('');
    setDifferentGolfer(false);
    setError('');
    setUnconfirmed(false);
    attempt.current = undefined;
    returnFocus.current = true;
  }

  async function create() {
    const displayName = name.trim();
    const value = indexValue.trim();
    if (!displayName || pending.current || needsDifferentGolfer) return;
    if (value && !indexPattern.test(value)) {
      setError('Enter a Handicap Index such as 12.4 or +1.2, or leave it blank for unknown.');
      return;
    }
    const current = attemptFor(displayName, value, attempt.current);
    attempt.current = current;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const player = current.initialIndex
        ? await client.createPlayer(current.displayName, current.requestId, controller.signal, current.initialIndex)
        : await client.createPlayer(current.displayName, current.requestId, controller.signal);
      if (controller.signal.aborted) return;
      onCreated(player);
      close();
    } catch (failure) {
      if (controller.signal.aborted) return;
      const throttled = failure instanceof PrivateRequestError && failure.status === 429;
      setUnconfirmed(true);
      setError(throttled
        ? 'Too many requests. Wait a moment, then try again. Your entries are kept.'
        : 'The golfer may not have been created. Your entries are kept; try again to confirm.');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function pick(player: PlayerProfile) {
    onPickExisting(player);
    close();
  }

  return <div className="setup-new-golfer">
    <button ref={trigger} type="button" className="button-tonal" disabled={disabled || open}
      onClick={() => { setOpen(true); }}>+ New golfer</button>
    {open && <section className="setup-new-golfer-form" aria-labelledby={titleId} aria-busy={busy}>
      <h4 ref={heading} id={titleId} tabIndex={-1}>New golfer</h4>
      <label>Name<input maxLength={100} autoComplete="off" disabled={busy} value={name}
        onChange={(event) => { setName(event.target.value); setDifferentGolfer(false); }}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void create(); } }} /></label>
      {similar.length > 0 && <div className="setup-similar" role="group" aria-label="Golfers with a similar name">
        <p role="status">Already saved? Add the golfer instead of creating them again.</p>
        <ul>{similar.slice(0, maximumSuggestions).map((player) => <li key={player.id}>
          {selectedIds.includes(player.id)
            ? <span>{player.displayName} is already in this event</span>
            : <button type="button" className="button-ghost" disabled={busy} onClick={() => { pick(player); }}>
              Add {player.displayName} ({indexText(player)})</button>}
        </li>)}</ul>
        <label className="setup-check"><input type="checkbox" checked={differentGolfer} disabled={busy}
          onChange={(event) => { setDifferentGolfer(event.target.checked); }} />
          {name.trim() || 'This golfer'} is a different person</label>
      </div>}
      <label>Handicap Index (optional)<input autoComplete="off" inputMode="decimal" disabled={busy} value={indexValue}
        onChange={(event) => { setIndexValue(event.target.value); }}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void create(); } }} /></label>
      <p className="setup-hint">Blank stays unknown, never zero. A typed index is a manual observation.</p>
      {error && <p role="alert">{error}</p>}
      <div className="setup-new-golfer-actions">
        <button type="button" className="button-primary" disabled={busy || !name.trim() || needsDifferentGolfer}
          onClick={() => { void create(); }}>{createLabel(busy, unconfirmed)}</button>
        <button type="button" className="button-ghost" disabled={busy} onClick={close}>Cancel</button>
      </div>
    </section>}
  </div>;
}

function createLabel(busy: boolean, unconfirmed: boolean): string {
  if (busy) return 'Adding…';
  if (unconfirmed) return 'Try again';
  return 'Add golfer';
}
