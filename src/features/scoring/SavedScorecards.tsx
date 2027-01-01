import { useState } from 'react';
import type { RoundScores } from '../../domain/scoring';
import { writablePlayerIds } from './score-access';
import { visibleGames } from '../../domain/games';
import { ChurchieResults } from '../churchie';
import { DotsResults } from '../dots';
import { RoundDifferentials } from '../differentials';
import { gameDisplayName, gameScoringLabel } from '../games';
import { PlayerScorecardRecap } from './PlayerScorecardRecap';
import { ScorecardNine } from './ScorecardNine';
import { cardFor } from './entry-state';
import { ballDropCountingLegend, combinedScorecardGames, playsPartOfGroup, scorecardGame, scorecardGameId, scorecardGameName, scorecardGameWarnings, scorecardUsesStrokesOff, summarizeCard } from './scorecard-presentation';
import { MatchPlaySummary } from './MatchPlayScorecard';
import { dotsPlayedHoles } from '../dots/dots-pending-notes';

export function SavedScorecards({ round, groupNumber, busy, onGroupChange, onEnterScores }: {
  readonly round: RoundScores;
  readonly groupNumber: number;
  readonly busy: boolean;
  readonly onGroupChange: (groupNumber: number) => void;
  readonly onEnterScores: () => void;
}) {
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [nine, setNine] = useState<'front' | 'back' | 'full'>('full');
  const [gameId, setGameId] = useState<string | null | undefined>(undefined);
  const group = round.groups.find((item) => item.number === groupNumber) ?? round.groups[0];
  if (!group) throw new Error('Saved round has no groups.');
  const game = scorecardGame(round, gameId, group.playerIds);
  const games = visibleGames(round.games?.configuration.games ?? [], round.churchyEnabled).filter((game) =>
    (playsPartOfGroup(game) ? 'groupNumber' in game && game.groupNumber === group.number
      : (game.kind !== 'churchy' && game.kind !== 'wolf' && game.kind !== 'dots' && game.kind !== 'nines'
        && game.kind !== 'sixes') || group.playerIds.every((id) => game.playerIds.includes(id))));
  const combinations = combinedScorecardGames(round, group.playerIds);
  const cards = group.playerIds.map((id) => cardFor(round, id));
  const player = cards.find((card) => card.playerId === playerId);
  const layout = [...round.layout].sort((left, right) => left.number - right.number);
  const front = layout.filter((hole) => hole.number <= 9);
  const back = layout.filter((hole) => hole.number > 9);
  const rating = round.teeRatings?.find((item) => item.type === 'Total');
  const mixed = (round.playerTees?.length ?? 0) > 0;
  return <section className="round-scorecards" aria-label="Round scorecards">
    <header className="round-card-heading">
      <div><p className="scorecard-eyebrow">{round.roundName}</p><h2>Round scorecard</h2>
        <p>{round.courseName}</p>
        <p className="scorecard-course">{mixed ? 'Default tee: ' : ''}{round.teeName} / {round.teeCategory}{rating ? ` · Rating ${String(rating.course)} / Slope ${String(rating.slope)}` : ''}
          {mixed && ' · Personal tees shown per golfer'}</p>
      </div>
      {group.playerIds.some((id) => writablePlayerIds(round).includes(id)) &&
        <button type="button" disabled={busy} onClick={onEnterScores}>Enter scores · Group {group.number}</button>}
    </header>
    {round.roundDifferentials && <details className="scorecard-differential-disclosure">
      <summary>Round differentials</summary>
      <RoundDifferentials values={round.roundDifferentials} players={round.cards} />
    </details>}
    {round.games?.configuration.games.some((game) => game.kind === 'nassau' && game.groupNumber === group.number)
      && <p>Nassau match bets and presses are in Games and Leaderboard, not individual scorecard points.</p>}
    {games.length > 0 && <section className="scorecard-game-summary" aria-label="Round games">
      <h3>Round games</h3>
      <ul role="list">{games.map((entry) => <li key={entry.id}>
        {gameDisplayName(entry)} · {gameScoringLabel(entry)}
      </li>)}</ul>
    </section>}
    <div className="scorecard-controls">
      {round.groups.length > 1 && <label>Group<select value={group.number} disabled={busy} onChange={(event) => {
        onGroupChange(Number(event.target.value)); setPlayerId(null);
      }}>{round.groups.map((item) => <option value={item.number} key={item.number}>Group {item.number}</option>)}</select></label>}
      <label>Scorecard<select value={player?.playerId ?? ''} onChange={(event) => { setPlayerId(event.target.value || null); }}>
        <option value="">Whole group</option>{cards.map((card) => <option value={card.playerId} key={card.playerId}>{card.displayName}</option>)}
      </select></label>
      {games.length > 0 && <label>Game<select value={game ? scorecardGameId(game) : ''} onChange={(event) => {
        setGameId(event.target.value || null);
      }}>
        <option value="">Strokes only</option>
        {/* "Combined" leads, because a phone cuts the chosen option off after the first game's name. */}
        {combinations.map((entry) => <option value={scorecardGameId(entry)} key={scorecardGameId(entry)}>
          Combined · {scorecardGameName(entry)}</option>)}
        {games.map((entry) => <option value={entry.id} key={entry.id}>{gameDisplayName(entry)} · {gameScoringLabel(entry)}</option>)}
      </select></label>}
    </div>
    {!player && <MatchPlaySummary game={game} players={round.cards} />}
    {game?.definition.kind === 'ball-drop' && <p className="scorecard-game-context">
      Counting balls: {ballDropCountingLegend(game.definition.format)}
    </p>}
    {player ? <>
      <button type="button" className="scorecard-back" onClick={() => { setPlayerId(null); }}>Back to group scorecard</button>
      <PlayerScorecardRecap round={round} card={player} gameId={game ? scorecardGameId(game) : null} />
    </> : <>
      {(scorecardUsesStrokesOff(game) || cards.some((card) => (round.courseHandicaps?.find((entry) => entry.playerId === card.playerId)?.courseHandicap ?? 0) > 0))
        && <p className="scorecard-stroke-key">Stroke dots: {scorecardUsesStrokesOff(game) ? 'SO' : 'tee Course Handicap'}.</p>}
      {scorecardGameWarnings(game, cards).map((warning) => <p className="scorecard-game-unavailable" key={warning}>{warning}</p>)}
      {front.length > 0 && back.length > 0 && <div className="scorecard-nine-picker" role="group" aria-label="Holes to display">
        <button type="button" aria-pressed={nine === 'front'} onClick={() => { setNine('front'); }}>Front 9</button>
        <button type="button" aria-pressed={nine === 'back'} onClick={() => { setNine('back'); }}>Back 9</button>
        <button type="button" aria-pressed={nine === 'full'} onClick={() => { setNine('full'); }}>Full card</button>
      </div>}
      <div className="recap-sections">
        {front.length > 0 && (nine !== 'back' || back.length === 0) && <ScorecardNine label="Front nine" subtotal="Out" layout={front} fullLayout={layout} cards={cards} game={game}
          matchPlayers={round.cards}
          groups={round.groups}
          courseHandicaps={round.courseHandicaps ?? []}
          teeStrokeAllocation={round.teeStrokeAllocation}
          playerTees={round.playerTees} defaultTeeLabel={`${round.teeName} / ${round.teeCategory}`} onPlayerSelect={setPlayerId} />}
        {back.length > 0 && (nine !== 'front' || front.length === 0) && <ScorecardNine label="Back nine" subtotal="In" layout={back} fullLayout={layout} cards={cards} game={game}
          matchPlayers={round.cards}
          groups={round.groups}
          courseHandicaps={round.courseHandicaps ?? []}
          teeStrokeAllocation={round.teeStrokeAllocation}
          playerTees={round.playerTees} defaultTeeLabel={`${round.teeName} / ${round.teeCategory}`} onPlayerSelect={setPlayerId} />}
      </div>
      {game?.definition.kind === 'match-play' && <p className="scorecard-match-key">UP / DN: running match position · AS: all square · —: pending or unavailable. Main match only; presses are in Games.</p>}
      {(cards.some((card) => !summarizeCard(card, layout).complete) ||
        game?.result?.players.some((player) => group.playerIds.includes(player.playerId) && player.status === 'in-progress' && player.totalPoints !== null)) &&
        <p className="scorecard-incomplete">{game ? '* Incomplete total.' : '* Incomplete recorded total.'}</p>}
    </>}
    {game?.definition.kind === 'churchy' && <ChurchieResults game={game.definition} result={game.result} />}
    {game?.definition.kind === 'dots' && <DotsResults game={game.definition} result={game.result?.dots}
      highLow={game.result?.dotsHighLow} players={round.games?.results.find((entry) => entry.gameId === game.definition.id)?.players}
      stringRulesVersion={round.stringRulesVersion} dotsCategorySweepsVersion={round.dotsCategorySweepsVersion}
      layout={round.layout} playedHoles={dotsPlayedHoles(round.cards, game.definition.playerIds)} />}
  </section>;
}
