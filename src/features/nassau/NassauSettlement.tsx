import type { NassauResults } from '../../domain/nassau';
import { formatMoney, moneyDirection, signedMoney } from '../../domain/money';
import { playerBetRecord } from './nassau-board';

type Settlement = NassauResults['settlement'];

function totalBets(result: NassauResults): number {
  return result.matches.reduce((sum, match) => sum + match.bets.length, 0);
}

function settledLine(result: NassauResults): string {
  const settlement = result.settlement;
  if (settlement.status === 'unavailable') return 'Settlement unavailable';
  if (settlement.status === 'pending') return 'No bets settled yet';
  const counts = `${String(settlement.resolvedBetCount)} of ${String(totalBets(result))} bets settled`;
  if (settlement.status === 'partial') return `${counts} · Resolved bets only, not final`;
  return counts;
}

function netMoney(value: number | null, settlement: Settlement): string {
  if (value !== null) return signedMoney(value);
  if (settlement.status === 'pending') return 'Pending';
  return 'Unavailable';
}

function recordText(record: { won: number; lost: number; pushed: number }): string {
  const parts = [`Won ${String(record.won)}`, `Lost ${String(record.lost)}`];
  if (record.pushed > 0) parts.push(`Pushed ${String(record.pushed)}`);
  return parts.join(' · ');
}

/** The planned net for each golfer across every bet, with their bet record. Planned only; the app moves no money. */
export function NassauSettlement({ result, label, playerName }: {
  readonly result: NassauResults;
  readonly label: string;
  readonly playerName: (playerId: string) => string;
}) {
  const settlement = result.settlement;
  const showUnallocated = settlement.unallocatedMinor !== null && settlement.unallocatedMinor !== 0;
  return <section className="nassau-settlement" aria-label={`${label} planned settlement`}>
    <div className="nassau-settlement-head">
      <h4>Planned settlement</h4>
      <span>{settledLine(result)}</span>
    </div>
    <ul>
      {settlement.players.map((player) => <li key={player.playerId}>
        <span className="nassau-settlement-name">{playerName(player.playerId)}</span>
        <strong data-money={moneyDirection(player.netMinor)}>{netMoney(player.netMinor, settlement)}</strong>
        <small>{recordText(playerBetRecord(result, player.playerId))}</small>
      </li>)}
    </ul>
    {showUnallocated && <p>
      Unallocated {formatMoney(settlement.unallocatedMinor, 'USD')}: cents that do not split evenly.
    </p>}
    <p className="game-hint">Planned only · Not paid</p>
  </section>;
}
