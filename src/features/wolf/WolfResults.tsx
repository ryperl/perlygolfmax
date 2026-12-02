import type { WolfGameDefinition, WolfResults as Results } from '../../domain/wolf';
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

export function WolfResults({ game, result }: {
  readonly game: WolfGameDefinition;
  readonly result: Results | undefined;
}) {
  const name = (id: string) => result?.players.find((player) => player.playerId === id)?.displayName ?? 'Golfer unavailable';
  const initials = playerInitials(result?.players ?? []);
  return <section className={`game-results wolf-results${game.version === 2 ? ' wolf-results-earned' : ''}`} aria-label={`${game.name} results`}>
    <h3>{game.name}</h3>
    <p>{game.basis === 'gross' ? 'Gross' : game.handicapRule === 'full-course-v1'
      ? 'Net · Full captured CH' : 'Net · SO off lowest in saved group'} · {game.version === 2 ? 'Saved earned dots' : 'Legacy transfer balance'} · Ties zero, no carry</p>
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
