import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CatalogClient } from '../../client/catalog';
import { EventChangedError, SessionExpiredError } from '../../client/events';
import type { PlayerProfile } from '../../domain/catalog';
import type { PlayerDeletionResult, PlayerUsage } from '../../domain/player-removal';

/**
 * Pacing for the automatic deletion check. Each request already checks several pages on the
 * server, and the organizer's catalog writes are limited to 60 a minute.
 */
export interface RemovalPacing {
  readonly spacingMs: number;
}

const defaultPacing: RemovalPacing = { spacingMs: 1_500 };

/** Resolves after `ms`, or straight away when the signal aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (ms <= 0 || signal.aborted) { resolve(); return; }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

function failureMessage(failure: unknown): string {
  if (failure instanceof SessionExpiredError) return failure.message;
  if (failure instanceof EventChangedError) {
    return 'The player changed or another removal is in progress. Refresh the catalog and start again.';
  }
  return 'The change was not confirmed. Retry the same action.';
}

function progressMessage(result: PlayerDeletionResult | undefined): string {
  if (!result) return 'Starting deletion…';
  if (result.state === 'waiting') {
    const seconds = String(result.checkAfterSeconds ?? 0);
    return `Waiting about ${seconds} seconds for round saves that started before the archive to finish…`;
  }
  return `Checking that no event uses this player (${String(result.checked)} saved records checked)…`;
}

function usageLabel(usage: PlayerUsage): string {
  const kind = usage.quickRound ? 'Quick round' : 'event';
  if (usage.status === 'deleting') return `An ${kind} that is being deleted`;
  return `${usage.eventName ?? 'An unnamed event'} (${usage.status} ${kind})`;
}

function archiveHint(player: PlayerProfile): string {
  if (player.archivedAt === undefined) {
    return 'Hides this player from new rounds, for example a duplicate. Rounds that already use them are unchanged.'
      + ' You can restore them later.';
  }
  const day = player.archivedAt.slice(0, 10);
  return `Archived ${day}. Hidden from new rounds; rounds that already use this player still show their name and scores.`;
}

/**
 * Describes the state the server returned, not the one requested: a replayed request returns the
 * player as it is now, which may differ if someone changed it since.
 */
function archiveNotice(wasArchived: boolean, nowArchived: boolean): string {
  if (nowArchived === wasArchived) {
    const state = nowArchived ? 'archived' : 'active';
    return `Your request was saved earlier, but the player has changed since and is currently ${state}.`;
  }
  if (nowArchived) return 'Player archived. They are hidden from new rounds; rounds that already use them are unchanged.';
  return 'Player restored. They can be picked for new rounds again.';
}

interface ArchiveAttempt {
  readonly action: 'archive' | 'restore';
  readonly player: PlayerProfile;
  readonly requestId: string;
}

function archiveButtonLabel(attempt: ArchiveAttempt | undefined, archived: boolean): string {
  if (attempt?.action === 'archive') return 'Retry archive';
  if (attempt?.action === 'restore') return 'Retry restore';
  return archived ? 'Restore player' : 'Archive player';
}

interface PlayerRemovalProps {
  readonly client: CatalogClient;
  readonly player: PlayerProfile;
  readonly disabled: boolean;
  readonly onChanged: (player: PlayerProfile) => void;
  readonly onDeleted: (playerId: string) => void;
  readonly onBusy: (busy: boolean) => void;
  /**
   * True while closing the editor would lose something: a typed confirmation, or an archive or
   * deletion that was sent but not confirmed and may already have been saved.
   */
  readonly onPendingChange?: (pending: boolean) => void;
  readonly pacing?: RemovalPacing;
}

/**
 * Archive, restore and permanent deletion of one saved player. Delete needs the player archived
 * first: the archive stops new rounds from picking the player while the server checks that
 * nothing still uses them.
 */
export function PlayerRemoval({ client, player, disabled, onChanged, onDeleted, onBusy, onPendingChange,
  pacing = defaultPacing }: PlayerRemovalProps) {
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [deletionRunning, setDeletionRunning] = useState(false);
  const busy = archiveBusy || deletionRunning;
  // A sent archive or restore, kept unchanged until confirmed so a retry replays exactly it.
  const [archiveAttempt, setArchiveAttempt] = useState<ArchiveAttempt>();
  const archiveUnconfirmed = archiveAttempt !== undefined;
  const [deletionPending, setDeletionPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const controller = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => { controller.current?.abort(); }, []);
  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  const pending = archiveUnconfirmed || deletionPending;
  useEffect(() => { onPendingChange?.(pending); }, [pending, onPendingChange]);
  const archived = player.archivedAt !== undefined;

  async function changeArchive() {
    if (busy) return;
    const attempt = archiveAttempt ?? { action: archived ? 'restore' : 'archive', player, requestId: crypto.randomUUID() };
    setArchiveAttempt(attempt);
    const abort = new AbortController();
    controller.current = abort;
    setArchiveBusy(true); setError(''); setNotice('');
    try {
      const updated = attempt.action === 'restore'
        ? await client.restorePlayer(attempt.player, attempt.requestId, abort.signal)
        : await client.archivePlayer(attempt.player, attempt.requestId, abort.signal);
      if (abort.signal.aborted) return;
      setArchiveAttempt(undefined);
      setNotice(archiveNotice(attempt.action === 'restore', updated.archivedAt !== undefined));
      onChanged(updated);
    } catch (failure) {
      if (abort.signal.aborted) return;
      setError(failureMessage(failure));
      // A conflict is a definite refusal: after Refresh, start a new action on the latest revision.
      // Any other failure may have been saved, so the attempt stays for an exact retry.
      if (failure instanceof EventChangedError) setArchiveAttempt(undefined);
    } finally {
      if (!abort.signal.aborted) setArchiveBusy(false);
    }
  }

  return <section className="catalog-form player-removal" aria-label="Archive or delete player">
    <h4>{archived ? 'Archived player' : 'Archive player'}</h4>
    <p className="catalog-hint">{archiveHint(player)}</p>
    <button type="button" className="catalog-secondary" disabled={disabled || busy}
      onClick={() => { void changeArchive(); }}>
      {archiveButtonLabel(archiveAttempt, archived)}</button>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {archived && <PlayerDeletion client={client} player={player} disabled={disabled || busy} pacing={pacing}
      onChanged={onChanged} onDeleted={onDeleted} onBusy={setDeletionRunning} onPendingChange={setDeletionPending} />}
  </section>;
}

interface PlayerDeletionProps {
  readonly client: CatalogClient;
  readonly player: PlayerProfile;
  readonly disabled: boolean;
  readonly pacing: RemovalPacing;
  readonly onChanged: (player: PlayerProfile) => void;
  readonly onDeleted: (playerId: string) => void;
  readonly onBusy: (busy: boolean) => void;
  readonly onPendingChange: (pending: boolean) => void;
}

function PlayerDeletion(props: PlayerDeletionProps) {
  // Keyed by player only: deletion steps change the revision, and a retry must keep the request
  // it started with. A new deletion after Cancel uses the latest revision.
  return <PlayerDeletionForm key={props.player.id} {...props} />;
}

function PlayerDeletionForm({ client, player, disabled, pacing, onChanged, onDeleted, onBusy,
  onPendingChange }: PlayerDeletionProps) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PlayerDeletionResult>();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [error, setError] = useState('');
  // The player as it was when deletion started: retries must send the same revision and request ID.
  const [started, setStarted] = useState<{ readonly player: PlayerProfile; readonly requestId: string }>();
  const controller = useRef<AbortController | undefined>(undefined);
  // The revision the editor holds now, read by background work that outlives this render.
  const currentRevision = useRef(player.etag);
  useLayoutEffect(() => { currentRevision.current = player.etag; }, [player.etag]);
  const id = useId();
  useEffect(() => () => { controller.current?.abort(); }, []);
  useEffect(() => { onBusy(running); }, [running, onBusy]);
  const refused = result?.state === 'in-use';
  // A sent deletion stays unconfirmed until it is refused or deleted; before sending, a typed name is a draft.
  const pending = started ? !refused : open && confirmation !== '';
  useEffect(() => { onPendingChange(pending); }, [pending, onPendingChange]);
  // Restoring the player removes this form; nothing of it is pending any more.
  useEffect(() => () => { onPendingChange(false); }, [onPendingChange]);

  type DeletionRequest = { readonly player: PlayerProfile; readonly requestId: string };

  /**
   * Runs one deletion from start to finish as a single busy operation. `prepare` may first read
   * what to send; cancelling aborts it too, so a late read can never start a deletion.
   */
  async function run(prepare: (signal: AbortSignal) => Promise<DeletionRequest>) {
    if (running) return;
    // Stops the previous run's background read, so it cannot republish a player this run deletes.
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const stopped = () => abort.signal.aborted;
    setRunning(true); setError(''); setConfirmDiscard(false);
    try {
      const request = await prepare(abort.signal);
      if (stopped()) return;
      setStarted(request);
      // A new check must not keep showing the last refusal: if this one is lost, Retry must replay it.
      setResult(undefined);
      for (;;) {
        const next = await client.deletePlayer(request.player, confirmation, request.requestId, abort.signal);
        if (stopped()) return;
        setResult(next);
        if (next.state === 'deleted') { onDeleted(player.id); return; }
        if (next.state === 'in-use') {
          // In the background: a slow read must not hold the panel busy after a final answer.
          void shareLatestRevision(abort.signal);
          return;
        }
        const waitMs = next.state === 'waiting' ? (next.checkAfterSeconds ?? 0) * 1000 : pacing.spacingMs;
        await pause(waitMs, abort.signal);
        if (stopped()) return;
      }
    } catch (failure) {
      if (!stopped()) setError(failureMessage(failure));
    } finally {
      if (!stopped()) setRunning(false);
    }
  }

  /**
   * The check changed the player's revision on the server. Hand the latest one to the editor so
   * Restore, or a new deletion after Cancel, does not fail on this panel's own earlier request.
   */
  async function shareLatestRevision(signal: AbortSignal) {
    const revisionWhenAsked = currentRevision.current;
    try {
      const latest = await client.player(player.id, signal);
      // Skip it if the editor received a newer profile meanwhile, for example from a rename.
      const superseded = currentRevision.current !== revisionWhenAsked;
      if (!signal.aborted && !superseded) onChanged(latest);
    } catch {
      // The refusal stands either way; a stale revision only means Refresh is needed before Restore.
    }
  }

  /** After a refusal the server has cleared nothing, so a later check is a new request on the latest revision. */
  function checkAgain() {
    void run(async (signal) => {
      const latest = await client.player(player.id, signal);
      return { player: latest, requestId: crypto.randomUUID() };
    });
  }

  function cancel() {
    controller.current?.abort();
    setOpen(false); setConfirmation(''); setStarted(undefined); setResult(undefined); setError('');
    setConfirmDiscard(false);
  }

  /** A sent deletion that was neither refused nor confirmed may already have happened on the server. */
  const unconfirmed = started !== undefined && !refused;
  function requestCancel() {
    if (unconfirmed) setConfirmDiscard(true);
    else cancel();
  }

  function submitLabel(): string {
    if (running) return 'Deleting…';
    if (started) return 'Retry deletion';
    return 'Permanently delete player';
  }

  if (!open) {
    return <button type="button" className="player-deletion-trigger" disabled={disabled}
      onClick={() => { setOpen(true); }}>Permanently delete {player.displayName}</button>;
  }
  return <form className="catalog-form player-deletion-form" aria-label={`Permanently delete ${player.displayName}`}
    onSubmit={(event) => {
      event.preventDefault();
      const request = started ?? { player, requestId: crypto.randomUUID() };
      void run(() => Promise.resolve(request));
    }}>
    <p id={`${id}-warning`}>Permanently removes this player from the catalog. This cannot be undone.
      Only a player that no event, round, score, game, team, purse or audit uses can be deleted;
      the server checks first.</p>
    <label htmlFor={id}>Type {player.displayName} to confirm</label>
    <input id={id} value={confirmation} maxLength={100} disabled={running || started !== undefined}
      aria-describedby={`${id}-warning`} onChange={(event) => { setConfirmation(event.target.value); }} />
    {running && <p role="status">{progressMessage(result)}</p>}
    {error && <p role="alert">{error}</p>}
    {refused && <div role="alert" className="player-deletion-refusal">
      <p>Not deleted. {player.displayName} is still used, so they stay archived.</p>
      {result.usedBy && result.usedBy.length > 0 && <ul>{result.usedBy.map((usage) =>
        <li key={usage.eventId}>{usageLabel(usage)}</li>)}</ul>}
      {result.moreMayExist && <p>Other events may use this player too.</p>}
      <p>To free the player, permanently delete those rounds (Organizer, Quick rounds, archived), then check again.</p>
    </div>}
    <div className="catalog-toolbar">
      {!refused && <button type="submit" className="catalog-danger"
        disabled={running || disabled || confirmation !== player.displayName}>
        {submitLabel()}</button>}
      {refused && <button type="button" disabled={running || disabled}
        onClick={checkAgain}>Check again</button>}
      {!running && !confirmDiscard && <button type="button" onClick={requestCancel}>Cancel deletion</button>}
    </div>
    {confirmDiscard && !running && <div className="catalog-confirm" role="alert">
      <p>This deletion was sent but not confirmed, so the player may already be deleted. Cancelling cannot undo
        that. Retry deletion to find out for sure.</p>
      <div className="catalog-toolbar">
        <button type="button" onClick={() => { setConfirmDiscard(false); }}>Keep deletion</button>
        <button type="button" onClick={cancel}>Discard and cancel</button>
      </div>
    </div>}
  </form>;
}
