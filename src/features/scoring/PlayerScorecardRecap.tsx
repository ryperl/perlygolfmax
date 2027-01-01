import type { RoundScores, Scorecard } from '../../domain/scoring';
import { scorecardHoles, scorecardTee } from '../../domain/tees';
import { ScorecardNine } from './ScorecardNine';
import { scorecardGame, scorecardGameWarnings, scorecardUsesStrokesOff, summarizeCard } from './scorecard-presentation';
import type { ScorecardGame } from './scorecard-presentation';
import './scorecard-recap.css';
import { gameDisplayName, gameScoringLabel } from '../games';
import { PlayerDifferential } from '../differentials';
import { MatchPlaySummary } from './MatchPlayScorecard';

/** The shown game and how it scores. A combined choice only names its games: each has its own rules. */
function gameContext(game: ScorecardGame): string {
  if (game.combined) return `${game.combined.label} · Combined`;
  const definition = game.definition;
  const stableford = definition.kind === undefined || definition.kind === 'stableford';
  const scoring = stableford ? `${definition.basis === 'net' ? 'Net' : 'Gross'} points` : gameScoringLabel(definition);
  return `${gameDisplayName(definition)} · ${scoring}`;
}

export function PlayerScorecardRecap({ round, card, gameId }: {
  readonly round: RoundScores;
  readonly card: Scorecard;
  readonly gameId?: string | null | undefined;
}) {
  const tee = scorecardTee(round, card.playerId);
  const layout = [...scorecardHoles(round, card.playerId)].sort((left, right) => left.number - right.number);
  const front = layout.filter((hole) => hole.number <= 9);
  const back = layout.filter((hole) => hole.number > 9);
  const summary = summarizeCard(card, layout);
  const game = scorecardGame(round, gameId, [card.playerId]);
  const totalRating = (tee?.ratings ?? round.teeRatings)?.find((rating) => rating.type === 'Total');
  const differential = round.roundDifferentials?.find((value) => value.playerId === card.playerId);
  return <section className="player-scorecard-recap" aria-label={`${card.displayName} full scorecard`}>
    <header className="recap-heading">
      <div><h3>{card.displayName}</h3><p>{round.roundName} — {round.courseName}</p>
        <p>{tee?.name ?? round.teeName} / {tee?.category ?? round.teeCategory}{totalRating ? ` · Course rating ${String(totalRating.course)} · Slope ${String(totalRating.slope)}` : ''}
          {(round.playerTees?.length ?? 0) > 0 ? tee ? ' · personal tee' : ' · default tee' : ''}</p>
        {game && <p className="scorecard-game-context">{gameContext(game)}</p>}
      </div>
      <p className="recap-total">{summary.complete ? 'Gross total' : 'Recorded total'}:
        <strong>{summary.total ?? '—'}</strong>
        {!summary.complete && <span>Incomplete</span>}
      </p>
    </header>
    {differential && <details className="scorecard-differential-disclosure">
      <summary>Estimated differential</summary>
      <PlayerDifferential value={differential} />
    </details>}
    {round.games?.configuration.games.some((entry) => entry.kind === 'nassau' && entry.sides.some((side) => side.playerIds.includes(card.playerId)))
      && <p>Nassau match bets and presses are in Games and Leaderboard.</p>}
    <MatchPlaySummary game={game} players={round.cards} playerId={card.playerId} />
    {scorecardGameWarnings(game, [card]).map((warning) => <p className="scorecard-game-unavailable" key={warning}>{warning}</p>)}
    {(scorecardUsesStrokesOff(game) || (round.courseHandicaps?.find((entry) => entry.playerId === card.playerId)?.courseHandicap ?? 0) > 0)
      && <p className="scorecard-stroke-key">Stroke dots: {scorecardUsesStrokesOff(game) ? 'SO' : 'tee Course Handicap'}.</p>}
    <div className="recap-sections">
      {front.length > 0 && <ScorecardNine label="Front nine" subtotal="Out" layout={front} fullLayout={layout} cards={[card]} game={game}
        matchPlayers={round.cards}
        groups={round.groups}
        courseHandicaps={round.courseHandicaps ?? []} teeStrokeAllocation={tee?.strokeAllocation ?? round.teeStrokeAllocation} />}
      {back.length > 0 && <ScorecardNine label="Back nine" subtotal="In" layout={back} fullLayout={layout} cards={[card]} game={game}
        matchPlayers={round.cards}
        groups={round.groups}
        courseHandicaps={round.courseHandicaps ?? []} teeStrokeAllocation={tee?.strokeAllocation ?? round.teeStrokeAllocation} />}
    </div>
    {game?.definition.kind === 'match-play' && <p className="scorecard-match-key">UP / DN: running match position · AS: all square · —: pending or unavailable. Main match only; presses are in Games.</p>}
    {(!summary.complete || game?.result?.players.some((player) => player.playerId === card.playerId && player.status === 'in-progress' && player.totalPoints !== null)) &&
      <p className="scorecard-incomplete">{game ? '* Incomplete total.' : '* Incomplete recorded total.'}</p>}
    {summary.missing && <p role="alert">Some saved hole data is unavailable. Refresh before relying on this scorecard.</p>}
  </section>;
}
