import { assassinLabelForContest, dotsSpecialLabel } from '../../domain/dot-award-labels';
import type { DotsContest, DotsDeclarationIssue } from '../../domain/dots';

export type ContestKind = DotsContest['kind'];

/** The words a category contest uses on the entry screen. */
export interface ContestWords {
  /** KP, Long Drive or Blue Plate. */
  readonly label: string;
  /** The qualifier, shown beside the heading: "par 3 · green in regulation". */
  readonly qualifier: string;
  /** Heading over the winner choices: "Closest" or "Longest". */
  readonly first: string;
  /** Heading over the second-place choices, which only decide an Assassin (Big Dick on Long Drive). */
  readonly second: string;
  /** The no-qualifier choice: "No one on the green · KP carries". */
  readonly none: string;
  /** Assassin, or Big Dick for Long Drive. */
  readonly assassin: string;
  /** The par of the holes the contest carries between. */
  readonly par: 3 | 5;
}

/** On-screen words for one category contest. */
export function contestWords(kind: ContestKind): ContestWords {
  const label = dotsSpecialLabel(kind);
  const assassin = assassinLabelForContest(kind);
  if (kind === 'long-drive') {
    return { label, qualifier: 'par 5 · in the fairway', first: 'Longest', second: `2nd longest · only for ${assassin}`,
      none: `No one in the fairway · ${label} carries`, assassin, par: 5 };
  }
  const par = kind === 'kp' ? 3 : 5;
  return { label, qualifier: `par ${String(par)} · green in regulation`, first: 'Closest',
    second: `2nd closest · only for ${assassin}`, none: `No one on the green · ${label} carries`, assassin, par };
}

/**
 * The contest after tapping a golfer in the winner row. Tapping the current winner takes the decision back to
 * pending. A second place stays when it is someone else, since it only decides an Assassin.
 */
export function withWinner(contest: DotsContest | undefined, kind: ContestKind,
  winnerId: string): DotsContest | undefined {
  if (contest?.status === 'awarded' && contest.winnerId === winnerId) return undefined;
  const secondId = contest?.status === 'awarded' ? contest.secondId : undefined;
  if (secondId === undefined || secondId === winnerId) return { kind, status: 'awarded', winnerId };
  return { kind, status: 'awarded', winnerId, secondId };
}

/** The contest after picking a second place, or none for Skip. Only an awarded contest has a second place. */
export function withSecond(contest: DotsContest, secondId: string | undefined): DotsContest {
  const { secondId: previous, ...rest } = contest;
  void previous;
  if (secondId === undefined) return rest;
  return { ...rest, secondId };
}

/** The contest after tapping "No one on the green": tapping it again takes the decision back to pending. */
export function withNoQualifier(contest: DotsContest | undefined, kind: ContestKind): DotsContest | undefined {
  if (contest?.status === 'no-qualifier') return undefined;
  return { kind, status: 'no-qualifier' };
}

/**
 * Why a golfer cannot be picked for this contest, as the short name shown on their chip ("Sandy"), from the
 * coexistence conflicts the pick would create. Undefined when nothing blocks the pick.
 */
export function blockedReason(conflicts: readonly DotsDeclarationIssue[], kind: ContestKind): string | undefined {
  const conflict = conflicts.find((issue) => issue.kinds.includes(kind));
  if (!conflict) return undefined;
  const others = conflict.kinds.filter((entry) => entry !== kind).map(dotsSpecialLabel);
  if (others.length === 0) return 'Unavailable';
  return others.join(' + ');
}

/** The result line under the pickers: a bold title and an optional explanation. */
export interface ContestOutcome {
  readonly title: string;
  readonly detail?: string;
}

/** What the outcome line needs to know about the game and its golfers. */
export interface OutcomeContext {
  readonly name: (playerId: string) => string;
  /** Whether the contest awards its own dots; false when it is played only because Assassin needs it. */
  readonly counted: boolean;
  /** The two partnered sides on this hole when Assassin applies; undefined in individual, solo or pending play. */
  readonly assassinSides: readonly (readonly string[])[] | undefined;
}

function sameSide(sides: readonly (readonly string[])[], first: string, second: string): boolean {
  return sides.some((side) => side.includes(first) && side.includes(second));
}

function pendingOutcome(words: ContestWords): ContestOutcome {
  return { title: `${words.label} · pending`, detail: `Pick the ${words.first.toLowerCase()}, or no one.` };
}

function noQualifierOutcome(words: ContestWords, context: OutcomeContext): ContestOutcome {
  if (!context.counted) return { title: `No ${words.label}`, detail: `No one qualified, so no ${words.assassin}.` };
  return { title: `No ${words.label} · carries`, detail: `It carries to the next par ${String(words.par)}.` };
}

/** A winner's title: the contest and the golfer, or "Closest · Sam" when the contest itself is switched off. */
function winnerTitle(words: ContestWords, context: OutcomeContext, winnerId: string): string {
  const prefix = context.counted ? words.label : words.first;
  return `${prefix} · ${context.name(winnerId)}`;
}

function onlyForAssassin(words: ContestWords): string {
  return `${words.label} is off here; it only decides ${words.assassin}.`;
}

/**
 * The result line for one contest: pending, carried, a winner, or an Assassin (Big Dick on Long Drive) when
 * partners hold first and second. Second place never wins the contest itself.
 */
export function contestOutcome(kind: ContestKind, contest: DotsContest | undefined,
  context: OutcomeContext): ContestOutcome {
  const words = contestWords(kind);
  if (!contest) return pendingOutcome(words);
  if (contest.status === 'no-qualifier') return noQualifierOutcome(words, context);
  const winnerId = contest.winnerId;
  if (winnerId === undefined) return pendingOutcome(words);
  const secondId = context.assassinSides ? contest.secondId : undefined;
  if (secondId === undefined || !context.assassinSides) {
    if (context.counted) return { title: winnerTitle(words, context, winnerId) };
    return { title: winnerTitle(words, context, winnerId), detail: onlyForAssassin(words) };
  }
  const winner = context.name(winnerId);
  const second = context.name(secondId);
  if (sameSide(context.assassinSides, winnerId, secondId)) {
    const alsoTakes = context.counted ? ` ${winner} also takes ${words.label}.` : '';
    return { title: `${words.assassin} · ${winner} + ${second}`, detail: `Partners hold 1st and 2nd.${alsoTakes}` };
  }
  return { title: winnerTitle(words, context, winnerId),
    detail: `No ${words.assassin}: ${second} plays on the other side.` };
}

/**
 * A one-line reminder that the other contests follow the same 1st-and-2nd rule, and that the Long Drive Assassin
 * is called Big Dick. Undefined where it would say nothing new.
 */
export function assassinHint(par: number, longDriveCounted: boolean): string | undefined {
  const bigDick = `On Long Drive, ${assassinLabelForContest('kp')} is called ${assassinLabelForContest('long-drive')}.`;
  if (par === 3 && longDriveCounted) return `Long Drive and Blue Plate on par 5s work the same way. ${bigDick}`;
  if (par === 3) return 'Blue Plate on par 5s works the same way.';
  if (par === 5 && longDriveCounted) return bigDick;
  return undefined;
}
