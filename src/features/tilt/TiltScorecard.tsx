import type { TiltHole } from '../../domain/tilt';
import type { TiltRoundRow } from '../../domain/tilt-standings';
import { holeDescription, multiplierBadge, pointsText } from './tilt-labels';

function HoleCell({ hole }: { readonly hole: TiltHole | undefined }) {
  if (hole === undefined) return <td />;
  const label = holeDescription(hole);
  if (hole.status === 'unplayed') return <td aria-label={label}><span aria-hidden="true">·</span></td>;
  if (hole.status === 'waiting') return <td aria-label={label}><span aria-hidden="true">…</span></td>;
  if (hole.status === 'unavailable') return <td aria-label={label}><span aria-hidden="true">?</span></td>;
  const onTilt = hole.multiplier > 1;
  return <td aria-label={label} className={onTilt ? 'tilt-cell-multiplied' : undefined}>
    <span aria-hidden="true">{pointsText(hole.points)}</span>
    {onTilt && <span className="tilt-cell-multiplier" aria-hidden="true">{String(hole.multiplier)}x</span>}
  </td>;
}

function holeNumbers(rows: readonly TiltRoundRow[]): readonly number[] {
  const numbers = new Set<number>();
  for (const row of rows) for (const hole of row.round.holes) numbers.add(hole.number);
  return [...numbers].sort((left, right) => left - right);
}

/** The upcoming hole's multiplier; once the round is complete, the multiplier it finished on. */
function nextHoleText(row: TiltRoundRow): string {
  const badge = multiplierBadge(row.round.currentMultiplier);
  if (row.round.status === 'complete') return `Finished ${badge}`;
  if (row.round.status === 'unavailable') return 'Unavailable';
  return badge;
}

function roundPointsText(row: TiltRoundRow): string {
  if (row.round.status === 'unavailable') return 'Unavailable';
  if (row.round.points === null) return '–';
  return pointsText(row.round.points);
}

/** Per-hole Tilt points for one round, with each golfer's multiplier for their next hole. */
export function TiltScorecard({ roundName, rows }: {
  readonly roundName: string;
  readonly rows: readonly TiltRoundRow[];
}) {
  const numbers = holeNumbers(rows);
  return <div className="tilt-scorecard" role="region" tabIndex={0} aria-label={`${roundName} Tilt scorecard`}>
    <table>
      <caption>{roundName}: points per hole. A multiplier mark shows a hole played on Tilt.</caption>
      <thead>
        <tr>
          <th scope="col">Golfer</th>
          <th scope="col">Multiplier</th>
          {numbers.map((number) => <th scope="col" key={number}>{number}</th>)}
          <th scope="col">Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const onTilt = (row.round.currentMultiplier ?? 1) > 1;
          return <tr key={row.playerId}>
            <th scope="row">{row.displayName}</th>
            <td><span className={onTilt ? 'tilt-badge tilt-badge-on' : 'tilt-badge'}>
              {nextHoleText(row)}</span></td>
            {numbers.map((number) => <HoleCell key={number}
              hole={row.round.holes.find((hole) => hole.number === number)} />)}
            <td className="tilt-total">{roundPointsText(row)}</td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}
