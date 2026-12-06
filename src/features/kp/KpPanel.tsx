import { useEffect, useRef, useState } from 'react';
import type { KpDecision, KpEntry, KpSelection } from '../../domain/kp';
import { calculateKp, calculateKpPayout, canReplaceStaleKp, kpContext } from '../../domain/kp';
import type { RoundScores } from '../../domain/scoring';
import { scorePermissions } from '../../domain/scoring';
import { KpGroupEntry } from './KpGroupEntry';
import type { KpSheetGolfer } from './kp-sheet-state';
import { kpEntryLabel } from './kp-presentation';
import { KpHoleCard } from './KpHoleCard';
import { KpEntriesToggle } from './KpEntriesToggle';
import { canToggleKpEntries, unfinishedParThrees } from './kp-close-guard';

export function KpPanel({ round, busy, dirty, groupNumber, holeNumber, onGroup, onHole, onEdit, draftFor,
  onSave, onDiscard, onManage, onPendingChange, onReview, onUseSaved }: {
  readonly round: RoundScores;
  readonly busy: boolean;
  readonly dirty: boolean;
  readonly groupNumber: number;
  readonly holeNumber: number;
  readonly onGroup: (number: number) => void;
  readonly onHole: (number: number) => void;
  readonly onEdit: (playerId: string, value: KpEntry | null) => void;
  readonly draftFor: (playerId: string) => {
    readonly value: KpEntry | null | undefined;
    readonly savedValue: KpEntry | null | undefined;
    readonly dirty: boolean;
    readonly conflict: boolean;
    readonly canReview: boolean;
  };
  readonly onSave: () => void;
  readonly onDiscard: () => void;
  readonly onManage: (selection: KpSelection, etag: string | null, requestId: string) => Promise<void>;
  readonly onPendingChange: (pending: boolean) => void;
  readonly onReview: (playerId: string) => void;
  readonly onUseSaved: (playerId: string) => void;
}) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const attempt = useRef<{ readonly selection: KpSelection; readonly etag: string | null; readonly id: string } | null>(null);
  // Closing or reopening removes the focused button. Focus waits on the status line, then moves to the
  // toggle once the saved status matches, or to Retry if the request fails.
  const [toggleFocusFor, setToggleFocusFor] = useState<'open' | 'closed' | null>(null);
  const stateLine = useRef<HTMLParagraphElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!error || toggleFocusFor === null) return;
    retryButton.current?.focus();
    setToggleFocusFor(null);
  }, [error, toggleFocusFor]);
  const permission = scorePermissions(round);
  const owner = permission.role === 'owner' && round.eventStatus === 'active';
  const canToggleEntries = canToggleKpEntries(round);
  const results = calculateKp(round);
  const eligible = round.layout.filter((hole) => hole.par === 3);
  const payout = round.kpPot ? calculateKpPayout(round, round.kpPot.amountMinor) : null;
  async function manage(selection?: KpSelection) {
    if (busy || pending || dirty) return;
    if (!attempt.current && selection) attempt.current = { selection, etag: round.kp?.etag ?? null, id: crypto.randomUUID() };
    const request = attempt.current;
    if (!request) return;
    onPendingChange(true);
    setPending(true);
    setError('');
    try { await onManage(request.selection, request.etag, request.id); attempt.current = null; onPendingChange(false); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'KP settings were not confirmed. Refresh and retry.'); }
    finally { setPending(false); }
  }
  const locked = busy || pending || dirty || attempt.current !== null;
  const group = round.groups.find((entry) => entry.number === groupNumber);
  function canEnter(playerId: string): boolean {
    return round.kp?.status === 'open' && permission.writePlayerIds.includes(playerId);
  }
  const golfers = sheetGolfers(round, group?.playerIds ?? [], draftFor, canEnter);
  return <section className="kp-panel" aria-label="KP Competition">
    <h2>KP Competition</h2>
    {round.kpEnabled !== true ? <p role="status">KP entry is temporarily unavailable in this app version.</p> : !eligible.length
      ? <p role="status">No par 3 holes in the saved default tee. KP is not configurable.</p>
      : !round.kp ? <>{owner && <button disabled={locked} onClick={() => { void manage({
        version: 1, context: kpContext(round.layout, round.cards.map((card) => card.playerId), round.kpCaptureIdentity), status: 'open', decisions: [],
      }); }}>Configure KP Competition</button>}<p>KP is not configured. The organizer can enable it without unlocking ordinary scores.</p></>
        : results.status === 'unavailable' ? <StaleKp round={round} owner={owner} locked={locked} onSetUpAgain={(selection) => {
          void manage(selection);
        }} />
          : <>
            <p ref={stateLine} tabIndex={-1} role="status" className="kp-panel-state">{round.kp.status === 'open' ? 'Entries open' : 'Entries closed'}</p>
            {!round.kpPot && owner && <p>No KP pot configured.</p>}
            {/* Keyed by saved status: a refresh that closes or reopens KP starts the confirmation over. */}
            {canToggleEntries && <KpEntriesToggle key={round.kp.status} status={round.kp.status} unfinishedHoles={unfinishedParThrees(round)}
              disabled={locked} focusWhenSaved={toggleFocusFor} onFocused={() => { setToggleFocusFor(null); }}
              onToggle={(status) => {
                if (!round.kp) return;
                setToggleFocusFor(status);
                stateLine.current?.focus();
                void manage({ version: 1, context: round.kp.context, status, decisions: [] });
              }} />}
            <div className="kp-actions">
              <label>KP group<select disabled={busy || dirty} value={groupNumber} onChange={(event) => { onGroup(Number(event.target.value)); }}>
                {round.groups.map((entry) => <option key={entry.number} value={entry.number}>Group {entry.number}</option>)}
              </select></label>
              <label>KP hole<select disabled={busy || dirty} value={eligible.some((hole) => hole.number === holeNumber) ? holeNumber : ''}
                onChange={(event) => { onHole(Number(event.target.value)); }}>
                <option value="" disabled>Select a par 3</option>
                {eligible.map((hole) => <option key={hole.number} value={hole.number}>Hole {hole.number}</option>)}
              </select></label>
            </div>
            {eligible.some((hole) => hole.number === holeNumber) && <article aria-label="KP entry group" className="kp-group-entries">
              <header className="kp-group-heading">
                <div className="kp-ticket-pin" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="M6 21V3l13 4-13 4M3 21h7" /></svg>
                  <strong>{holeNumber}</strong>
                </div>
                <div><h3>Hole {holeNumber} · Group {groupNumber}</h3>
                  <p>{group?.playerIds.length ?? 0} {group?.playerIds.length === 1 ? 'golfer' : 'golfers'}</p></div>
              </header>
              <div className="kp-group-entry-row">
                <KpGroupEntry holeNumber={holeNumber} golfers={golfers} disabled={busy}
                  readOnly={!golfers.some((golfer) => golfer.editable)} onChange={onEdit} />
              </div>
              {group?.playerIds.map((playerId) => {
                const card = round.cards.find((entry) => entry.playerId === playerId);
                const draft = draftFor(playerId);
                if (!card || !draft.conflict) return null;
                return <div key={playerId} className="kp-entry-conflict">
                  <p role="alert">{card.displayName}'s hole changed. Saved KP: {kpEntryLabel(draft.savedValue)} · Intended KP: {kpEntryLabel(draft.value)}.
                    Refresh saved round before reviewing. A distance-only review preserves the current saved strokes.</p>
                  <button disabled={busy || !draft.canReview} onClick={() => { onReview(playerId); }}>Review KP for {card.displayName}</button>
                  <button disabled={busy} onClick={() => { onUseSaved(playerId); }}>Use saved hole for {card.displayName}</button>
                </div>;
              })}
              {dirty && <div className="kp-entry-footer"><div className="kp-actions">
                <button className="kp-save-entries" disabled={busy || round.kp.status !== 'open'} onClick={onSave}>Save KP entries</button>
                <button disabled={busy} onClick={onDiscard}>Discard all round drafts</button>
              </div>
              <p role="status">Unsaved round drafts · Saves scores and KP together.</p></div>}
            </article>}
            {results.holes.map((hole) => {
              const amount = payout?.holes.find((entry) => entry.number === hole.number)?.amountMinor;
              return <KpHoleCard key={hole.number} round={round} hole={hole} payout={payout}>
                {owner && round.kp?.status === 'closed' && hole.closestPlayerIds.length > 1 && amount !== undefined && <KpTie
                  key={`${hole.proof}:${String(amount)}`} ids={hole.closestPlayerIds} round={round} amount={amount}
                  disabled={locked} onResolve={(kind, playerIds, extraCentPlayerIds) => {
                    if (!round.kp) return;
                    const decision: KpDecision = { holeNumber: hole.number, proof: hole.proof, kind, playerIds, holeAmountMinor: amount, extraCentPlayerIds };
                    void manage({ version: 1, context: round.kp.context, status: 'closed',
                      decisions: [...round.kp.decisions.filter((entry) => entry.holeNumber !== hole.number
                        && results.holes.some((current) => current.number === entry.holeNumber && current.proof === entry.proof
                          && payout?.holes.some((prize) => prize.number === entry.holeNumber && prize.amountMinor === entry.holeAmountMinor))), decision] });
                  }} />}
              </KpHoleCard>;
            })}
          </>}
    {error && <><p role="alert">{error}</p><p>Discarding intent does not undo a request that may already have committed. Refresh to review saved state.</p>
      <button ref={retryButton} disabled={pending || busy || dirty} onClick={() => { void manage(); }}>Retry same KP request</button>
      <button disabled={pending || busy} onClick={() => { attempt.current = null; setError(''); onPendingChange(false); }}>Discard unconfirmed KP management intent</button></>}
  </section>;
}

/** The group's golfers for the KP sheet, each with their staged draft or saved entry. */
function sheetGolfers(round: RoundScores, playerIds: readonly string[],
  draftFor: (playerId: string) => {
    readonly value: KpEntry | null | undefined;
    readonly savedValue: KpEntry | null | undefined;
    readonly dirty: boolean;
  },
  canEnter: (playerId: string) => boolean): readonly KpSheetGolfer[] {
  const golfers: KpSheetGolfer[] = [];
  for (const playerId of playerIds) {
    const card = round.cards.find((entry) => entry.playerId === playerId);
    if (!card) continue;
    const draft = draftFor(playerId);
    golfers.push({ playerId, name: card.displayName, value: draft.value, unsaved: draft.dirty, saved: draft.savedValue,
      editable: canEnter(playerId) });
  }
  return golfers;
}

/** The current saved round's KP context: the default tee's holes and the roster. */
function currentKpContext(round: RoundScores): string {
  const playerIds = round.cards.map((card) => card.playerId);
  return kpContext(round.layout, playerIds, round.kpCaptureIdentity);
}

/** Only the owner may set up a stale KP again, when the API supports it and no entry or decision is bound to it. */
function canSetUpAgain(round: RoundScores, owner: boolean): boolean {
  if (!owner || round.kpStaleReplacement !== true || !round.kp) return false;
  if (round.kp.context === currentKpContext(round)) return false;
  return canReplaceStaleKp(round.kp, round.cards);
}

function StaleKp({ round, owner, locked, onSetUpAgain }: {
  readonly round: RoundScores;
  readonly owner: boolean;
  readonly locked: boolean;
  readonly onSetUpAgain: (selection: KpSelection) => void;
}) {
  if (!canSetUpAgain(round, owner)) {
    return <p role="alert">Saved KP layout or roster is stale. No entries or payouts can be changed until organizer review.</p>;
  }
  const selection: KpSelection = { version: 1, context: currentKpContext(round), status: 'open', decisions: [] };
  return <>
    <p role="alert">The round's course, tee or golfers changed after KP was set up. No KP entries are currently saved.</p>
    <button disabled={locked} onClick={() => { onSetUpAgain(selection); }}>Set up KP again for the saved course</button>
  </>;
}

function KpTie({ ids, round, amount, disabled, onResolve }: {
  readonly ids: readonly string[];
  readonly round: RoundScores;
  readonly amount: number;
  readonly disabled: boolean;
  readonly onResolve: (kind: 'winner' | 'split', ids: readonly string[], extras: readonly string[]) => void;
}) {
  const [winner, setWinner] = useState('');
  const [extras, setExtras] = useState<readonly string[]>([]);
  const remainder = amount % ids.length;
  return <fieldset disabled={disabled}><legend>Resolve exact closest-distance tie</legend>
    <label>Chosen winner<select value={winner} onChange={(event) => { setWinner(event.target.value); }}>
      <option value="">Select a tied golfer</option>{ids.map((id) => <option key={id} value={id}>{round.cards.find((card) => card.playerId === id)?.displayName}</option>)}
    </select></label>
    <button disabled={disabled || !winner} onClick={() => { onResolve('winner', [winner], []); }}>Award chosen winner</button>
    <p>Or split equally. Explicitly choose {remainder} extra-cent recipient(s).</p>
    {ids.map((id) => <label className="kp-check" key={id}><input type="checkbox" checked={extras.includes(id)} onChange={(event) => {
      setExtras(event.target.checked ? [...extras, id] : extras.filter((entry) => entry !== id));
    }} />Extra cent: {round.cards.find((card) => card.playerId === id)?.displayName}</label>)}
    <button disabled={disabled || extras.length !== remainder} onClick={() => { onResolve('split', ids, extras); }}>Split tied hole prize</button>
  </fieldset>;
}
