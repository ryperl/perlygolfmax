import type { NassauBetResult, NassauMatchResult, PressMatchGameDefinition, NassauResults } from '../../domain/nassau';
import { moneyDirection, signedMoney } from '../../domain/money';
import { matchSideName } from './match-side-name';
import { blockingStalePressCount, earlierSidesReview } from './earlier-sides-review';
import type { MatchNames } from './nassau-board';
import {
  betRecord, betStatusThrough, latestSavedIndex, playerBetRecord, rankedSettlement, segmentTitle,
} from './nassau-board';
import './nassau.css';

type Players = readonly { readonly playerId: string; readonly displayName: string }[];

function pressCountText(count: number): string {
  if (count === 0) return 'No presses';
  if (count === 1) return '+1 press';
  return `+${String(count)} presses`;
}

function recordText(record: { won: number; lost: number; pushed: number }): string {
  const base = `Bets ${String(record.won)}–${String(record.lost)}`;
  if (record.pushed === 0) return base;
  return `${base}–${String(record.pushed)}`;
}

/** Says how complete the ranked amounts are; partial totals count resolved bets only. */
function settlementNote(settlement: NassauResults['settlement']): string {
  const pending = `${String(settlement.pendingBetCount)} pending`;
  if (settlement.status === 'partial') {
    return `Resolved bets only · ${String(settlement.resolvedBetCount)} settled · ${pending}`;
  }
  if (settlement.status === 'pending') return `No bets settled yet · ${pending}`;
  if (settlement.status === 'unavailable') return 'Settlement unavailable';
  return `${String(settlement.resolvedBetCount)} bets settled`;
}

function moneyText(value: number | null, status: NassauResults['settlement']['status']): string {
  if (value !== null) return signedMoney(value);
  if (status === 'pending') return 'Pending';
  return 'Unavailable';
}

function SegmentTile({ match, primary, names, singleMatch }: {
  readonly match: NassauMatchResult;
  readonly primary: NassauBetResult;
  readonly names: MatchNames;
  readonly singleMatch: boolean;
}) {
  const bets = match.bets.filter((bet) => bet.segment === primary.segment);
  const presses = bets.length - 1;
  const record = betRecord(bets);
  const status = betStatusThrough(match, primary, latestSavedIndex(match), names);
  return <li className="nassau-tile">
    <span className="nassau-tile-title">{segmentTitle(primary, singleMatch, match)}</span>
    <strong>{status.text}</strong>
    <span>{pressCountText(presses)}</span>
    <span className="nassau-tile-record">Bets {record.a}–{record.b}</span>
  </li>;
}

/**
 * The Leaderboard's compact Nassau or Match Play view: golfers ranked by saved planned net, then each match's
 * main bets at a glance. Every bet and press is on the Games tab.
 */
export function NassauStandings({ game, result, players = [], onOpenGames }: {
  readonly game: PressMatchGameDefinition;
  readonly result: NassauResults | undefined;
  readonly players?: Players;
  readonly onOpenGames?: () => void;
}) {
  const label = game.kind === 'match-play' ? 'Match Play' : 'Nassau';
  const singleMatch = game.kind === 'match-play';
  function playerName(id: string): string {
    return players.find((entry) => entry.playerId === id)?.displayName ?? 'Golfer unavailable';
  }
  if (!result) return <p>Saved match results unavailable. Refresh to retry.</p>;
  const settlement = result.settlement;
  const staleCount = blockingStalePressCount(result);
  const review = earlierSidesReview(result);
  return <section className="nassau-standings" aria-label={`${game.name} standings`}>
    <ol className="nassau-ranks" aria-label={`${label} planned net`}>
      {rankedSettlement(settlement.players).map(({ player, position }) => <li key={player.playerId}>
        <span className="nassau-rank">{position ?? '—'}</span>
        <span className="nassau-rank-name">
          <strong>{playerName(player.playerId)}</strong>
          <small>{recordText(playerBetRecord(result, player.playerId))}</small>
        </span>
        <strong data-money={moneyDirection(player.netMinor)}>{moneyText(player.netMinor, settlement.status)}</strong>
      </li>)}
    </ol>
    {result.matches.map((match) => {
      const names = { a: matchSideName(match.sideA, players), b: matchSideName(match.sideB, players) };
      const primaries = match.bets.filter((bet) => bet.origin === 'primary');
      return <section key={match.id} className="nassau-tiles-match" aria-label={`${names.a} vs ${names.b}`}>
        <h4>{names.a} vs {names.b}</h4>
        <ul className="nassau-tiles" data-count={primaries.length}>
          {primaries.map((bet) => <SegmentTile key={bet.id} match={match} primary={bet} names={names}
            singleMatch={singleMatch} />)}
        </ul>
      </section>;
    })}
    <p className="game-hint">
      Tiles show each main bet · {settlementNote(settlement)} · Planned only · Not paid
    </p>
    {staleCount > 0 && <p role="status">
      {staleCount} stale press declaration(s). Saved declarations remain read-only; refresh and review match inputs.
    </p>}
    {review !== null && <p role="status">{review}</p>}
    {onOpenGames && <button type="button" onClick={onOpenGames}>Every bet and press</button>}
  </section>;
}
