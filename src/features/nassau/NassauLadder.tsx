import type { NassauBetResult, NassauHoleResult, NassauMatchResult } from '../../domain/nassau';
import type { BoardView } from './nassau-board';
import {
  betHoleNumbers, betRunningPositions, betTree, betVisibleThrough, positionMark, positionText, segmentTitle, sideMarks,
  turnPressText,
} from './nassau-board';
import type { MatchNames } from './nassau-board';

/** Holes per ladder grid: one nine fits a phone screen. */
const holesPerGrid = 9;

interface Cell {
  readonly text: string;
  readonly label: string;
  readonly kind?: 'final' | 'pending';
  readonly side?: 'a' | 'b';
}

function chunks(holes: readonly NassauHoleResult[]): readonly (readonly NassauHoleResult[])[] {
  const result: NassauHoleResult[][] = [];
  for (let start = 0; start < holes.length; start += holesPerGrid) {
    result.push(holes.slice(start, start + holesPerGrid));
  }
  return result;
}

function ladderBetName(bet: NassauBetResult, singleMatch: boolean, match: NassauMatchResult): string {
  if (bet.origin === 'automatic') return `Auto ${String(bet.startHole)}`;
  if (bet.origin === 'manual') return `Press ${String(bet.startHole)}`;
  return segmentTitle(bet, singleMatch, match);
}

/**
 * A press row names its bet for screen readers, since Front and Overall can both press from the same hole.
 * Sighted players see the press indented under its main bet instead.
 */
function LadderBetLabel({ bet, singleMatch, match }: {
  readonly bet: NassauBetResult;
  readonly singleMatch: boolean;
  readonly match: NassauMatchResult;
}) {
  if (bet.origin === 'primary') return <>{ladderBetName(bet, singleMatch, match)}</>;
  return <>
    <span className="nassau-hidden">{segmentTitle(bet, singleMatch, match)}</span>{' '}
    <span aria-hidden="true">↳</span> {ladderBetName(bet, singleMatch, match)}
  </>;
}

function winnerCell(hole: NassauHoleResult, marks: MatchNames, names: MatchNames): Cell {
  if (hole.status === 'unavailable') return { text: '—', label: 'unavailable' };
  if (hole.status !== 'complete' || hole.outcome === null) return { text: '·', label: 'not decided', kind: 'pending' };
  if (hole.outcome === 'side-a') return { text: marks.a, label: `${names.a} won`, side: 'a' };
  if (hole.outcome === 'side-b') return { text: marks.b, label: `${names.b} won`, side: 'b' };
  return { text: '–', label: 'halved' };
}

/**
 * A side's mark and first word, so the narrow label column stays readable and two golfers with the same first
 * name stay apart. The full name stays for screen readers.
 */
function SideLabel({ name, mark }: { readonly name: string; readonly mark: string }) {
  const short = name.split(' ')[0] ?? name;
  return <>
    <span aria-hidden="true">{mark} {short}</span>
    <span className="nassau-hidden">{name}</span>
  </>;
}

function scoreText(score: number | null): string {
  if (score === null) return '—';
  return String(score);
}

/** A hole with no saved outcome: unavailable when the server says so, otherwise still pending. */
function undecidedCell(view: BoardView, holeNumber: number): Cell {
  const hole = view.match.holes.find((entry) => entry.number === holeNumber);
  if (hole?.status === 'unavailable') return { text: '—', label: 'unavailable' };
  return { text: '·', label: 'not decided', kind: 'pending' };
}

function betCell(view: BoardView, bet: NassauBetResult, holeNumber: number, marks: MatchNames): Cell {
  const covered = betHoleNumbers(view.match, bet);
  if (!covered.includes(holeNumber)) return { text: '', label: 'not in this bet' };
  const index = view.match.holes.findIndex((hole) => hole.number === holeNumber);
  if (index > view.through) return { text: '', label: 'not played yet' };
  const position = betRunningPositions(view.match, bet)?.find((entry) => entry.number === holeNumber)?.position;
  if (position === undefined) return { text: '—', label: 'unavailable' };
  if (position === null) return undecidedCell(view, holeNumber);
  const isLast = covered[covered.length - 1] === holeNumber;
  const label = positionText(position, view.names);
  if (isLast) return { text: positionMark(position, marks), label: `${label}, final`, kind: 'final' };
  return { text: positionMark(position, marks), label };
}

function LadderGrid({ view, holes, pars }: {
  readonly view: BoardView;
  readonly holes: readonly NassauHoleResult[];
  readonly pars: ReadonlyMap<number, number>;
}) {
  const marks = sideMarks(view.names);
  const first = holes[0]?.number ?? 0;
  const last = holes[holes.length - 1]?.number ?? 0;
  const bets = betTree(view.match.bets).map((entry) => entry.bet).filter((bet) => betVisibleThrough(view, bet)
    && holes.some((hole) => betHoleNumbers(view.match, bet).includes(hole.number)));
  const decided = (hole: NassauHoleResult) => view.match.holes.indexOf(hole) <= view.through;
  return <table className="nassau-ladder">
    <caption>Holes {first}–{last}</caption>
    <thead><tr>
      <th scope="col">Hole</th>
      {holes.map((hole) => <th key={hole.number} scope="col">{hole.number}</th>)}
    </tr></thead>
    <tbody>
      {pars.size > 0 && <tr className="nassau-ladder-par"><th scope="row">Par</th>
        {holes.map((hole) => <td key={hole.number}>{pars.get(hole.number) ?? '—'}</td>)}</tr>}
      <tr className="nassau-ladder-score"><th scope="row"><SideLabel name={view.names.a} mark={marks.a} /></th>
        {holes.map((hole) => <td key={hole.number}>{decided(hole) ? scoreText(hole.sideAScore) : ''}</td>)}</tr>
      <tr className="nassau-ladder-score"><th scope="row"><SideLabel name={view.names.b} mark={marks.b} /></th>
        {holes.map((hole) => <td key={hole.number}>{decided(hole) ? scoreText(hole.sideBScore) : ''}</td>)}</tr>
      <tr className="nassau-ladder-won"><th scope="row">Won</th>
        {holes.map((hole) => {
          if (!decided(hole)) return <td key={hole.number} />;
          const cell = winnerCell(hole, marks, view.names);
          return <td key={hole.number} data-winner={cell.side}
            aria-label={`Hole ${String(hole.number)}: ${cell.label}`}>{cell.text}</td>;
        })}</tr>
      {bets.map((bet) => <tr key={bet.id} className="nassau-ladder-bet">
        <th scope="row"><LadderBetLabel bet={bet} singleMatch={view.singleMatch} match={view.match} /></th>
        {holes.map((hole) => {
          const cell = betCell(view, bet, hole.number, marks);
          const label = cell.text === '' ? undefined : cell.label;
          return <td key={hole.number} data-kind={cell.kind} aria-label={label}>{cell.text}</td>;
        })}
      </tr>)}
    </tbody>
  </table>;
}

/** Hole by hole: the saved side scores, who won each hole, and every bet's running position under them. */
export function NassauLadder({ view, holePars, basis }: {
  readonly view: BoardView;
  readonly holePars: readonly { readonly number: number; readonly par: number }[];
  readonly basis: 'gross' | 'net';
}) {
  const marks = sideMarks(view.names);
  const pars = new Map(holePars.map((hole) => [hole.number, hole.par]));
  // The tables scroll sideways on very narrow screens; focus lets keyboard users scroll them too.
  return <div className="nassau-ladder-wrap" role="region" aria-label="Hole by hole" tabIndex={0}>
    <p className="game-hint">
      {basis === 'net' ? 'Net' : 'Gross'} side scores · {marks.a} = {view.names.a} · {marks.b} = {view.names.b}
      {' '}· {marks.a}2 = {view.names.a} 2 up · AS = all square
    </p>
    {view.match.bets.filter((bet) => turnPressText(bet, view.names) !== null).map((bet) => <p key={bet.id}
      className="nassau-turn-note">{segmentTitle(bet, false, view.match)}: {turnPressText(bet, view.names)}</p>)}
    {chunks(view.match.holes).map((holes) => <LadderGrid key={holes[0]?.number} view={view} holes={holes}
      pars={pars} />)}
  </div>;
}
