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

/** Neutral on par 5s: either contest may be off, and one may already be saved. */
function missingDecisionText(par: number | undefined): string {
  return par === 3 ? 'pick the KP winner, or "No one on the green"'
    : par === 5 ? 'record the remaining Long Drive or Blue Plate result, a winner or no one qualified'
      : 'record the contest result';
}

/**
 * Explains each pending Dots hole from the saved results already loaded, in play order.
 * A contest carries, so a hole whose own contest is saved still waits when an earlier hole of the same par
 * never recorded one; that hole is named so the group knows where to go.
 *
 * Given `played` (holes with any saved score), holes not yet reached are left out, except an earlier hole
 * that a played hole is waiting on.
 */
export function dotsPendingNotes(
  result: DotsResults, layout: readonly HolePar[], played?: ReadonlySet<number>,
): readonly DotsPendingNote[] {
  const parOf = (number: number) => layout.find((hole) => hole.number === number)?.par;
  const blockerOf = (index: number) => {
    const par = parOf(result.holes[index]?.number ?? 0);
    return result.holes.slice(0, index).find((earlier) =>
      earlier.reason === 'missing-contest-decision' && parOf(earlier.number) === par);
  };
  const reached = (number: number) => played === undefined || played.has(number);
  const neededBlockers = new Set(result.holes.flatMap((hole, index) => {
    if (hole.reason !== 'earlier-contest-unresolved' || !reached(hole.number)) return [];
    const blocker = blockerOf(index);
    return blocker ? [blocker.number] : [];
  }));
  return result.holes.flatMap((hole, index): DotsPendingNote[] => {
    if (hole.status !== 'pending') return [];
    if (!reached(hole.number) && !neededBlockers.has(hole.number)) return [];
    const label = `Hole ${String(hole.number)}`;
    const par = parOf(hole.number);
    if (hole.reason === 'missing-contest-decision') {
      return [{ number: hole.number, text: `${label}: ${missingDecisionText(par)}.`, contest: true }];
    }
    if (hole.reason === 'earlier-contest-unresolved') {
      // A missing partner order also blocks the carry; only name a hole when one is missing its decision.
      const blocker = blockerOf(index);
      if (blocker) {
        return [{ number: hole.number, contest: true,
          text: `${label}: waiting on hole ${String(blocker.number)}'s ${contestName(par)}, which carries to this hole.` }];
      }
    }
    return [{ number: hole.number, text: `${label}: saved scores or declarations pending.`, contest: false }];
  });
}

interface CardHoles {
  readonly playerId: string;
  readonly holes: readonly { readonly number: number; readonly score: { readonly kind: string; readonly dots?: readonly unknown[] } }[];
}

/** Holes where any of these golfers has a saved score or saved Dots entry, so unplayed holes stay out of the notes. */
export function dotsPlayedHoles(cards: readonly CardHoles[], playerIds: readonly string[]): ReadonlySet<number> {
  return new Set(cards.filter((card) => playerIds.includes(card.playerId)).flatMap((card) => card.holes
    .filter((hole) => hole.score.kind !== 'unplayed' || (hole.score.dots?.length ?? 0) > 0)
    .map((hole) => hole.number)));
}
