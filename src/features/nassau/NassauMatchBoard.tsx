import { useState } from 'react';
import type { NassauMatchResult } from '../../domain/nassau';
import type { BoardView, MatchNames } from './nassau-board';
import { latestSavedIndex, sideMarks } from './nassau-board';
import { NassauLadder } from './NassauLadder';
import { NassauSummaryCards } from './NassauSummaryCards';

type HolePars = readonly { readonly number: number; readonly par: number }[];

function stripMark(match: NassauMatchResult, index: number, through: number, marks: MatchNames): string {
  const hole = match.holes[index];
  if (!hole || index > through) return '';
  if (hole.status === 'unavailable') return '—';
  if (hole.status !== 'complete' || hole.outcome === null) return '·';
  if (hole.outcome === 'side-a') return marks.a;
  if (hole.outcome === 'side-b') return marks.b;
  return '–';
}

function stripWinner(match: NassauMatchResult, index: number, through: number): 'a' | 'b' | undefined {
  const hole = match.holes[index];
  if (!hole || index > through || hole.status !== 'complete') return undefined;
  if (hole.outcome === 'side-a') return 'a';
  if (hole.outcome === 'side-b') return 'b';
  return undefined;
}

function stripLabel(match: NassauMatchResult, index: number, through: number, names: MatchNames): string {
  const hole = match.holes[index];
  if (!hole) return '';
  const number = `Hole ${String(hole.number)}`;
  if (index > through) return `${number}: still to come`;
  if (hole.status === 'unavailable') return `${number}: unavailable`;
  if (hole.status !== 'complete' || hole.outcome === null) return `${number}: not decided`;
  if (hole.outcome === 'side-a') return `${number}: ${names.a} won`;
  if (hole.outcome === 'side-b') return `${number}: ${names.b} won`;
  return `${number}: halved`;
}

function nextHoleText(match: NassauMatchResult, through: number, holePars: HolePars): string {
  const next = match.holes[through + 1];
  if (!next) {
    const waiting = match.holes.find((hole) => hole.status !== 'complete' || hole.outcome === null);
    if (waiting) return `Waiting on hole ${String(waiting.number)}`;
    return 'Every hole decided';
  }
  const par = holePars.find((hole) => hole.number === next.number)?.par;
  if (par === undefined) return `Next: hole ${String(next.number)}`;
  return `Next: hole ${String(next.number)} · par ${String(par)}`;
}

/**
 * Steps the board back through the saved holes. It follows the latest decided hole until the player steps back,
 * so a refresh with new scores moves it forward.
 */
function HoleStepper({ match, names, through, latest, onStep, holePars }: {
  readonly match: NassauMatchResult;
  readonly names: MatchNames;
  readonly through: number;
  readonly latest: number;
  readonly onStep: (index: number) => void;
  readonly holePars: HolePars;
}) {
  const marks = sideMarks(names);
  const current = match.holes[through]?.number;
  const latestPrefix = through === latest ? 'Latest · ' : '';
  return <div className="nassau-stepper">
    <ol className="nassau-strip" aria-label="Holes in playing order">
      {match.holes.map((hole, index) => <li key={hole.number} aria-label={stripLabel(match, index, through, names)}
        data-state={index > through ? 'future' : undefined} data-winner={stripWinner(match, index, through)}
        aria-current={index === through ? 'step' : undefined}>
        <small>{hole.number}</small>{stripMark(match, index, through, marks)}
      </li>)}
    </ol>
    <div className="nassau-stepper-controls">
      <button type="button" aria-label="Previous hole" disabled={through <= 0}
        onClick={() => { onStep(through - 1); }}>‹</button>
      <p className="nassau-stepper-hole" aria-live="polite">{latestPrefix}After hole {current}</p>
      <button type="button" aria-label="Next hole" disabled={through >= latest}
        onClick={() => { onStep(through + 1); }}>›</button>
    </div>
    <p className="nassau-next">{nextHoleText(match, through, holePars)}</p>
  </div>;
}

/** One match: the hole stepper, then its bets as summary cards or hole by hole. */
export function NassauMatchBoard({
  match, names, singleMatch, holePars, basis, turnPressHeld = false, moneyHeld = false,
}: {
  readonly match: NassauMatchResult;
  /** A saved turn press on this match is held for review. */
  readonly turnPressHeld?: boolean;
  /** The game's settlement is unavailable, so the cards show no amounts. */
  readonly moneyHeld?: boolean;
  readonly names: MatchNames;
  readonly singleMatch: boolean;
  readonly holePars: HolePars;
  readonly basis: 'gross' | 'net';
}) {
  const [stepped, setStepped] = useState<number | null>(null);
  const [mode, setMode] = useState<'summary' | 'holes'>('summary');
  const latest = latestSavedIndex(match);
  const through = stepped === null ? latest : Math.min(stepped, latest);
  const view: BoardView = {
    match, names, through, latest: through === latest, singleMatch, turnPressHeld, moneyHeld,
  };
  function step(index: number) {
    const bounded = Math.max(0, Math.min(index, latest));
    setStepped(bounded === latest ? null : bounded);
  }
  return <section className="nassau-match" aria-label={`${names.a} vs ${names.b}`}>
    <h4>{names.a} vs {names.b}</h4>
    {latest < 0 ? <p>No holes decided yet. Bets show here once the first hole is saved.</p> : <>
      <HoleStepper match={match} names={names} through={through} latest={latest} onStep={step} holePars={holePars} />
      <div className="segmented" role="group" aria-label="Match view">
        <button type="button" aria-pressed={mode === 'summary'} onClick={() => { setMode('summary'); }}>Bets</button>
        <button type="button" aria-pressed={mode === 'holes'} onClick={() => { setMode('holes'); }}>
          Hole by hole
        </button>
      </div>
    </>}
    {mode === 'holes' && latest >= 0
      ? <NassauLadder view={view} holePars={holePars} basis={basis} />
      : <NassauSummaryCards view={view} />}
  </section>;
}
