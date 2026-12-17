import type { WolfOrderReceipt } from '../../domain/wolf';
import { useRef, useState } from 'react';
import type { GamePlayerResult, GameTeamResult, RoundGameDefinition, RoundGameResult } from '../../domain/games';
import { gameResultTotal, gameResultUnit, isTeamGameDefinition } from '../../domain/games';
import { ballDropResultHint, gameScoringLabel, gameUnavailableMessage } from './game-presentation';
import { ChurchieResults } from '../churchie';
import { NassauResults } from '../nassau';
import { WolfResults } from '../wolf';
import { DotsResults } from '../dots';
import { PlayerName } from '../player-names';
import { HowThisWorks } from '../how-this-works';
import { playerInitials } from '../../domain/player-initials';

function progress(player: GamePlayerResult | GameTeamResult): string {
  return player.status === 'unavailable'
    ? 'Unavailable'
    : player.status === 'complete' ? 'Complete'
      : `${String(player.holesScored)}/${String(player.totalHoles)} holes · In progress`;
}

function handicap(value: number): string {
  return value < 0 ? `+${String(Math.abs(value))}` : String(value);
}

export function GameResults({ game, result, holeNumbers, players, stringRulesVersion, dotsCategorySweepsVersion, holePars, playedHoles,
  wolfOrder }: {
  readonly game: RoundGameDefinition;
  readonly result: RoundGameResult | undefined;
  readonly holeNumbers: readonly number[];
  readonly players?: readonly { readonly playerId: string; readonly displayName: string }[];
  /** The round's saved rule markers, so Dots help matches the saved totals. */
  readonly stringRulesVersion?: 1 | 2 | undefined;
  readonly dotsCategorySweepsVersion?: 0 | 1 | undefined;
  /** Hole pars, so pending Dots holes can name the contest they wait on. */
  readonly holePars?: readonly { readonly number: number; readonly par: number }[] | undefined;
  /** Holes with any saved entry, so pending Dots notes skip holes not yet reached. */
  readonly playedHoles?: ReadonlySet<number> | undefined;
  /** A Wolf game's current rotation; null while its first-tee order is still to be chosen. */
  readonly wolfOrder?: WolfOrderReceipt | null | undefined;
}) {
  const [nine, setNine] = useState<'front' | 'back'>('front');
  const [query, setQuery] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const scroll = useRef<HTMLDivElement | null>(null);
  const layout = [...holeNumbers].sort((left, right) => left - right);
  const front = layout.filter((number) => number <= 9);
  const back = layout.filter((number) => number > 9);
  const showBack = front.length === 0 || nine === 'back' && back.length > 0;
  const visible = showBack ? back : front;
  const label = showBack ? 'Back nine' : 'Front nine';
  const unavailable = new Map<string, string[]>();
  const teamGame = isTeamGameDefinition(game);
  const unit = gameResultUnit(game);
  const rows = teamGame ? result?.teams ?? [] : result?.players ?? [];
  // Team rows keep their team names; only individual golfers shorten to initials.
  const initials = playerInitials(result?.players ?? []);
  const matching = rows.filter((player) => `${player.displayName} ${'playerIds' in player
    ? player.playerIds.map((id) => result?.players.find((member) => member.playerId === id)?.displayName ?? '').join(' ') : ''}`
    .toLowerCase().includes(query.trim().toLowerCase()));
  const pageSize = 12;
  const page = Math.min(pageIndex, Math.max(0, Math.ceil(matching.length / pageSize) - 1));
  for (const player of matching.slice(page * pageSize, (page + 1) * pageSize)) {
    if (player.status !== 'unavailable') continue;
    const reason = gameUnavailableMessage(player.strokeGame?.unavailableReason ?? player.unavailableReason);
    unavailable.set(reason, [...(unavailable.get(reason) ?? []), player.displayName]);
  }
  function showNine(value: 'front' | 'back') {
    setNine(value);
    if (scroll.current) scroll.current.scrollLeft = 0;
  }

  if (game.kind === 'churchy') return <ChurchieResults game={game} result={result} />;
  if (game.kind === 'nassau' || game.kind === 'match-play') {
    return <NassauResults game={game} result={result?.nassau} {...(players ? { players } : {})}
      {...(holePars ? { holePars } : {})} />;
  }
  if (game.kind === 'wolf') return <WolfResults game={game} result={result?.wolf} order={wolfOrder}
    {...(players ? { players } : {})} />;
  if (game.kind === 'dots') {
    return <DotsResults game={game} result={result?.dots} highLow={result?.dotsHighLow} players={result?.players}
      stringRulesVersion={stringRulesVersion} dotsCategorySweepsVersion={dotsCategorySweepsVersion} layout={holePars} playedHoles={playedHoles} />;
  }
  return (
    <section className="game-results" aria-label={`${game.name} results`}>
      <h3>{game.name}</h3>
      <p>{gameScoringLabel(game)}</p>
      {game.kind === 'nines' && <p className="game-hint">{ninesResultHint(result)}</p>}
      {game.kind === 'sixes' && <p className="game-hint">{sixesResultHint(game.rotationHoles, result)}</p>}
      {game.kind === 'ball-drop' && <HowThisWorks className="game-hint"><p>{ballDropResultHint(game.format)}</p></HowThisWorks>}
      {game.kind === 'skins' && <HowThisWorks className="game-hint"
        summary={`${String(result?.unawardedSkins ?? 0)} unawarded · ${String(result?.pendingSkins ?? holeNumbers.length)} pending`}>
        <p>Skins wait for every golfer&apos;s saved disposition. Pickup and DNF are ineligible; zero means a resolved hole
          without a win. Final tied skins stay unawarded.</p>
      </HowThisWorks>}
      {teamGame && game.kind !== 'ball-drop' && <HowThisWorks className="game-hint">
        <p>Team-hole points wait for every teammate&apos;s saved individual points. Blank means pending; zero is a saved
          points score.</p>
      </HowThisWorks>}
      {teamGame && result?.teamSetupRequired ? <p>Update team assignments. The saved teams no longer match this round&apos;s golfers. Edit this game to repair assignments.</p>
        : !result || rows.length === 0 ? <p>Results are unavailable.</p> : <>
        {rows.length > pageSize && <div>
          <label>Find {teamGame ? 'teams or golfers' : 'golfers'} in {game.name}<input type="search" value={query} onChange={(event) => {
            setQuery(event.target.value); setPageIndex(0);
          }} /></label>
          <p>{matching.length} of {rows.length} {teamGame ? 'teams' : 'golfers'} · Page {page + 1} of {Math.max(1, Math.ceil(matching.length / pageSize))}</p>
          <div className="game-actions" aria-label={`${game.name} result pages`}>
            <button type="button" disabled={page === 0} onClick={() => { setPageIndex(page - 1); }}>Previous results</button>
            <button type="button" disabled={(page + 1) * pageSize >= matching.length} onClick={() => { setPageIndex(page + 1); }}>Next results</button>
          </div>
        </div>}
        {matching.length === 0 && <p>No results match your search.</p>}
        {front.length > 0 && back.length > 0 && <div className="game-card-nines" role="group" aria-label={`${game.name} holes to display`}>
          <button type="button" aria-pressed={!showBack} onClick={() => { showNine('front'); }}>Front 9</button>
          <button type="button" aria-pressed={showBack} onClick={() => { showNine('back'); }}>Back 9</button>
        </div>}
        <div className="game-scroll game-card-scroll" role="region" aria-label={`${game.name} ${unit} scorecard`} tabIndex={0} ref={scroll}>
          <table>
            <caption>{label} · {unit === 'points' ? 'Points' : unit === 'strokes' ? `${game.basis === 'gross' ? 'Gross' : 'Net'} strokes` : unit === 'skins' ? 'Skins awarded' : 'Strokes to par'}</caption>
            <thead><tr><th scope="col">{teamGame ? 'Team' : 'Player'}</th>
              {visible.map((number) => <th scope="col" key={number}>{number}</th>)}
              <th scope="col">Out</th><th scope="col">In</th><th scope="col">Total</th>
              {game.kind === 'stroke-play' && <th scope="col">To par</th>}
            </tr></thead>
            <tbody>{matching.slice(page * pageSize, (page + 1) * pageSize).map((player) => <tr key={'teamId' in player ? player.teamId : player.playerId}>
              <th scope="row"><span className="game-player-name">{'teamId' in player ? player.displayName
                : <PlayerName name={player.displayName} initials={initials.get(player.playerId)} />}</span>
                {'playerIds' in player && <small className="game-player-meta">{player.playerIds.map((id) =>
                  result.players.find((member) => member.playerId === id)?.displayName ?? 'Golfer unavailable').join(' · ')}</small>}
                {game.basis === 'net' && 'playingHandicap' in player && <small className="game-player-meta">Playing handicap {player.playingHandicap === null ? '—' : handicap(player.playingHandicap)}</small>}
                <small className="game-player-meta">{progress(player)}</small>
              </th>
              {visible.map((number) => {
                const outcome = player.strokeGame?.holes.find((hole) => hole.number === number);
                const points = player.strokeGame ? outcome?.value : player.holes.find((hole) => hole.number === number)?.points;
                const counting = outcome?.countingPlayerIds.map((id) => result.players.find((entry) => entry.playerId === id)?.displayName ?? 'Golfer unavailable').join(' + ');
                return <td key={number} aria-label={teamGame && player.status !== 'unavailable' && points == null ? 'Pending' : undefined}>{player.status === 'unavailable'
                  ? <span aria-label="Unavailable">—</span>
                  : <span title={counting || undefined}>{points ?? (teamGame ? null : <span aria-label="Pending">—</span>)}</span>}</td>;
              })}
              <td>{(player.strokeGame ? player.strokeGame.frontTotal : player.frontPoints) ?? '—'}</td><td>{(player.strokeGame ? player.strokeGame.backTotal : player.backPoints) ?? '—'}</td>
              <td>{gameResultTotal(player) ?? '—'}{player.status === 'in-progress' && gameResultTotal(player) !== null && ' (partial)'}
                {game.kind === 'stroke-play' && player.status === 'unavailable' && gameResultTotal(player) !== null && ' (numeric subtotal)'}</td>
              {game.kind === 'stroke-play' && <td>{player.strokeGame?.relativeToPar ?? '—'}</td>}
            </tr>)}</tbody>
          </table>
        </div>
        {[...unavailable].map(([reason, names]) => <p className="game-hint" key={reason}>{names.join(', ')}: {reason}</p>)}
      </>}
    </section>
  );
}

/** Explains Nines scoring, or why it cannot score while the saved group no longer matches. */
function sixesResultHint(rotationHoles: 3 | 6, result: RoundGameResult | undefined): string {
  const sixes = result?.sixes;
  if (sixes?.status === 'stale-group') {
    return 'This saved group no longer holds the same four golfers. Edit this game to choose the group again.';
  }
  if (sixes && !sixes.order) {
    const where = sixes.firstHole === null ? 'the first played hole' : `hole ${String(sixes.firstHole)}`;
    return `Results are pending until the P1–P4 order is saved in score entry on ${where}. No partners are inferred.`;
  }
  const late = sixes?.order?.recordedLate ? ' Order recovered late, marked by the server.' : '';
  return `High and Low: 1 point per winning teammate; ties push, no carry. Partners change every ${String(rotationHoles)}`
    + ` played holes.${late}`;
}

function ninesResultHint(result: RoundGameResult | undefined): string {
  if (result?.nines?.status === 'stale-group') {
    return 'This saved group no longer holds the same three golfers. Edit this game to choose the group again.';
  }
  return '5 / 3 / 1 points per hole; ties share their places. Pickup, X7 and DNF rank worst. '
    + 'A hole scores once all three golfers have saved a score.';
}
