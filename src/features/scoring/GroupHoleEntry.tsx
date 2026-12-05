import type { CourseHole } from '../../domain/catalog';
import { useCallback, useLayoutEffect, useRef } from 'react';
import type { HoleScore, PlayerCourseHandicap } from '../../domain/scoring';
import type { RoundGroup } from '../../domain/setup';
import { parseScoreEntry, scoreEntryText } from '../../contracts/scoring';
import { maximumExactHoleStrokes } from '../../domain/scoring';
import { adjacentHole, groupStartingHole } from '../../domain/round-navigation';
import type { HoleDraft } from './entry-state';
import { scoreLabel } from './entry-state';
import { ScoreActionIcon } from './ScoreActionIcon';
import { ScoreSaveIndicator } from './ScoreSaveIndicator';
import type { ScoreFeedbackState } from './ScoreSaveIndicator';
import './scoring.css';
import type { RoundGameDefinition } from '../../domain/games';
import type { ChurchieSpecials } from '../../domain/churchie';
import { ChurchieDots } from '../churchie';
import type { ChurchieCountTexts } from '../churchie';
import { emptyChurchieSpecials } from '../../domain/churchie';
import type { SavedGrossProgress } from './saved-gross-progress';
import { savedGrossProgressLabel } from './saved-gross-progress';
import { CourseHandicap } from './CourseHandicap';
import { HoleStrokes } from './HoleStrokes';
import type { HoleStrokeSummary } from './hole-strokes';
import { KpClosedNotice, KpGroupEntry } from '../kp';
import type { KpSheetGolfer } from '../kp';
import type { KpEntry } from '../../domain/kp';
import type { ReactNode } from 'react';

// Allow a pause between digits (including 10/12) before moving to another score.
const scoreTypingPauseMs = 850;

export interface GroupHoleEntryRow {
  readonly netGames?: readonly { readonly name: string; readonly strokesReceived: number | null }[];
  readonly strokesOff?: number | null;
  /** Strokes on this hole from the round's saved net games; absent when none apply. */
  readonly holeStrokes?: HoleStrokeSummary | null;
  readonly playerId: string;
  readonly displayName: string;
  readonly saved: HoleScore;
  readonly courseHandicap?: PlayerCourseHandicap;
  readonly draft?: HoleDraft;
  readonly canReview: boolean;
  readonly hole?: CourseHole;
  readonly teeLabel?: string;
  readonly grossProgress?: SavedGrossProgress;
}
export interface GroupHoleEntryProps {
  readonly beforeScores?: ReactNode;
  readonly gameControls?: ReactNode;
  readonly playerGameControls?: (playerId: string) => ReactNode;
  readonly kpEligible?: boolean;
  readonly kpClosed?: boolean;
  /** Whether this viewer may reopen closed KP entries, to say where to do it. */
  readonly kpReopenable?: boolean;
  readonly onKpEdit?: (playerId: string, value: KpEntry | null) => void;
  readonly churchie?: RoundGameDefinition | undefined;
  readonly gameEtag?: string | null;
  readonly onDotsEdit?: (playerId: string, value: ChurchieSpecials, counts?: ChurchieCountTexts) => void;
  readonly churchieV2Supported?: boolean;
  readonly groups: readonly RoundGroup[];
  readonly groupNumber: number;
  readonly layout: readonly CourseHole[];
  readonly hole: CourseHole;
  readonly rows: readonly GroupHoleEntryRow[];
  readonly busy: boolean;
  readonly readOnly: boolean;
  readonly unsavedCount: number;
  readonly focusHole?: number | null;
  readonly feedbackState?: ScoreFeedbackState;
  readonly onGroupChange: (number: number) => void;
  readonly onHoleChange: (number: number) => void;
  readonly onEdit: (playerId: string, text: string) => void;
  readonly onReview: (playerId: string) => void;
  readonly onDiscard: (playerId: string) => void;
  readonly onDiscardAll: () => void;
  readonly onSave: () => void;
  readonly onRefresh: () => void;
}

export function GroupHoleEntry({ groups, groupNumber, layout, hole, rows, busy, readOnly, unsavedCount, focusHole, feedbackState,
  onGroupChange, onHoleChange, onEdit, onReview, onDiscard, onDiscardAll, onSave, onRefresh, churchie, gameEtag, onDotsEdit,
  kpEligible, kpClosed, kpReopenable = false, onKpEdit, gameControls, playerGameControls, beforeScores, churchieV2Supported = false }: GroupHoleEntryProps) {
  const previous = adjacentHole(layout, hole.number, -1);
  const next = adjacentHole(layout, hole.number, 1);
  const last = next?.number === groupStartingHole(groups.find((group) => group.number === groupNumber), layout);
  const disabled = busy || readOnly;
  const scoreInputs = useRef<Array<HTMLInputElement | null>>([]);
  const primaryAction = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useLayoutEffect(() => {
    if (focusHole !== hole.number) return;
    heading.current?.focus({ preventScroll: true });
    if (typeof heading.current?.scrollIntoView === 'function') heading.current.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [focusHole, hole.number]);
  const composing = useRef(false);
  const context = JSON.stringify([groupNumber, hole.number, rows.slice(0, 4).map((row) => row.playerId)]);
  const current = useRef({ rows, disabled, context });
  const pending = useRef<{
    timer: ReturnType<typeof setTimeout>;
    playerId: string;
    text: string;
    context: string;
  } | null>(null);
  const cancelMovement = useCallback(() => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
  }, []);
  useLayoutEffect(() => {
    current.current = { rows, disabled, context };
    const movement = pending.current;
    if (!movement) return;
    const source = rows.find((row) => row.playerId === movement.playerId);
    if (disabled || context !== movement.context || !source || source.draft?.status === 'conflict'
      || (source.draft?.text ?? scoreEntryText(source.saved)) !== movement.text) cancelMovement();
  });
  useLayoutEffect(() => {
    composing.current = false;
    return cancelMovement;
  }, [cancelMovement, context, disabled]);

  function focusNextBlank(rowIndex: number) {
    const visible = current.current.rows.slice(0, 4);
    for (let offset = 1; offset < visible.length; offset++) {
      const targetIndex = (rowIndex + offset) % visible.length;
      const target = visible[targetIndex];
      const element = scoreInputs.current[targetIndex];
      if (target && target.draft?.status !== 'conflict'
        && parseScoreEntry(target.draft?.text ?? scoreEntryText(target.saved))?.kind === 'unplayed'
        && element && !element.disabled) {
        element.focus();
        return;
      }
    }
    primaryAction.current?.focus();
  }
  const personalContext = rows.some((row) => row.teeLabel !== undefined);
  const parCandidates = rows.slice(0, 4).filter((row) => row.saved.kind === 'unplayed' && !row.draft?.rawEdited
    && !row.draft?.attempt?.sent && (!row.draft || row.draft.status === 'draft')
    && parseScoreEntry(row.draft?.text ?? '')?.kind === 'unplayed');
  const groupConflict = rows.some((row) => row.draft?.status === 'conflict');
  return <section className="group-hole-entry" aria-label="Group hole entry">
    <div className="score-selection">
      <label>View group<select value={groupNumber} disabled={busy} onChange={(event) => { onGroupChange(Number(event.target.value)); }}>
        {groups.map((group) => <option value={group.number} key={group.number}>Group {group.number}</option>)}
      </select></label>
      <label>Jump to hole<select value={hole.number} disabled={busy} onChange={(event) => { onHoleChange(Number(event.target.value)); }}>
        {layout.map((item) => <option value={item.number} key={item.number}>Hole {item.number}</option>)}
      </select></label>
    </div>
    <header className="hole-heading">
      <button type="button" aria-label="Previous hole" disabled={busy || !previous || layout.length < 2} onClick={() => { if (previous) onHoleChange(previous.number); }}>←</button>
      <div><h2 ref={heading} tabIndex={-1}>Hole {hole.number}</h2><p>{personalContext ? 'Golfer tee details shown below' : `Par ${String(hole.par)} · ${String(hole.length)} yards · Stroke index ${String(hole.allocation)}`}</p></div>
      <button type="button" aria-label="Next hole" disabled={busy || !next || layout.length < 2} onClick={() => { if (next) onHoleChange(next.number); }}>→</button>
    </header>
    <form aria-label={`Group ${String(groupNumber)} hole ${String(hole.number)} entry`} onSubmit={(event) => { event.preventDefault(); onSave(); }}>
      {beforeScores}
      <div className="group-entry-rows">{rows.slice(0, 4).map((row, rowIndex) => {
        const playerHole = row.hole ?? hole;
        const quickScores = [...new Set([playerHole.par - 1, playerHole.par, playerHole.par + 1, playerHole.par + 2])].filter((value) => value > 0);
        const text = row.draft?.text ?? scoreEntryText(row.saved);
        const score = parseScoreEntry(text);
        const pickedUp = score?.kind === 'picked-up';
        const numeric = score?.kind === 'strokes' ? score.strokes : pickedUp ? score.reportedStrokes : undefined;
        const blank = score?.kind === 'unplayed';
        const status = row.draft ? row.draft.status === 'conflict'
          ? row.draft.acknowledged ? 'Saved, then changed — review' : 'Conflict — review'
          : row.draft.status === 'saving' ? 'Saving…' : row.draft.status === 'failed' ? 'Failed — retry' : 'Unsaved'
          : row.saved.kind === 'unplayed' ? 'Unplayed' : 'Saved';
        return <article className="player-entry" key={row.playerId} aria-label={`${row.displayName} scorecard`}>
          <div className="entry-heading"><h3>{row.displayName} <span className="entry-handicap-pair">
            <CourseHandicap value={row.courseHandicap} className="entry-handicap" />
            {row.strokesOff !== undefined && <span className="entry-handicap"
              title="Course handicap difference from the lowest player in this playing group"
              aria-label={row.strokesOff === null ? 'Strokes off the low player unavailable' : `Strokes off the low player: ${String(row.strokesOff)}`}>
              , SO {row.strokesOff ?? '—'}</span>}
            </span>{' '}
            <HoleStrokes value={row.holeStrokes?.kind === 'same' ? row.holeStrokes : null} />{' '}
            {row.grossProgress && <span className="entry-gross-progress">{savedGrossProgressLabel(row.grossProgress)}</span>}</h3>
            <span className={`score-badge score-badge-${row.draft?.status ?? 'saved'}`}>{status}</span></div>
          {row.holeStrokes?.kind === 'per-game' && <HoleStrokes value={row.holeStrokes} />}
          {row.teeLabel && <p className="entry-tee">{row.teeLabel} · Par {playerHole.par} · {playerHole.length} yards · Stroke index {playerHole.allocation}</p>}
          <div className="entry-value">
            <button type="button" aria-label={`Decrease score for ${row.displayName}`} disabled={disabled || (!blank && (numeric === undefined || numeric <= 1))} onClick={() => {
              cancelMovement();
              if (blank) onEdit(row.playerId, String(playerHole.par));
              else if (numeric !== undefined && numeric > 1) onEdit(row.playerId, `${pickedUp ? 'X' : ''}${String(numeric - 1)}`);
            }}>−</button>
            <input aria-label={`${row.displayName} score`} inputMode="numeric" enterKeyHint="next" autoComplete="off" spellCheck={false} aria-invalid={score === null}
              placeholder="—" disabled={disabled} value={text} ref={(element) => { scoreInputs.current[rowIndex] = element; }}
              onChange={(event) => {
                cancelMovement();
                const element = event.currentTarget;
                const value = element.value;
                onEdit(row.playerId, value);
                if (disabled || composing.current || parseScoreEntry(value)?.kind !== 'strokes'
                  || row.draft?.status === 'conflict' || document.activeElement !== element) return;
                pending.current = {
                  playerId: row.playerId, text: value, context,
                  timer: setTimeout(() => {
                    pending.current = null;
                    const latest = current.current;
                    const source = latest.rows[rowIndex];
                    if (latest.disabled || latest.context !== context || composing.current
                      || document.activeElement !== element || element.value !== value
                      || source?.playerId !== row.playerId || source.draft?.status === 'conflict'
                      || (source.draft?.text ?? scoreEntryText(source.saved)) !== value) return;
                    focusNextBlank(rowIndex);
                  }, scoreTypingPauseMs),
                };
              }}
              onBlur={cancelMovement}
              onCompositionStart={() => { composing.current = true; cancelMovement(); }}
              onCompositionEnd={() => { composing.current = false; cancelMovement(); }}
              onKeyDown={(event) => {
                cancelMovement();
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && !composing.current) {
                  event.preventDefault();
                  if (score !== null && row.draft?.status !== 'conflict' && !disabled) focusNextBlank(rowIndex);
                }
              }} />
            <button type="button" aria-label={`Increase score for ${row.displayName}`} disabled={disabled || (!blank && (numeric === undefined || numeric >= maximumExactHoleStrokes))} onClick={() => {
              cancelMovement();
              if (blank) onEdit(row.playerId, String(playerHole.par));
              else if (numeric !== undefined && numeric < maximumExactHoleStrokes) onEdit(row.playerId, `${pickedUp ? 'X' : ''}${String(numeric + 1)}`);
            }}>+</button>
            <button className="pickup-button" type="button" aria-label={`Pickup X for ${row.displayName}`} aria-pressed={pickedUp} disabled={disabled} onClick={() => {
              cancelMovement();
              onEdit(row.playerId, pickedUp ? numeric === undefined ? '' : String(numeric) : numeric === undefined ? 'X' : `X${String(numeric)}`);
            }}>X</button>
          </div>
          {row.netGames?.map((game, index) => {
            const received = game.strokesReceived;
            const net = score?.kind === 'strokes' && received !== null ? BigInt(score.strokes) - BigInt(received) : null;
            const exact = net !== null && net >= BigInt(Number.MIN_SAFE_INTEGER) && net <= BigInt(Number.MAX_SAFE_INTEGER);
            return <p className="entry-net-score" key={`${game.name}:${String(index)}`}>
              {(row.netGames?.length ?? 0) > 1 && `${game.name} · `}
              {row.draft && 'Preview · '}
              {received === null ? 'Stroke allocation unavailable' : received < 0 ? `Gives ${String(-received)} stroke${received === -1 ? '' : 's'}`
                : `Receives ${String(received)} stroke${received === 1 ? '' : 's'}`}
              {' · '}Net {exact ? String(net) : received === null || net !== null ? 'unavailable' : '—'}
            </p>;
          })}
          <div className="entry-player-actions" onFocusCapture={cancelMovement} onPointerDownCapture={cancelMovement}>
          {playerGameControls?.(row.playerId)}
          </div>
          {churchie?.kind === 'churchy' && churchie.version !== 3 && churchie.playerIds.includes(row.playerId) && gameEtag && onDotsEdit && <>
            <ChurchieDots name={row.displayName} number={hole.number} game={churchie}
              disabled={disabled || churchie.version === 2 && !churchieV2Supported}
              counts={row.draft?.churchieCounts} value={
                row.draft?.churchie ?? row.saved.churchy ?? emptyChurchieSpecials(churchie, gameEtag)
              } onChange={(value, counts) => { cancelMovement(); onDotsEdit(row.playerId, { ...value, gameId: churchie.id, gameEtag }, counts); }} />
            {churchie.version === 2 && !churchieV2Supported && <p className="entry-error">Churchie special edits are temporarily unavailable in this app version. Your changes are kept.</p>}
          </>}
          {rows.length === 1 && <div className="quick-scores" aria-label={`Quick scores for ${row.displayName}`}>{quickScores.map((value) => <button type="button" key={value}
            aria-label={`${pickedUp ? 'X' : ''}${String(value)} ${pickedUp ? 'pickup' : 'strokes'} for ${row.displayName}`}
            disabled={disabled} onClick={() => { cancelMovement(); onEdit(row.playerId, `${pickedUp ? 'X' : ''}${String(value)}`); }}>
            {pickedUp ? 'X' : ''}{value}{value === playerHole.par && <small>par</small>}
          </button>)}</div>}
          {!score && <p className="entry-error" role="alert">Enter a valid whole-number score above zero, X or X with a number, or leave this blank.</p>}
          {row.draft?.status === 'conflict' && <div className="entry-conflict">
            <p>Saved: {scoreLabel(row.saved)} · Intended: {score ? scoreEntryText(score) || 'unplayed' : row.draft.text}</p>
            <p>Refresh saved round, then review your value or use the saved value.</p>
            <button type="button" disabled={disabled || !row.canReview} onClick={() => { onReview(row.playerId); }}>Review my value for {row.displayName}</button>
            <button type="button" disabled={disabled} onClick={() => { onDiscard(row.playerId); }}>Use saved value for {row.displayName}</button>
          </div>}
        </article>;
      })}</div>
      {kpEligible && onKpEdit && <div onFocusCapture={cancelMovement} onPointerDownCapture={cancelMovement}>
        <KpGroupEntry holeNumber={hole.number} golfers={kpGolfers(rows, !disabled && kpClosed !== true)}
          disabled={disabled || kpClosed === true} onOpen={cancelMovement}
          onChange={(playerId, value) => { cancelMovement(); onKpEdit(playerId, value); }} />
        {kpClosed === true && <KpClosedNotice canReopen={kpReopenable} />}
      </div>}
      {gameControls && <div onFocusCapture={cancelMovement} onPointerDownCapture={cancelMovement}>{gameControls}</div>}
      <div className="group-save-actions">
        <div className="group-save-primary-actions">
        <button type="button" disabled={disabled || groupConflict || parCandidates.length === 0} onClick={() => {
          cancelMovement();
          for (const row of parCandidates) onEdit(row.playerId, String((row.hole ?? hole).par));
        }}>Par for blanks</button>
        <button ref={primaryAction} className="primary-score-action" disabled={disabled}>{last ? 'Save Hole' : 'Save & Next Hole'}</button>
        </div>
        <div className="score-secondary-actions">
          <button className="refresh-score-action" type="button" aria-label="Refresh saved round" title="Refresh saved round" disabled={busy} onClick={onRefresh}>
            <ScoreActionIcon kind="refresh" /><span className="score-action-label">Refresh</span>
          </button>
          <div className="score-secondary-summary">
            <ScoreSaveIndicator state={busy ? 'working' : feedbackState ?? (unsavedCount > 0 ? 'unsaved' : 'idle')} unsavedCount={unsavedCount} />
          </div>
          <button className="discard-score-action" type="button" aria-label="Discard unsaved scores" disabled={busy || unsavedCount === 0} onClick={onDiscardAll}>Discard changes</button>
        </div>
      </div>
    </form>
  </section>;
}

/** The group's golfers for the KP sheet, showing each staged draft until a save acknowledges it. */
function kpGolfers(rows: readonly GroupHoleEntryRow[], editable: boolean): readonly KpSheetGolfer[] {
  return rows.slice(0, 4).map((row) => {
    const draftKp = row.draft?.kp;
    const unsaved = draftKp !== undefined;
    const value = unsaved ? draftKp : row.saved.kp;
    return { playerId: row.playerId, name: row.displayName, value, unsaved, saved: row.saved.kp, editable };
  });
}
