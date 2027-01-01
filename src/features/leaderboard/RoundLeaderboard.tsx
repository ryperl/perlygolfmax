import { useState } from 'react';
import type { GamePlayerResult, GameTeamResult, RoundGameDefinition } from '../../domain/games';
import type { InternalGameSettlement } from '../../domain/dot-settlement';
import type { RoundGroup } from '../../domain/setup';
import { linkedNinesGame, linkedSixesGame } from '../../domain/linked-dots';
import { sixesGameName } from '../../domain/sixes';
import { gameResultDirection, gameResultTotal, gameResultUnit, isTeamGameDefinition, visibleGames } from '../../domain/games';
import { ChurchieResults } from '../churchie';
import { NassauStandings } from '../nassau';
import type { RoundScores } from '../../domain/scoring';
import { scorePermissions } from '../../domain/scoring';
import { scorecardTee } from '../../domain/tees';
import { canManageRoundGames, gameDisplayName, gameScoringLabel, gameUnavailableMessage } from '../games';
import { InternalSettlement } from '../dots';
import { gameStandings } from './standings';
import './leaderboard.css';
import { dotsPendingNotes, dotsPlayedHoles } from '../dots/dots-pending-notes';

function standingId(player: GamePlayerResult | GameTeamResult): string {
  return 'teamId' in player ? player.teamId : player.playerId;
}

function PlayerStanding({ player, position, tied = false, members, unit }: {
  readonly player: GamePlayerResult | GameTeamResult;
  readonly position?: number;
  readonly tied?: boolean;
  readonly members?: string | undefined;
  readonly unit: string;
}) {
  const points = position === undefined ? null : gameResultTotal(player);
  const detail = player.status === 'unavailable' ? gameUnavailableMessage(player.strokeGame?.unavailableReason ?? player.unavailableReason)
    : `${String(player.holesScored)}/${String(player.totalHoles)} holes · ${position === undefined ? 'Awaiting scores' : player.status === 'complete' ? 'Complete' : 'In progress'}`;
  return <li className="leaderboard-row">
    <span className="leaderboard-position" aria-label={position === undefined ? 'Unranked' : `${tied ? 'Tied position' : 'Position'} ${String(position)}`}>
      {position === undefined ? '—' : `${tied ? 'T' : ''}${String(position)}`}
    </span>
    <div className="leaderboard-player"><h4>{player.displayName}</h4>{members && <p>{members}</p>}<p>{detail}</p></div>
    <div className="leaderboard-points" aria-label={points === null ? `No ranked ${unit}` : `${String(points)} ${unit}`}>
      <strong>{points ?? '—'}</strong><small>{unit}</small>
      {player.strokeGame?.kind === 'stroke-play' && <small>{position === undefined ? '—' : player.strokeGame.relativeToPar} to par</small>}
    </div>
  </li>;
}

interface CombinedStanding {
  readonly id: string;
  readonly settlement: InternalGameSettlement;
  readonly names: readonly string[];
  readonly label: string;
  /** What the base game is called in source and progress labels. */
  readonly baseLabel: 'Wolf' | 'Nines' | 'Sixes' | '3s';
  readonly unit: 'dots' | 'points';
}

/** True when this settlement is an earned Wolf game plus the one Dots game linked to it. */
function isWolfDotsSettlement(settlement: InternalGameSettlement, base: RoundGameDefinition | undefined,
  dots: RoundGameDefinition | undefined): boolean {
  if (base?.kind !== 'wolf' || base.version !== 2 || dots?.kind !== 'dots' || dots.mode !== 'linked') return false;
  return dots.linkedGameId === base.id && dots.groupNumber === base.groupNumber
    && settlement.groupNumber === base.groupNumber && settlement.players.length === base.playerIds.length
    && settlement.players.every((player) => base.playerIds.includes(player.playerId));
}

/** True when this settlement is a Nines game plus the valid Dots game linked to it. */
function isNinesDotsSettlement(settlement: InternalGameSettlement, base: RoundGameDefinition | undefined,
  dots: RoundGameDefinition | undefined, allGames: readonly RoundGameDefinition[],
  groups: readonly RoundGroup[]): boolean {
  if (base?.kind !== 'nines' || dots?.kind !== 'dots') return false;
  return linkedNinesGame(dots, allGames, groups)?.id === base.id && settlement.groupNumber === base.groupNumber
    && settlement.players.length === base.playerIds.length
    && settlement.players.every((player) => base.playerIds.includes(player.playerId));
}

/** True when this settlement is a Sixes game (Sixes or 3s) plus the valid Dots game linked to it. */
function isSixesDotsSettlement(settlement: InternalGameSettlement, base: RoundGameDefinition | undefined,
  dots: RoundGameDefinition | undefined, allGames: readonly RoundGameDefinition[],
  groups: readonly RoundGroup[]): boolean {
  if (base?.kind !== 'sixes' || dots?.kind !== 'dots') return false;
  return linkedSixesGame(dots, allGames, groups)?.id === base.id && settlement.groupNumber === base.groupNumber
    && settlement.players.length === base.playerIds.length
    && settlement.players.every((player) => base.playerIds.includes(player.playerId));
}

/** Base game + linked Dots settlements, offered as their own combined leaderboard choice. */
function combinedStandings(round: RoundScores, games: readonly RoundGameDefinition[]): readonly CombinedStanding[] {
  const allGames = round.games?.configuration.games ?? [];
  return (round.internalSettlements ?? []).flatMap((settlement) => {
    if (settlement.gameIds.length !== 2) return [];
    const base = games.find((entry) => entry.id === settlement.gameIds[0]);
    const dots = games.find((entry) => entry.id === settlement.gameIds[1]);
    if (!base || !dots) return [];
    let baseLabel: CombinedStanding['baseLabel'];
    if (isWolfDotsSettlement(settlement, base, dots)) baseLabel = 'Wolf';
    else if (isNinesDotsSettlement(settlement, base, dots, allGames, round.groups)) baseLabel = 'Nines';
    else if (base.kind === 'sixes' && isSixesDotsSettlement(settlement, base, dots, allGames, round.groups)) {
      baseLabel = sixesGameName(base.rotationHoles);
    } else return [];
    return [{ id: `combined:${base.id}:${dots.id}`, settlement, names: [base.name, dots.name], baseLabel,
      unit: baseLabel === 'Wolf' ? 'dots' : 'points',
      label: `${base.name} + ${dots.name} · Group ${String(settlement.groupNumber)} · Combined` }];
  });
}

/**
 * The standings the Board opens on. One group sees its combined total, whatever game is listed first. With
 * several groups a field-wide game listed first stays first, because one group's total is not everyone's.
 */
function defaultStandingsId(round: RoundScores, games: readonly RoundGameDefinition[],
  combinations: ReturnType<typeof combinedStandings>): string | undefined {
  const first = games[0];
  if (!first) return undefined;
  const withFirst = combinations.find((entry) => entry.settlement.gameIds.includes(first.id));
  if (withFirst) return withFirst.id;
  const onlyGroup = round.groups.length === 1 ? combinations[0] : undefined;
  return onlyGroup?.id ?? first.id;
}

export function RoundLeaderboard({ round, busy, onManageGames }: {
  readonly round: RoundScores;
  readonly busy: boolean;
  readonly onManageGames: () => void;
}) {
  const [gameId, setGameId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const games = visibleGames(round.games?.configuration.games ?? [], round.churchyEnabled);
  const canManage = round.eventStatus === 'active' && canManageRoundGames(round);
  const combinations = combinedStandings(round, games);
  const fallback = defaultStandingsId(round, games, combinations);
  const selection = gameId !== null && (games.some((entry) => entry.id === gameId) || combinations.some((entry) => entry.id === gameId))
    ? gameId : fallback;
  const combined = combinations.find((entry) => entry.id === selection);
  const game = games.find((entry) => entry.id === selection);
  const result = game && round.games?.results.find((entry) => entry.gameId === game.id);
  const teamGame = game !== undefined && isTeamGameDefinition(game);
  const rows: readonly (GamePlayerResult | GameTeamResult)[] = (teamGame ? result?.teams : result?.players) ?? [];
  const standings = result && !result.teamSetupRequired && gameStandings(rows, gameResultDirection(game));
  const ranked = standings ? standings.ranked.filter((entry) => game.kind !== 'skins' || gameResultTotal(entry.player) !== 0) : [];
  const unit = game?.kind === 'wolf' ? game.version === 2 ? 'earned dots' : 'dot balance'
    : game?.kind === 'dots' ? 'earned dots' : game ? gameResultUnit(game) : 'points';
  function members(player: GamePlayerResult | GameTeamResult): string | undefined {
    function teeLabel(id: string) {
      const tee = scorecardTee(round, id);
      return `${tee?.name ?? round.teeName} / ${tee?.category ?? round.teeCategory}`;
    }
    return 'playerIds' in player ? player.playerIds.map((id) =>
      `${result?.players.find((member) => member.playerId === id)?.displayName ?? 'Golfer unavailable'}${(round.playerTees?.length ?? 0) > 0 ? ` (${teeLabel(id)})` : ''}`).join(' · ')
      : (round.playerTees?.length ?? 0) > 0 ? teeLabel(player.playerId) : undefined;
  }
  const ordered = standings ? [...ranked.map((entry) => entry.player), ...standings.awaiting, ...standings.unavailable] : [];
  const pageSize = 12;
  const matching = ordered.length <= pageSize ? ordered
    : ordered.filter((player) => `${player.displayName} ${members(player) ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  const page = Math.min(pageIndex, Math.max(0, Math.ceil(matching.length / pageSize) - 1));
  const visible = new Set(matching.slice(page * pageSize, (page + 1) * pageSize).map(standingId));
  // A Dots hole held by an undecided KP, Long Drive or Blue Plate looks unscored; say which hole to fix.
  const contestNotes = game?.kind === 'dots' && result?.dots
    ? dotsPendingNotes(result.dots, round.layout, dotsPlayedHoles(round.cards, game.playerIds)).filter((note) => note.contest) : [];
  if (round.eventStatus === 'archived' && scorePermissions(round).role !== 'owner') return <p role="alert">Archived results are available to the event owner only.</p>;
  return <section className="round-leaderboard" aria-label="Round leaderboard">
    <header className="leaderboard-heading">
      <p>{round.eventName}</p><h2>Leaderboard · {round.roundName}</h2>
      <p>{round.courseName} · {(round.playerTees?.length ?? 0) > 0 ? 'Default tee: ' : ''}{round.teeName} / {round.teeCategory}
        {(round.playerTees?.length ?? 0) > 0 && ' · Personal tees assigned'}</p>
    </header>
    {!game && !combined ? <>
      <p>{round.eventStatus === 'archived' ? 'No games configured for this archived round.'
        : canManage ? 'No games configured for this round. Add a Stableford game to see its leaderboard.' : 'No games configured for this round.'}</p>
      {(canManage || round.eventStatus === 'archived' && scorePermissions(round).role === 'owner') && <button type="button" disabled={busy} onClick={onManageGames}>
        {round.eventStatus === 'archived' ? 'View games' : 'Configure a game'}
      </button>}
    </> : <>
      <label className="leaderboard-game">Leaderboard game<select value={selection} disabled={busy} onChange={(event) => {
        setGameId(event.target.value); setPageIndex(0); setQuery('');
      }}>
        {combinations.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        {games.map((entry) => <option key={entry.id} value={entry.id}>{gameDisplayName(entry)}{
          combinations.some((combined) => combined.settlement.gameIds.includes(entry.id)) ? ' only' : ''} · {gameScoringLabel(entry)}</option>)}
      </select></label>
      {combined ? <InternalSettlement settlement={combined.settlement} gameNames={combined.names} ranked
        sourceLabels={[combined.baseLabel, 'Dots']} unit={combined.unit}
        provisional={combined.settlement.gameIds.some((id) => !round.games?.results.find((entry) => entry.gameId === id)
          ?.players.every((player) => player.status === 'complete'))}
        progress={combined.settlement.players.map((player) => ({ playerId: player.playerId,
          label: combined.settlement.gameIds.map((id, index) => {
            const result = round.games?.results.find((entry) => entry.gameId === id)?.players.find((entry) => entry.playerId === player.playerId);
            return `${index === 0 ? combined.baseLabel : 'Dots'} ${String(result?.holesScored ?? '—')}/${String(result?.totalHoles ?? '—')}`;
          }).join(' · '),
        }))} />
        : game && <>
      <p className="leaderboard-format">{gameScoringLabel(game)}</p>
      {game.kind === 'nassau' || game.kind === 'match-play' ? <NassauStandings game={game} result={result?.nassau} players={round.cards}
        onOpenGames={onManageGames} />
        : game.kind === 'churchy' ? <ChurchieResults game={game} result={result} /> : teamGame && result?.teamSetupRequired ? <>
        <p>Update team assignments. Team standings are unavailable until the teams match this round&apos;s golfers.</p>
        {canManage && <button type="button" disabled={busy} onClick={onManageGames}>Update team assignments</button>}
      </> : !result || !standings || rows.length === 0 ? <p>Leaderboard results are unavailable. Refresh the saved round to retry.</p> : <>
        <p className="leaderboard-qualifier">{standings.provisional
          ? `Provisional standings · ${unit === 'points' ? 'Points earned so far.' : 'Saved results so far; no winner declared.'} ${teamGame ? 'Teams' : 'Golfers'} may have played different numbers of holes.`
          : `Saved ${unit} · All game cards complete.`}</p>
        {contestNotes.length > 0 && <section className="leaderboard-waiting" aria-label="Waiting on contests">
          <h3>Waiting on</h3>{contestNotes.map((note) => <p key={note.number}>{note.text}</p>)}
        </section>}
        {ordered.length > pageSize && <div className="leaderboard-controls">
          <label>Find leaderboard golfers or teams<input type="search" value={query} onChange={(event) => {
            setQuery(event.target.value); setPageIndex(0);
          }} /></label>
          <p>{matching.length} of {ordered.length} entries · Positions reflect all saved results.</p>
          <nav aria-label="Leaderboard pages">
            <button type="button" disabled={page === 0} onClick={() => { setPageIndex(page - 1); }}>Previous standings</button>
            <span>Page {page + 1} of {Math.max(1, Math.ceil(matching.length / pageSize))}</span>
            <button type="button" disabled={(page + 1) * pageSize >= matching.length} onClick={() => { setPageIndex(page + 1); }}>Next standings</button>
          </nav>
          {matching.length === 0 && <p>No leaderboard entries match your search.</p>}
        </div>}
        {ranked.length === 0 ? <p>{game.kind === 'skins' && standings.ranked.length > 0 ? 'No skins awarded yet.' : 'No ranked scores yet.'}</p> :
          <section><h3>{teamGame ? 'Team standings' : 'Standings'}</h3><ol className="leaderboard-list" role="list" aria-label="Standings">
            {ranked.filter((entry) => visible.has(standingId(entry.player))).map((entry) => <PlayerStanding key={standingId(entry.player)} player={entry.player} unit={unit} members={members(entry.player)} position={entry.position} tied={entry.tied} />)}
          </ol></section>}
        {standings.awaiting.length > 0 && <section aria-label="Awaiting scores">
          <h3>Awaiting scores</h3><ul className="leaderboard-list" role="list">
            {standings.awaiting.filter((player) => visible.has(standingId(player))).map((player) => <PlayerStanding key={standingId(player)} player={player} unit={unit} members={members(player)} />)}
          </ul>
        </section>}
        {standings.unavailable.length > 0 && <section aria-label="Unavailable results">
          <h3>Unavailable results</h3><ul className="leaderboard-list" role="list">
            {standings.unavailable.filter((player) => visible.has(standingId(player))).map((player) => <PlayerStanding key={standingId(player)} player={player} unit={unit} members={members(player)} />)}
          </ul>
        </section>}
        <p className="leaderboard-hint">{game.kind === 'skins' ? 'Golfers with awarded skins. Pending or unavailable results shown separately.'
          : `All ${teamGame ? 'teams' : 'golfers'} in this round.`} Ties share a position; no tie-break is applied. Saved scores only.</p>
      </>}
      </>}
    </>}
  </section>;
}
