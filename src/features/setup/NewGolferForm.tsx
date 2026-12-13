import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CatalogClient } from '../../client/catalog';
import { SessionExpiredError } from '../../client/events';
import { boundedText, isManualIndexInput } from '../../contracts/catalog';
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

function isExpiredSession(failure: unknown): failure is Error {
  if (failure instanceof SessionExpiredError) return true;
  return failure instanceof PrivateRequestError && failure.status === 401;
}

/**
 * "New golfer" inside the Players step: creates the catalog player and selects them, without leaving setup.
 * A retry after an unconfirmed response reuses the same request id, so it can never create the golfer twice.
 * Closing the form keeps an unconfirmed attempt and its entries; reopening offers the same retry.
 */
export function NewGolferForm({ client, players, selectedIds, disabled, onCreated, onPickExisting, onBusyChange,
  onSessionExpired }: {
  readonly client: CatalogClient;
  /** The organizer's saved golfers, to catch a golfer who already exists before creating them again. */
  readonly players: readonly PlayerProfile[];
  /** Golfers already in this event: a similar name among them is noted, not offered to add again. */
  readonly selectedIds: readonly string[];
  readonly disabled: boolean;
  readonly onCreated: (player: PlayerProfile) => void;
  readonly onPickExisting: (player: PlayerProfile) => void;
  /** True while a create request is waiting, so the workspace holds Save and Refresh. */
  readonly onBusyChange: (busy: boolean) => void;
  readonly onSessionExpired: (failure: Error) => void;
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
  // The similar-name check is for a new golfer. A retry of an unconfirmed create skips it: after a refresh, the
  // golfer it matches may be the very one that create already saved, and the retry returns that same golfer.
  const similar = unconfirmed ? [] : similarPlayers(name, players);
  const needsDifferentGolfer = similar.length > 0 && !differentGolfer;
  useEffect(() => { if (open) heading.current?.focus(); }, [open]);
  useEffect(() => () => { pending.current?.abort(); }, []);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  // A create can outlive other roster edits; the latest callbacks add to the draft as it is when it finishes.
  const created = useRef(onCreated);
  const expired = useRef(onSessionExpired);
  useLayoutEffect(() => {
    created.current = onCreated;
    expired.current = onSessionExpired;
  }, [onCreated, onSessionExpired]);
  // The trigger is disabled while the form is open, so focus goes back once it is enabled again.
  useEffect(() => {
    if (open || !returnFocus.current) return;
    returnFocus.current = false;
    trigger.current?.focus();
  }, [open]);

  /** Hides the form. An unconfirmed attempt stays, entries included, because the golfer may already exist. */
  function hide() {
    setOpen(false);
    returnFocus.current = true;
  }

  function close() {
    if (unconfirmed) hide();
    else finish();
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
    // The catalog client checks the same contract and throws before sending. Checking here first means a local
    // refusal is shown as fixable, never mistaken for an uncertain create that locks the entries.
    if (!boundedText(current.displayName)) {
      setError('Use a name of up to 100 characters, without tabs or line breaks.');
      return;
    }
    if (current.initialIndex !== undefined && !isManualIndexInput(current.initialIndex)) {
      setError('Enter a Handicap Index such as 12.4 or +1.2, or leave it blank for unknown.');
      return;
    }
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
      created.current(player);
      finish();
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (isExpiredSession(failure)) {
        expired.current(failure);
        return;
      }
      if (provesNothingCreated(failure, current, unconfirmed)) {
        // The only request for this golfer was refused, so the entries may change and the next try is new.
        attempt.current = undefined;
        setError("Couldn't add the golfer. Check the name and HI.");
        return;
      }
      // The golfer may exist already. Until a retry confirms it, the entries stay exactly as sent, so the retry
      // reuses the same request id and the server returns that golfer instead of creating a second one.
      setUnconfirmed(true);
      setError(unconfirmedMessage(failure));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  /** Clears the form after a confirmed create or a pick; nothing is left to retry. */
  function finish() {
    setUnconfirmed(false);
    attempt.current = undefined;
    setOpen(false);
    setName('');
    setIndexValue('');
    setDifferentGolfer(false);
    setError('');
    returnFocus.current = true;
  }

  function pick(player: PlayerProfile) {
    // Picking would drop an uncertain create's retry identity; the picks are disabled then, and this holds too.
    if (unconfirmed) return;
    onPickExisting(player);
    finish();
  }

  return <div className="setup-new-golfer">
    <button ref={trigger} type="button" className="button-tonal" disabled={disabled || open}
      onClick={() => { setOpen(true); }}>{unconfirmed ? 'Finish adding golfer' : '+ New golfer'}</button>
    {unconfirmed && !open && <p role="status">{name.trim()} may not have been added yet. Open it to try again.</p>}
    {open && <section className="setup-new-golfer-form" aria-labelledby={titleId} aria-busy={busy}>
      <h4 ref={heading} id={titleId} tabIndex={-1}>New golfer</h4>
      <label>Name<input maxLength={100} autoComplete="off" disabled={busy || unconfirmed} value={name}
        onChange={(event) => { setName(event.target.value); setDifferentGolfer(false); }}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void create(); } }} /></label>
      {similar.length > 0 && <div className="setup-similar" role="group" aria-label="Golfers with a similar name">
        <p role="status">Already saved? Add the golfer instead of creating them again.</p>
        <ul>{similar.slice(0, maximumSuggestions).map((player) => <li key={player.id}>
          {selectedIds.includes(player.id)
            ? <span>{player.displayName} is already in this event</span>
            : <button type="button" className="button-ghost" disabled={busy || unconfirmed}
              onClick={() => { pick(player); }}>
              Add {player.displayName} ({indexText(player)})</button>}
        </li>)}</ul>
        <label className="setup-check"><input type="checkbox" checked={differentGolfer} disabled={busy || unconfirmed}
          onChange={(event) => { setDifferentGolfer(event.target.checked); }} />
          {name.trim() || 'This golfer'} is a different person</label>
      </div>}
      <label>Handicap Index (optional)<input autoComplete="off" inputMode="decimal" disabled={busy || unconfirmed}
        value={indexValue}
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

/**
 * True only when this failure proves no golfer exists for the attempt: a 400 or 413 on its first try, for a golfer
 * sent without an HI. With an HI, createPlayer makes a second request to confirm it, so a refusal may come after
 * the golfer was created. A refusal of a retry says nothing about the earlier, uncertain try. A 429 never counts.
 */
function provesNothingCreated(failure: unknown, attempt: Attempt, earlierTryUncertain: boolean): boolean {
  if (earlierTryUncertain || attempt.initialIndex !== undefined) return false;
  if (!(failure instanceof PrivateRequestError)) return false;
  return failure.status === 400 || failure.status === 413;
}

function unconfirmedMessage(failure: unknown): string {
  if (failure instanceof PrivateRequestError && failure.status === 429) {
    return 'Too many requests. Wait a moment, then try again; the name and HI stay as sent.';
  }
  return 'The golfer may not have been created. Try again to confirm; the name and HI stay as sent.';
}

function createLabel(busy: boolean, unconfirmed: boolean): string {
  if (busy) return 'Adding…';
  if (unconfirmed) return 'Try again';
  return 'Add golfer';
}
