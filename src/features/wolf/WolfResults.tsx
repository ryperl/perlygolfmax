import type { WolfGameDefinition, WolfOrderReceipt, WolfResults as Results } from '../../domain/wolf';
import { WolfSoloProgress } from './WolfSoloProgress';
import { PlayerName } from '../player-names';
import { playerInitials } from '../../domain/player-initials';

/** Lists holes whose saved choice was made for a different Wolf before the order changed, or null when none. */
function earlierOrderReview(result: Results): string | null {
  const holes = result.holes.filter((hole) => hole.earlierOrderChoice === true).map((hole) => hole.number);
  if (holes.length === 0) return null;
  const label = holes.length === 1 ? 'Hole' : 'Holes';
  return `Needs review: ${label} ${holes.join(', ')} kept a declaration made for a different Wolf before the order changed. `
    + 'It is not counted; record those holes again in score entry.';
}

/** "Hank → Moe → Lou → Sal", or what to do while a first-tee order is still to be chosen. */
function orderText(order: WolfOrderReceipt | null, name: (id: string) => string): string {
  if (!order) return 'Chosen on the group\'s first tee in score entry';
  return order.playerIds.map(name).join(' → ');
}

export function WolfResults({ game, result, order, players = [] }: {
  readonly game: WolfGameDefinition;
  readonly result: Results | undefined;
  /**
   * The rotation in use now. It lives here rather than on every score entry hole. Undefined leaves the line out,
   * null means a first-tee order is still to be chosen.
   */
  readonly order?: WolfOrderReceipt | null | undefined;
  /** The round's golfers, so the order can name them before any Wolf result is saved. */
  readonly players?: readonly { readonly playerId: string; readonly displayName: string }[];
}) {
  const name = (id: string) => {
    const golfer = result?.players.find((player) => player.playerId === id)
      ?? players.find((player) => player.playerId === id);
    return golfer?.displayName ?? 'Golfer unavailable';
  };
  const initials = playerInitials(result?.players ?? []);
  return <section className={`game-results wolf-results${game.version === 2 ? ' wolf-results-earned' : ''}`} aria-label={`${game.name} results`}>
    <h3>{game.name}</h3>
    <p>{game.basis === 'gross' ? 'Gross' : game.handicapRule === 'full-course-v1'
      ? 'Net · Full captured CH' : 'Net · SO off lowest in saved group'} · {game.version === 2 ? 'Saved earned dots' : 'Legacy transfer balance'} · Ties zero, no carry</p>
    {order !== undefined && <p className="wolf-results-order">Wolf order: {orderText(order, name)}
      {order?.recordedLate && <small> · Order recovered after scoring</small>}</p>}
    {!result ? <p>Saved Wolf results unavailable. Refresh to retry.</p> : <>
      <p>{result.status}{game.version === 1 && ' · No dollar settlement'}</p>
      <WolfSoloProgress game={game} holes={result.holes} players={result.players} />
      {earlierOrderReview(result) !== null && <p role="status">{earlierOrderReview(result)}</p>}
      <div className="game-scroll" role="region" aria-label="Wolf ledger" tabIndex={0}><table>
        <caption>{game.version === 2 ? 'Saved earned base-game dots · Not transfers' : 'Saved zero-sum dot ledger'}</caption>
        <thead><tr><th scope="col">Golfer</th>{game.version === 1 && <><th scope="col">Won</th><th scope="col">Lost</th></>}
          <th scope="col">{game.version === 2 ? 'Earned dots' : 'Dot balance'}</th><th scope="col">Holes</th></tr></thead>
        <tbody>{result.players.map((player) => <tr key={player.playerId}><th scope="row">
          <PlayerName name={player.displayName} initials={initials.get(player.playerId)} /></th>
          {game.version === 1 && <><td>{player.dotsWon ?? '—'}</td><td>{player.dotsLost ?? '—'}</td></>}<td>{player.balance ?? '—'}</td>
          <td>{player.holesScored}/{player.totalHoles} · {player.status}</td></tr>)}</tbody>
      </table></div>
      {result.comeback && <p>{result.comeback.status === 'saved' ? 'Saved comeback Wolf'
        : result.comeback.status === 'available' ? 'Available comeback Wolf' : 'Comeback selection pending'}
        {result.comeback.receipt && `: ${name(result.comeback.receipt.wolfId)}`}
        {result.comeback.changed && ' · Earlier results changed; saved Wolf selection is retained.'}</p>}
    </>}
  </section>;
}
