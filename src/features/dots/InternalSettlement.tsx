import type { InternalGameSettlement } from '../../domain/dot-settlement';
import { formatMoney, moneyDirection, signedMoney } from '../../domain/money';
import { PlayerName } from '../player-names';
import { playerInitials } from '../../domain/player-initials';
import './internal-settlement.css';
import type { NassauDotsLink } from './nassau-dots-settlement';
import { perDotText } from './nassau-dot-price';
import { everyoneSettles, nassauPriceText, nassauSettlesText, teamName, unallocatedText } from './nassau-dots-settlement';

type Pairwise = InternalGameSettlement['pairwise'][number];

/** A golfer's net planned amount: "+$x" when collecting, "−$x" when paying, "$0.00" when even. */
function netMoneyLabel(minor: number | null): string {
  return minor === null ? 'Unavailable' : signedMoney(minor);
}

/** The net amount shown for a golfer: pending dots are not yet a zero or an unavailable amount. */
function playerMoneyLabel(settlement: InternalGameSettlement, minor: number | null): string {
  if (settlement.status === 'unavailable') return netMoneyLabel(null);
  if (settlement.status === 'pending' && minor === null) return 'Pending';
  return netMoneyLabel(minor);
}

/** How Dots linked to a Nassau prices and settles, under the rate. */
function NassauDotsMethod({ settlement, link, name }: {
  readonly settlement: InternalGameSettlement;
  readonly link: NassauDotsLink;
  readonly name: (playerId: string) => string;
}) {
  const leftover = unallocatedText(settlement.nassauDotPrice);
  return <>
    <p>{nassauPriceText(settlement.nassauDotPrice, link.nassau)}</p>
    {leftover && <p>{leftover}</p>}
    <p>{nassauSettlesText(link.nassau, name)}</p>
    <p>Settles on its own line, not inside the Nassau bets.</p>
  </>;
}

/**
 * One head-to-head comparison from this golfer's side, worded like the net total:
 * "Owes Alex $2.00" when this golfer is behind Alex, "Due $2.00 from Alex" when ahead.
 */
function pairwiseLabel(pair: Pairwise, playerId: string, name: (id: string) => string): string {
  const amount = formatMoney(pair.amountMinor, 'USD');
  if (pair.fromPlayerId === playerId) return `Owes ${name(pair.toPlayerId)} ${amount}`;
  return `Due ${amount} from ${name(pair.fromPlayerId)}`;
}


/** A golfer's earned count with its unit: "1 dot", "3 dots", "—" while unavailable. */
function countText(count: number | null, plural: string, singular: string): string {
  if (count === null) return '—';
  const unit = Math.abs(count) === 1 ? singular : plural;
  return `${String(count)} ${unit}`;
}

export function InternalSettlement({ settlement, gameNames = [], ranked = false, progress = [], sourceLabels = ['Base', 'Specials'], provisional = false,
  unit = 'dots', nassauLink }: {
  readonly settlement: InternalGameSettlement;
  readonly gameNames?: readonly string[];
  readonly ranked?: boolean;
  readonly progress?: readonly { readonly playerId: string; readonly label: string }[];
  readonly sourceLabels?: readonly [string, string];
  readonly provisional?: boolean;
  /** What the game counts: Dots and Wolf earn dots; Nines earns points. */
  readonly unit?: 'dots' | 'points';
  /** Dots linked to a Nassau, which settles alone at its own price per dot, by the Nassau's sides. */
  readonly nassauLink?: NassauDotsLink | undefined;
}) {
  const singular = unit === 'dots' ? 'dot' : 'point';
  const name = (id: string) => settlement.players.find((player) => player.playerId === id)?.displayName ?? 'Golfer unavailable';
  const pointsOnly = settlement.status === 'points-only';
  // A Nassau price can round to zero (a 1¢ Front stake), so its method still explains the price and leftover cent.
  const showMethod = !pointsOnly || nassauLink !== undefined;
  const sources = gameNames.join(' + ');
  const players = ranked ? [...settlement.players].sort((a, b) => a.totalDots === null ? b.totalDots === null ? 0 : 1
    : b.totalDots === null ? -1 : b.totalDots - a.totalDots) : settlement.players;
  // Number golfers with identical names in the order shown, which is the ranked order when ranked.
  const initials = playerInitials(players);
  const total = settlement.players.every((player) => player.totalDots !== null)
    ? settlement.players.reduce((sum, player) => sum + BigInt(player.totalDots ?? 0), 0n) : null;
  const [baseLabel, specialLabel] = sourceLabels;
  return <section className="game-results internal-settlement" aria-label={`Group ${String(settlement.groupNumber)} ${sources ? `${sources} ` : ''}internal settlement`}>
    <h3>Group {settlement.groupNumber}{sources && ` · ${sources}`}{ranked && ' · Combined standings'}</h3>
    <p className="internal-settlement-status">{pointsOnly ? `${settlement.players.length === 1 ? 'Solo stats only · No money' : 'No money configured · Points-only'}${provisional ? ' · Provisional' : ''}` : settlement.status === 'complete' ? 'Planned settlement · Not paid'
      : settlement.status === 'unavailable' ? 'Settlement unavailable' : 'Provisional settlement · Not paid'}</p>
    {nassauLink && settlement.nassauDotPrice && <p className="internal-settlement-status">
      {perDotText(settlement.nassauDotPrice.priceMinor)} · Separate from the Nassau bets</p>}
    <div role="region" aria-label={`Combined earned ${unit} and planned money`}>
      <ol className="internal-settlement-list" aria-label={ranked ? 'Combined standings'
        : pointsOnly && settlement.players.length === 1 ? 'Solo earned dots' : 'Individual net settlement'}>
        {players.map((player) => {
          const canRank = ranked && settlement.status !== 'unavailable' && player.totalDots !== null;
          const position = canRank ? players.findIndex((other) => other.totalDots === player.totalDots) + 1 : null;
          const tied = canRank && players.filter((other) => other.totalDots === player.totalDots).length > 1;
          const progressLabel = progress.find((entry) => entry.playerId === player.playerId)?.label;
          return <li key={player.playerId} className={ranked ? 'internal-ranked' : undefined}><details>
            <summary>
              {ranked && <span className="internal-settlement-position" aria-label={position === null ? 'Unranked'
                : `${tied ? 'Tied position' : 'Position'} ${String(position)}`}>{position === null ? '—' : `${tied ? 'T' : ''}${String(position)}`}</span>}
              <span>
                <span className="internal-settlement-name">
                  <PlayerName name={player.displayName} initials={initials.get(player.playerId)} /></span>
                <span className="internal-settlement-points">{countText(player.totalDots, unit, singular)}</span>
                {(gameNames.length > 1 || player.baseDots !== 0 && player.specialDots !== 0)
                  && <small className="internal-settlement-source">{baseLabel} {player.baseDots ?? '—'} + {specialLabel} {player.specialDots ?? '—'}</small>}
                {progressLabel && <small className="internal-settlement-source">{progressLabel}</small>}
                {nassauLink && teamName(nassauLink.nassau, player.playerId) !== undefined
                  && <small className="internal-settlement-source">
                    {teamName(nassauLink.nassau, player.playerId)} · team dots</small>}
              </span>
              <strong className="internal-settlement-money" data-money={pointsOnly || settlement.status === 'unavailable'
                ? undefined : moneyDirection(player.netMinor)}>{pointsOnly ? 'Points-only' : playerMoneyLabel(settlement, player.netMinor)}</strong>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
            </summary>
            <div className="internal-settlement-calculation">
              <p>{pointsOnly ? `Earned ${unit} only; no money configured.` : `How calculated · One net amount across the ${settlement.players.length === 4 ? 'foursome' : `${String(settlement.players.length)} players`}.`}</p>
              {!pointsOnly && settlement.status !== 'unavailable' && total !== null && player.totalDots !== null && settlement.stakeMinor !== null
                && everyoneSettles(nassauLink?.nassau)
                && player.netMinor !== null && <p>({settlement.players.length} × {player.totalDots} − {String(total)}) × {formatMoney(settlement.stakeMinor, 'USD')}
                  {' = '}{netMoneyLabel(player.netMinor)}</p>}
              {!pointsOnly && <ul>{settlement.pairwise.filter((pair) => pair.fromPlayerId === player.playerId || pair.toPlayerId === player.playerId)
                .map((pair, index) => <li key={index} data-money={pair.amountMinor === 0 ? undefined
                  : pair.fromPlayerId === player.playerId ? 'owes' : 'due'}>{pairwiseLabel(pair, player.playerId, name)}</li>)}</ul>}
              {!pointsOnly && <p>Comparisons explain this net amount, not additional payments.</p>}
            </div>
          </details></li>;
        })}
      </ol>
    </div>
    {showMethod && <details className="internal-settlement-method"><summary>Rate and settlement method</summary>
      <p>{gameNames.length > 1 ? 'One combined settlement for these explicitly linked games.'
        : 'Independent game settlement; other unlinked games settle separately.'}</p>
      {nassauLink ? <NassauDotsMethod settlement={settlement} link={nassauLink} name={name} />
        : <p>{settlement.stakeMinor === null ? 'Rate unavailable.' : `${formatMoney(settlement.stakeMinor, 'USD')} per ${singular} difference against each other golfer.`}</p>}
      {!pointsOnly && <p>Total to settle: {settlement.totalToSettleMinor === null ? 'Unavailable'
        : formatMoney(settlement.totalToSettleMinor, 'USD')}{settlement.status !== 'complete' && ' · Provisional'}</p>}
    </details>}
  </section>;
}
