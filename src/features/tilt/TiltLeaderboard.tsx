import { formatMoney, moneyDirection } from '../../domain/money';
import type { TiltPayout } from '../../domain/tilt-payout';
import type { TiltRoundRow, TiltStandings } from '../../domain/tilt-standings';
import { placeLabel, pointsText, standingTotalText } from './tilt-labels';

function payoutFor(payout: TiltPayout, playerId: string): string {
  const award = payout.awards.find((candidate) => candidate.playerId === playerId);
  if (!award) return '–';
  return formatMoney(award.amountMinor, 'USD');
}

/** Cumulative event standings with each golfer's projected payout. */
export function TiltEventLeaderboard({ standings, payout }: {
  readonly standings: TiltStandings;
  readonly payout: TiltPayout;
}) {
  const caption = payout.projected ? 'Event leaderboard, payouts projected' : 'Event leaderboard';
  return <div className="tilt-table-scroll" role="region" tabIndex={0} aria-label="Event leaderboard"><table
    className="tilt-table">
    <caption>{caption}</caption>
    <thead>
      <tr>
        <th scope="col"><abbr title="Position">Pos.</abbr></th>
        <th scope="col">Golfer</th>
        <th scope="col">Points</th>
        <th scope="col">Rounds</th>
        <th scope="col">Payout</th>
      </tr>
    </thead>
    <tbody>
      {standings.players.map((standing) => <tr key={standing.playerId}>
        <td>{placeLabel(standing)}</td>
        <th scope="row">{standing.displayName}</th>
        <td>{standingTotalText(standing)}</td>
        <td>{standing.roundsPlayed}/{standing.rounds.length}</td>
        <td data-money={moneyDirection(payout.awards.find((award) => award.playerId === standing.playerId)?.amountMinor ?? null)}>
          {payoutFor(payout, standing.playerId)}</td>
      </tr>)}
    </tbody>
  </table></div>;
}

function thruText(row: TiltRoundRow): string {
  if (row.round.status === 'complete') return 'F';
  if (row.round.status === 'unavailable') return '–';
  return String(row.round.holesCounted);
}

/** Keeps unavailable, waiting and not-started rounds distinct from each other and from a real score. */
function roundPointsText(row: TiltRoundRow): string {
  if (row.round.status === 'unavailable') return 'Unavailable';
  if (row.round.status === 'not-started') return 'Not started';
  if (row.round.points === null) return 'Waiting';
  return pointsText(row.round.points);
}

/** One round's standings by that round's points. */
export function TiltRoundLeaderboard({ roundName, rows }: {
  readonly roundName: string;
  readonly rows: readonly TiltRoundRow[];
}) {
  return <div className="tilt-table-scroll" role="region" tabIndex={0} aria-label={`${roundName} leaderboard`}><table
    className="tilt-table">
    <caption>{roundName} leaderboard</caption>
    <thead>
      <tr>
        <th scope="col"><abbr title="Position">Pos.</abbr></th>
        <th scope="col">Golfer</th>
        <th scope="col">Points</th>
        <th scope="col">Thru</th>
      </tr>
    </thead>
    <tbody>
      {rows.map((row) => <tr key={row.playerId}>
        <td>{placeLabel(row)}</td>
        <th scope="row">{row.displayName}</th>
        <td>{roundPointsText(row)}</td>
        <td>{thruText(row)}</td>
      </tr>)}
    </tbody>
  </table></div>;
}
