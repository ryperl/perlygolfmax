import type { PressMatchGameDefinition, NassauResults as Results } from '../../domain/nassau';
import { formatMoney } from '../../domain/money';
import { matchSideName } from './match-side-name';
import {
  blockingStalePressCount, earlierSidesReview, heldTurnPressMatchIds, heldTurnPressReview,
} from './earlier-sides-review';
import { namesPlayedNines, secondNineWords } from './nassau-board';
import { NassauMatchBoard } from './NassauMatchBoard';
import { NassauSettlement } from './NassauSettlement';
import './nassau.css';

type Players = readonly { readonly playerId: string; readonly displayName: string }[];

function handicapText(game: PressMatchGameDefinition): string {
  if (game.basis !== 'net') return 'Gross';
  if (game.handicapRule === 'full-course-v1') return 'Net · Full captured CH';
  if (game.handicapRule === 'group-low-v1') return 'Net · SO off lowest in saved group';
  return 'Net · 100% captured CH off the lowest within each match';
}

function stakesText(game: PressMatchGameDefinition, playedNines: boolean): string {
  const { frontMinor, backMinor, overallMinor } = game.stakes;
  if (game.kind === 'match-play') return `${formatMoney(overallMinor, 'USD')} match`;
  if (frontMinor === backMinor && backMinor === overallMinor) return `${formatMoney(overallMinor, 'USD')} a bet`;
  const front = formatMoney(frontMinor, 'USD');
  const back = formatMoney(backMinor, 'USD');
  const overall = formatMoney(overallMinor, 'USD');
  if (playedNines) return `First nine ${front} · Second nine ${back} · Overall ${overall}`;
  return `Front ${front} · Back ${back} · Overall ${overall}`;
}

/**
 * The game's rules in one line: score basis, stakes per side and presses. `playedNines` names the nines First and
 * Second, for a turn-press group that does not start on hole 1.
 */
function nassauRulesLine(game: PressMatchGameDefinition, playedNines: boolean): string {
  const parts = [handicapText(game), `${stakesText(game, playedNines)} per side`, 'Ties push'];
  if (game.automaticPresses) parts.push('Auto press at 2 down');
  if (game.kind === 'nassau' && game.turnPress !== undefined) {
    parts.push(`1 down at the turn may double ${secondNineWords(playedNines)}`);
  }
  return parts.join(' · ');
}

/** The full Nassau or Match Play matchboard for the Games tab: settlement, then each match's bets and presses. */
export function NassauResults({ game, result, players = [], holePars = [] }: {
  readonly game: PressMatchGameDefinition;
  readonly result: Results | undefined;
  readonly players?: Players;
  /** Hole pars, so the hole-by-hole view and the next-hole line can show them. */
  readonly holePars?: readonly { readonly number: number; readonly par: number }[];
}) {
  const label = game.kind === 'match-play' ? 'Match Play' : 'Nassau';
  function playerName(id: string): string {
    const known = players.find((entry) => entry.playerId === id)?.displayName;
    if (known !== undefined) return known;
    const side = game.sides.find((entry) => entry.playerIds.includes(id));
    if (!side) return 'Golfer unavailable';
    return `${side.name} · golfer ${String(side.playerIds.indexOf(id) + 1)}`;
  }
  const staleCount = result ? blockingStalePressCount(result) : 0;
  const review = result ? earlierSidesReview(result) : null;
  const heldReview = result ? heldTurnPressReview(result) : null;
  const heldMatches = result ? heldTurnPressMatchIds(result) : new Set<string>();
  return <section className="game-results nassau-board" aria-label={`${game.name} matchboard`}>
    <h3>{game.name}</h3>
    <p className="nassau-rules">{nassauRulesLine(game, result?.matches.some(namesPlayedNines) === true)}</p>
    {!result ? <p>Saved match results unavailable. Refresh to retry.</p> : <>
      {result.status === 'unavailable' && <p role="status">Match results are unavailable. Review the match setup.</p>}
      <NassauSettlement result={result} label={label} playerName={playerName} />
      {result.matches.map((match) => <NassauMatchBoard key={match.id} match={match}
        names={{ a: matchSideName(match.sideA, players), b: matchSideName(match.sideB, players) }}
        singleMatch={game.kind === 'match-play'} holePars={holePars} basis={game.basis}
        turnPressHeld={heldMatches.has(match.id)} moneyHeld={result.settlement.status === 'unavailable'} />)}
      {staleCount > 0 && <p role="status">
        {staleCount} stale press declaration(s). Saved declarations remain read-only; refresh and review match inputs.
      </p>}
      {heldReview !== null && <p role="status">{heldReview}</p>}
      {review !== null && <p role="status">{review}</p>}
    </>}
  </section>;
}
