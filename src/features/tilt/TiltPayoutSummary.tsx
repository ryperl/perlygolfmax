import { formatMoney, moneyDirection } from '../../domain/money';
import type { TiltPayout } from '../../domain/tilt-payout';
import { ordinal, placeLabel } from './tilt-labels';

/** Who is in the money and how much. Shares stay labelled projected until every round is complete. */
export function TiltPayoutSummary({ title, payout }: { readonly title: string; readonly payout: TiltPayout }) {
  return <section className="tilt-payout" aria-label={title}>
    <h3>{payout.projected ? `${title} (projected)` : title}</h3>
    {payout.awards.length === 0 ? <p>No one is in the money yet.</p> : <ul>
      {payout.awards.map((award) => <li key={award.playerId}>
        <span className="tilt-payout-place">{placeLabel(award)}</span>
        <span>{award.displayName}</span>
        <strong data-money={moneyDirection(award.amountMinor)}>{formatMoney(award.amountMinor, 'USD')}</strong>
        {award.tied && <span className="tilt-payout-note">Tied for {ordinal(award.place)}, place money split</span>}
      </li>)}
    </ul>}
    {payout.unallocatedMinor > 0 && <p>Not yet allocated: {formatMoney(payout.unallocatedMinor, 'USD')}</p>}
  </section>;
}
