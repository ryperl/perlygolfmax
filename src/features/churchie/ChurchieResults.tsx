import type { ChurchieGameDefinition } from '../../domain/churchie';
import type { RoundGameResult } from '../../domain/games';
import { DotSpecialReviewNotice, InternalSettlement } from '../dots';
import { gameDisplayName } from '../games';
import './churchie.css';

function statusText(status: 'complete' | 'in-progress' | 'unavailable'): string {
  if (status === 'complete') return 'Saved earned dots';
  if (status === 'unavailable') return 'Unavailable comparisons: no final total or settlement.';
  return 'Provisional: pending holes are not ties.';
}

export function ChurchieResults({ game, result }: {
  readonly game: ChurchieGameDefinition;
  readonly result: RoundGameResult | undefined;
}) {
  const receipt = result?.churchy;
  const name = gameDisplayName(game);
  if (!receipt) return <p>Churchie results unavailable. Refresh saved scores.</p>;
  const handicapLabel = game.handicapRule === 'full-course-v1' ? 'CH' : 'SO';
  return <section className="churchie-results" aria-label={`${name} · Group ${String(game.groupNumber)} results`}>
    <h3>{name} · Group {game.groupNumber}</h3>
    <p>{game.handicapRule === 'full-course-v1' ? 'Full captured CH' : 'SO off lowest in saved group'} · Specials use personal gross.</p>
    <p>{statusText(receipt.status)}</p>
    <DotSpecialReviewNotice reviews={receipt.reviewRequired} players={result.players} />
    {game.orderMode === 'approach' && !receipt.order && <p className="game-hint">
      Partner order is not saved. Choose the approach order on hole {receipt.holes[0]?.number ?? '—'} in score entry.
    </p>}
    {receipt.internalSettlement && result.version === game.version
      ? <InternalSettlement settlement={receipt.internalSettlement} gameNames={[name]} ranked
        provisional={receipt.status !== 'complete'}
        progress={result.players.map((player) => ({ playerId: player.playerId,
          label: `${String(player.holesScored)}/${String(player.totalHoles)} holes · ${handicapLabel} ${String(player.playingHandicap ?? 'unavailable')}`,
        }))} />
      : <p>Planned settlement unavailable. Refresh saved scores.</p>}
    {(receipt.unawardedHigh !== 0 || receipt.unawardedLow !== 0) && <p>Unawarded High carry: {receipt.unawardedHigh ?? 'uncertain'} ·
      Low carry: {receipt.unawardedLow ?? 'uncertain'}. Final tied carries are not awarded.</p>}
  </section>;
}
