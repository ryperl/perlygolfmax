import { useId } from 'react';
import type { DotsContest, DotsDeclarationIssue } from '../../domain/dots';
import { blockedReason, contestOutcome, contestWords, withNoQualifier, withSecond, withWinner } from './contest-picker';
import type { ContestKind } from './contest-picker';

export interface ContestPickerProps {
  readonly kind: ContestKind;
  readonly contest: DotsContest | undefined;
  /** The game's golfers, in game order. */
  readonly playerIds: readonly string[];
  readonly name: (playerId: string) => string;
  /** Whether the contest awards its own dots; false when it is played only because Assassin needs it. */
  readonly counted: boolean;
  /**
   * The two partnered sides on this hole when Assassin applies. Undefined hides second place: individual, solo
   * and pending-partner play have no Assassin.
   */
  readonly assassinSides: readonly (readonly string[])[] | undefined;
  /** The coexistence conflicts a candidate contest would give this golfer (Sandy with KP, Seve with Long Drive). */
  readonly conflicts: (playerId: string, candidate: DotsContest) => readonly DotsDeclarationIssue[];
  /** A new decision, or undefined to take the contest back to pending. */
  readonly onChange: (contest: DotsContest | undefined) => void;
}

interface ChoiceProps {
  readonly label: string;
  readonly pressed: boolean;
  /** Why this golfer cannot be picked, shown on the chip; a pressed chip always stays usable to undo it. */
  readonly reason: string | undefined;
  readonly rank: '1st' | '2nd';
  readonly onPick: () => void;
}

/** One golfer chip: a toggle button, disabled with its reason shown when a conflict blocks the pick. */
function GolferChoice({ label, pressed, reason, rank, onPick }: ChoiceProps) {
  const blocked = reason !== undefined && !pressed;
  // The reason is part of the chip's name ("Avery · Sandy"); spelled out so the separator survives name trimming.
  const accessibleName = blocked ? `${label} · ${reason}` : label;
  return <button type="button" className="contest-choice" aria-label={accessibleName} aria-pressed={pressed}
    disabled={blocked} onClick={onPick}>
    <span className="contest-choice-name">{label}</span>
    {blocked && <span className="contest-choice-reason">· {reason}</span>}
    {pressed && <span className="contest-choice-rank" aria-hidden="true">{rank}</span>}
  </button>;
}

/**
 * Picks a category contest's 1st and, where Assassin applies, its 2nd: KP on par 3s, Long Drive and Blue Plate
 * on par 5s. A result line says who wins, whether partners make an Assassin (Big Dick on Long Drive), or that the
 * category carries. Second place never wins the category itself.
 */
export function ContestPicker({ kind, contest, playerIds, name, counted, assassinSides, conflicts, onChange }:
  ContestPickerProps) {
  const id = useId();
  const words = contestWords(kind);
  const winnerId = contest?.status === 'awarded' ? contest.winnerId : undefined;
  const showSecond = assassinSides !== undefined && contest?.status === 'awarded' && winnerId !== undefined;
  const outcome = contestOutcome(kind, contest, { name, counted, assassinSides });
  function winnerReason(playerId: string): string | undefined {
    return blockedReason(conflicts(playerId, { kind, status: 'awarded', winnerId: playerId }), kind);
  }
  function secondReason(awarded: DotsContest, playerId: string): string | undefined {
    return blockedReason(conflicts(playerId, { ...awarded, secondId: playerId }), kind);
  }
  return <section className="contest-picker" aria-labelledby={`${id}-heading`}>
    <header className="contest-picker-header">
      <h4 id={`${id}-heading`}>{words.label}</h4>
      <span>{words.qualifier}</span>
    </header>
    <div role="group" aria-label={`${words.label} · ${words.first}`}>
      <p className="contest-picker-row-heading" aria-hidden="true">{words.first}</p>
      <div className="contest-choices">
        {playerIds.map((playerId) => <GolferChoice key={playerId} label={name(playerId)} rank="1st"
          pressed={winnerId === playerId} reason={winnerReason(playerId)}
          onPick={() => { onChange(withWinner(contest, kind, playerId)); }} />)}
      </div>
    </div>
    {showSecond && <div role="group" aria-label={`${words.label} · ${words.second}`}>
      <p className="contest-picker-row-heading" aria-hidden="true">{words.second}</p>
      <div className="contest-choices">
        {playerIds.filter((playerId) => playerId !== winnerId).map((playerId) => <GolferChoice key={playerId}
          label={name(playerId)} rank="2nd" pressed={contest.secondId === playerId}
          reason={secondReason(contest, playerId)}
          onPick={() => { onChange(withSecond(contest, contest.secondId === playerId ? undefined : playerId)); }} />)}
        <button type="button" className="contest-choice" aria-pressed={contest.secondId === undefined}
          onClick={() => { onChange(withSecond(contest, undefined)); }}>Skip</button>
      </div>
    </div>}
    <div className="contest-outcome" role="status" data-state={contest?.status ?? 'pending'}>
      <strong>{outcome.title}</strong>
      {outcome.detail && <span>{outcome.detail}</span>}
    </div>
    <button type="button" className="contest-none" aria-pressed={contest?.status === 'no-qualifier'}
      onClick={() => { onChange(withNoQualifier(contest, kind)); }}>{words.none}</button>
  </section>;
}
