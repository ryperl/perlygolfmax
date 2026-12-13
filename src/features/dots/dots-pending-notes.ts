import type { DotsResults } from '../../domain/dots';

/** One pending hole and, in plain words, what it is waiting on. */
export interface DotsPendingNote {
  readonly number: number;
  readonly text: string;
  /** True when the hole waits on a KP, Long Drive or Blue Plate decision rather than on scores. */
  readonly contest: boolean;
}

interface HolePar {
  readonly number: number;
  readonly par: number;
}

/** The contest a hole of this par decides: KP on par 3s, Long Drive and Blue Plate on par 5s. */
function contestName(par: number | undefined): string {
  return par === 3 ? 'KP' : par === 5 ? 'Long Drive or Blue Plate' : 'contest';
}

function missingDecisionText(par: number | undefined): string {
  return par === 3 ? 'pick the KP winner, or "No one on the green"'
    : par === 5 ? 'pick the Long Drive and Blue Plate winners, or record that no one qualified'
      : 'record the contest result';
}

/**
 * Explains each pending Dots hole from the saved results already loaded, in play order.
 * A contest carries, so a hole whose own contest is saved still waits when an earlier hole of the same par
 * never recorded one; that hole is named so the group knows where to go.
 */
export function dotsPendingNotes(result: DotsResults, layout: readonly HolePar[]): readonly DotsPendingNote[] {
  const parOf = (number: number) => layout.find((hole) => hole.number === number)?.par;
  return result.holes.flatMap((hole, index): DotsPendingNote[] => {
    if (hole.status !== 'pending') return [];
    const label = `Hole ${String(hole.number)}`;
    const par = parOf(hole.number);
    if (hole.reason === 'missing-contest-decision') {
      return [{ number: hole.number, text: `${label}: ${missingDecisionText(par)}.`, contest: true }];
    }
    if (hole.reason === 'earlier-contest-unresolved') {
      const blocking = result.holes.slice(0, index).find((earlier) =>
        earlier.reason === 'missing-contest-decision' && parOf(earlier.number) === par);
      const waitingOn = blocking ? `hole ${String(blocking.number)}'s ${contestName(par)}` : `an earlier ${contestName(par)}`;
      return [{ number: hole.number, text: `${label}: waiting on ${waitingOn}, which carries to this hole.`, contest: true }];
    }
    return [{ number: hole.number, text: `${label}: saved scores or declarations pending.`, contest: false }];
  });
}
