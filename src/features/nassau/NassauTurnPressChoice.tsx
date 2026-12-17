import type {
  NassauGameDefinition, NassauHoleRecord, NassauResults, NassauTurnPress, NassauTurnPressOption,
} from '../../domain/nassau';
import { sameNassauProof } from '../../domain/nassau';
import type { Scorecard } from '../../domain/scoring';
import { formatMoney } from '../../domain/money';
import { matchSideName } from './match-side-name';
import { namesPlayedNines, secondNineWords } from './nassau-board';
import './nassau.css';

type Players = readonly Pick<Scorecard, 'playerId' | 'displayName'>[];

/**
 * "Press the back: $5 → $10": the second-nine stake before and after the turn press doubles it. A group that does not
 * start on hole 1 reads "Press the second nine".
 */
function turnPressChipText(game: Pick<NassauGameDefinition, 'stakes'>, playedNines: boolean): string {
  const back = game.stakes.backMinor;
  return `Press ${secondNineWords(playedNines)}: ${formatMoney(back, 'USD')} → ${formatMoney(back * 2, 'USD')}`;
}

/** True when any of the game's matches names its nines First and Second (a turn-press start off hole 1). */
function playsNamedNines(result: NassauResults | undefined): boolean {
  return result?.matches.some(namesPlayedNines) === true;
}

/** The same turn press as the server judges it: a stake edit after staging leaves the receipt valid. */
function sameOption(press: NassauTurnPress, option: NassauTurnPressOption): boolean {
  return press.matchId === option.matchId && press.betId === option.betId && press.startHole === option.startHole
    && press.declaredAfterHole === option.declaredAfterHole && press.pressingSide === option.pressingSide
    && sameNassauProof(press.proof, option.proof);
}

/** The record with its turn presses replaced; an empty list is left off, as on records saved without any. */
function withTurnPresses(record: NassauHoleRecord, presses: readonly NassauTurnPress[]): NassauHoleRecord {
  const { turnPresses, ...rest } = record;
  void turnPresses;
  if (presses.length === 0) return rest;
  return { ...rest, turnPresses: presses };
}

/** Who is 1 down, and against whom when the game has more than one match. */
function trailingText(result: NassauResults, option: NassauTurnPressOption, players: Players): string {
  const match = result.matches.find((entry) => entry.id === option.matchId);
  if (!match) return 'A match is 1 down at the turn.';
  const a = matchSideName(match.sideA, players);
  const b = matchSideName(match.sideB, players);
  const trailing = option.pressingSide === 'a' ? a : b;
  const leading = option.pressingSide === 'a' ? b : a;
  if (result.matches.length === 1) return `${trailing} is 1 down at the turn.`;
  return `${trailing} is 1 down to ${leading} at the turn.`;
}

function savedText(result: NassauResults, press: NassauTurnPress, players: Players): string {
  const nine = secondNineWords(playsNamedNines(result));
  const match = result.matches.find((entry) => entry.id === press.matchId);
  if (!match) return `Pressed ${nine} at the turn · Saved`;
  const side = press.pressingSide === 'a' ? match.sideA : match.sideB;
  return `${matchSideName(side, players)} pressed ${nine} at the turn · Saved`;
}

/**
 * Score entry's turn-press choice on the second nine's first hole: one chip per match whose side is exactly 1 down
 * after the first nine, offered from acknowledged results only. Tapping stages the receipt on the group-first
 * card's Nassau record, so it saves with this hole's scores; nothing claims "Saved" until the save is acknowledged.
 */
export function NassauTurnPressChoice({ game, result, players, holeNumber, record, saved, supported, onChange }: {
  readonly game: NassauGameDefinition;
  readonly result: NassauResults;
  readonly players: Players;
  readonly holeNumber: number;
  /** The hole's staged Nassau record, or an empty one. */
  readonly record: NassauHoleRecord;
  readonly saved: NassauHoleRecord | undefined;
  /** The API advertises the turn press (`nassauTurnPress`). */
  readonly supported: boolean;
  readonly onChange: (record: NassauHoleRecord) => void;
}) {
  const options = result.turnPressOptions?.filter((option) => option.startHole === holeNumber) ?? [];
  const savedPresses = saved?.turnPresses ?? [];
  const staged = record.turnPresses ?? [];
  const open = options.filter((option) => !savedPresses.some((press) => press.matchId === option.matchId));
  // A staged receipt the server already holds (a save whose answer was lost) is saved, not stale; it is immutable.
  const unsaved = staged.filter((press) => !savedPresses.some((saved) => saved.id === press.id));
  const noLongerFits = unsaved.filter((press) => !options.some((option) => sameOption(press, option)));
  if (open.length === 0 && savedPresses.length === 0 && noLongerFits.length === 0) return null;
  if (!supported) {
    if (open.length === 0) return null;
    const nine = secondNineWords(playsNamedNines(result));
    return <p role="status">Pressing {nine} at the turn is temporarily unavailable in this app version.</p>;
  }
  // A match presses at the turn once, so choosing a refreshed option replaces any receipt staged for that match.
  function stage(option: NassauTurnPressOption) {
    const others = staged.filter((press) => press.matchId !== option.matchId);
    onChange(withTurnPresses(record, [...others, { ...option, id: crypto.randomUUID() }]));
  }
  function unstage(matchId: string) {
    onChange(withTurnPresses(record, staged.filter((press) => press.matchId !== matchId)));
  }
  return <div className="nassau-turn-press">
    {savedPresses.map((press) => <p key={press.id} className="nassau-turn-saved">{savedText(result, press, players)}</p>)}
    {open.map((option) => {
      const chosen = staged.some((press) => sameOption(press, option));
      return <div key={option.matchId} className="nassau-turn-choice">
        <p>{trailingText(result, option, players)}</p>
        <button type="button" className="nassau-turn-chip" aria-pressed={chosen}
          onClick={() => { if (chosen) unstage(option.matchId); else stage(option); }}>
          {turnPressChipText(game, playsNamedNines(result))}
        </button>
        {chosen && <small>Not saved yet · saves with this hole. Tap again to undo.</small>}
      </div>;
    })}
    {noLongerFits.map((press) => <div key={press.id} role="status" className="nassau-turn-choice">
      <p>This turn press no longer fits the saved first nine. Remove it, then save the hole.</p>
      <button type="button" onClick={() => { unstage(press.matchId); }}>Remove turn press</button>
    </div>)}
  </div>;
}
