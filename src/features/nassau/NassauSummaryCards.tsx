import type { NassauBetResult, NassauMatchResult, NassauSegment } from '../../domain/nassau';
import { moneyDirection, signedMoney } from '../../domain/money';
import type { BoardView } from './nassau-board';
import {
  betHoleNumbers, betHolesRange, betHolesText, betName, betRecord, betRunningPositions, betStatusThrough,
  betVisibleThrough,
  segmentTitle, sideNetMinor, turnPressText,
} from './nassau-board';

const segmentOrder: readonly NassauSegment[] = ['front', 'back', 'overall'];

/** Chart geometry in SVG units; the chart scales to the card's width. */
const chart = { width: 320, height: 64, inset: 8, middle: 30, reach: 22 } as const;

function playIndex(match: NassauMatchResult, holeNumber: number): number {
  return match.holes.findIndex((hole) => hole.number === holeNumber);
}


interface ChartShape {
  /** One polyline per unbroken run of decided holes; an undecided hole breaks the line. */
  readonly lines: readonly string[];
  /** Where undecided holes sit, drawn as open markers instead of an invented position. */
  readonly gaps: readonly { readonly x: number; readonly hole: number }[];
  readonly marks: readonly { readonly x: number; readonly hole: number }[];
}

function lineChartPoints(view: BoardView, bet: NassauBetResult): ChartShape {
  const holes = betHoleNumbers(view.match, bet);
  const positions = betRunningPositions(view.match, bet) ?? [];
  const step = (chart.width - chart.inset * 2) / Math.max(1, holes.length);
  const largest = Math.max(2, ...positions.map((entry) => Math.abs(entry.position ?? 0)));
  const lines: string[][] = [[`${String(chart.inset)},${String(chart.middle)}`]];
  const gaps: { x: number; hole: number }[] = [];
  holes.forEach((number, index) => {
    if (playIndex(view.match, number) > view.through) return;
    const x = chart.inset + (index + 1) * step;
    const position = positions.find((entry) => entry.number === number)?.position ?? null;
    if (position === null) {
      gaps.push({ x, hole: number });
      lines.push([]);
      return;
    }
    const y = chart.middle - position * (chart.reach / largest);
    lines[lines.length - 1]?.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  const presses = view.match.bets.filter((entry) => entry.segment === bet.segment && entry.origin !== 'primary'
    && betVisibleThrough(view, entry) && holes.includes(entry.startHole));
  const marks = presses.map((press) => {
    const x = chart.inset + holes.indexOf(press.startHole) * step;
    return { x, hole: press.startHole };
  });
  return { lines: lines.filter((line) => line.length > 0).map((line) => line.join(' ')), gaps, marks };
}

function PositionChart({ view, bet, title }: {
  readonly view: BoardView;
  readonly bet: NassauBetResult;
  readonly title: string;
}) {
  if (betRunningPositions(view.match, bet) === null) return null;
  const { lines, gaps, marks } = lineChartPoints(view, bet);
  const status = betStatusThrough(view.match, bet, view.through, view.names).text;
  return <svg className="nassau-chart" viewBox={`0 0 ${String(chart.width)} ${String(chart.height)}`} role="img"
    aria-label={`${title} position by hole: ${status}`}>
    <line className="nassau-chart-square" x1={chart.inset} y1={chart.middle}
      x2={chart.width - chart.inset} y2={chart.middle} />
    {marks.map((mark) => <g key={mark.hole} className="nassau-chart-press">
      <line x1={mark.x} y1={4} x2={mark.x} y2={chart.height - 12} />
      <text x={mark.x + 3} y={chart.height - 2}>P{mark.hole}</text>
    </g>)}
    {lines.map((points) => <polyline key={points} className="nassau-chart-line" points={points} />)}
    {gaps.map((gap) => <circle key={gap.hole} className="nassau-chart-gap" cx={gap.x} cy={chart.middle} r={3} />)}
  </svg>;
}

function BetBranch({ view, bet }: { readonly view: BoardView; readonly bet: NassauBetResult }) {
  const status = betStatusThrough(view.match, bet, view.through, view.names);
  const presses = view.match.bets.filter((entry) => entry.parentBetId === bet.id && betVisibleThrough(view, entry));
  return <li>
    <div className="nassau-bet-line">
      <span className="nassau-bet-name"><strong>{betName(bet, view.singleMatch, view.match)}</strong> {betHolesRange(bet)}</span>
      <span className="nassau-pill" data-tone={status.tone}>{status.text}</span>
    </div>
    {presses.length > 0 && <ul aria-label={`Presses of ${betName(bet, view.singleMatch, view.match)}, ${betHolesText(bet)}`}>
      {presses.map((press) => <BetBranch key={press.id} view={view} bet={press} />)}
    </ul>}
  </li>;
}

/**
 * The second nine's turn press in words, not colour alone: the doubled stake once counted, or a hold while a saved
 * turn press that no longer fits the first nine waits for review.
 */
function TurnPressNote({ view, primary }: { readonly view: BoardView; readonly primary: NassauBetResult }) {
  if (primary.segment !== 'back') return null;
  const pressed = turnPressText(primary, view.names);
  if (pressed !== null) return <p className="nassau-turn-note">{pressed}</p>;
  if (view.turnPressHeld !== true) return null;
  return <p className="nassau-turn-note" data-tone="review">
    Turn press held for review · not counted until the first nine is checked
  </p>;
}

/** Saved money shows on the latest hole only, and never while the game's settlement is held. */
function showsMoney(view: BoardView): boolean {
  if (view.moneyHeld === true) return false;
  return view.latest;
}

function SegmentCard({ view, primary }: { readonly view: BoardView; readonly primary: NassauBetResult }) {
  const title = segmentTitle(primary, view.singleMatch, view.match);
  const bets = view.match.bets.filter((bet) => bet.segment === primary.segment);
  const record = betRecord(bets);
  const net = showsMoney(view) ? sideNetMinor(bets, view.match.sideA) : null;
  const pushed = record.pushed > 0 ? ` · ${String(record.pushed)} pushed` : '';
  return <section className="nassau-card" aria-label={`${title} bets`}>
    <div className="nassau-card-head">
      <h5>{title} <span>{betHolesText(primary)}</span></h5>
      {net !== null && net !== 0 && <strong data-money={moneyDirection(Math.abs(net))}>
        {net > 0 ? view.names.a : view.names.b} {signedMoney(Math.abs(net))}
      </strong>}
    </div>
    <TurnPressNote view={view} primary={primary} />
    {view.latest && <p className="nassau-card-record">
      Bets won: {view.names.a} {record.a} · {view.names.b} {record.b}{pushed}
    </p>}
    <PositionChart view={view} bet={primary} title={title} />
    <ul className="nassau-tree" aria-label={`${title} bet and presses`}>
      <BetBranch view={view} bet={primary} />
    </ul>
  </section>;
}

/** One card per Nassau bet (Front, Back, Overall) or the single match: who leads, a line chart and the press tree. */
export function NassauSummaryCards({ view }: { readonly view: BoardView }) {
  const primaries = view.match.bets.filter((bet) => bet.origin === 'primary')
    .sort((left, right) => segmentOrder.indexOf(left.segment) - segmentOrder.indexOf(right.segment));
  const orphans = view.match.bets.filter((bet) => bet.parentBetId !== null
    && !view.match.bets.some((entry) => entry.id === bet.parentBetId));
  return <div className="nassau-cards">
    {view.through >= 0 && <p className="nassau-chart-key" aria-hidden="true">
      Charts: above the dashes, {view.names.a} leads · below, {view.names.b} leads
    </p>}
    {primaries.map((bet) => <SegmentCard key={bet.id} view={view} primary={bet} />)}
    {orphans.length > 0 && <ul className="nassau-tree" aria-label="Presses without a saved main bet">
      {orphans.map((bet) => <BetBranch key={bet.id} view={view} bet={bet} />)}
    </ul>}
    {primaries.length === 0 && <p>No saved bets for this match yet.</p>}
    {!view.latest && <p className="game-hint">
      Showing the match after hole {String(view.match.holes[view.through]?.number)}. Money shows on the latest hole.
    </p>}
  </div>;
}

