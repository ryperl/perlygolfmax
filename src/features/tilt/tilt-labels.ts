import type { TiltHole, TiltResult } from '../../domain/tilt';
import type { TiltStanding } from '../../domain/tilt-standings';

const resultLabels: Readonly<Record<TiltResult, string>> = {
  albatross: 'albatross or better',
  eagle: 'eagle',
  birdie: 'birdie',
  par: 'par',
  bogey: 'bogey',
  double: 'double bogey or worse',
};

export function resultLabel(result: TiltResult): string {
  return resultLabels[result];
}

/** Signed points, such as `+8`, `0` or `-12`. */
export function pointsText(points: number): string {
  if (points > 0) return `+${String(points)}`;
  return String(points);
}

/** Badge text for the multiplier on the golfer's next hole. */
export function multiplierBadge(multiplier: number | null): string {
  if (multiplier === null) return 'Waiting';
  if (multiplier === 1) return '1x';
  return `${String(multiplier)}x TILT`;
}

/** Screen-reader description of one scorecard cell. */
export function holeDescription(hole: TiltHole): string {
  const prefix = `Hole ${String(hole.number)}`;
  if (hole.status === 'unplayed') return `${prefix}: not played yet`;
  if (hole.status === 'unavailable') return `${prefix}: saved, points unavailable`;
  if (hole.status === 'waiting') return `${prefix}: ${resultLabel(hole.result)}, waiting for an earlier hole`;
  const pickup = hole.unfinished ? ' (pickup)' : '';
  return `${prefix}: ${resultLabel(hole.result)}${pickup} at ${String(hole.multiplier)}x, `
    + `${pointsText(hole.points)} points`;
}

export function placeLabel(standing: { readonly place: number | null; readonly tied?: boolean }): string {
  if (standing.place === null) return '–';
  if (standing.tied === true) return `T${String(standing.place)}`;
  return String(standing.place);
}

export function standingTotalText(standing: TiltStanding): string {
  if (standing.status === 'unavailable') return 'Unavailable';
  if (standing.status === 'not-started' || standing.total === null) return 'Not started';
  // Saved holes waiting on an earlier one have no counted points yet; that is not a score of 0.
  if (standing.rounds.every((round) => round.points === null)) return 'Waiting';
  return pointsText(standing.total);
}

/** Place names up to 10th (all a payout allows), such as `1st`, `2nd`, `10th`. */
export function ordinal(place: number): string {
  if (place === 1) return '1st';
  if (place === 2) return '2nd';
  if (place === 3) return '3rd';
  return `${String(place)}th`;
}
