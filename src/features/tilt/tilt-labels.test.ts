import { describe, expect, it } from 'vitest';
import type { TiltPlayerRound } from '../../domain/tilt';
import type { TiltStanding } from '../../domain/tilt-standings';
import { holeDescription, multiplierBadge, ordinal, placeLabel, pointsText, standingTotalText } from './tilt-labels';

/** A provisional standing whose only round has the given points (`null` when nothing is counted yet). */
function standingWithRoundPoints(points: number | null): TiltStanding {
  const round: TiltPlayerRound = { roundId: 'r1', playerId: 'p', status: 'in-progress', startingMultiplier: 1,
    currentMultiplier: null, points, holesCounted: 0, totalHoles: 18, birdiesOrBetter: 0, backNinePoints: 0,
    holes: [] };
  return { playerId: 'p', displayName: 'P', status: 'provisional', rounds: [round], total: 0, countedRoundIds: [],
    roundsPlayed: 1, birdiesOrBetter: 0, finalRoundPoints: points, finalRoundBackNinePoints: 0, place: null,
    tied: false };
}

describe('Tilt labels', () => {
  it('shows a TILT badge only above 1x and says when the multiplier is unknown', () => {
    expect(multiplierBadge(1)).toBe('1x');
    expect(multiplierBadge(3)).toBe('3x TILT');
    expect(multiplierBadge(null)).toBe('Waiting');
  });

  it('signs points and marks tied places', () => {
    expect([pointsText(8), pointsText(0), pointsText(-12)]).toEqual(['+8', '0', '-12']);
    expect(placeLabel({ place: 2, tied: true })).toBe('T2');
    expect(placeLabel({ place: null })).toBe('–');
    expect([1, 2, 3, 4, 10].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '10th']);
  });

  it('describes a pickup and a waiting hole for screen readers', () => {
    expect(holeDescription({ status: 'scored', number: 5, result: 'double', unfinished: true, multiplier: 2,
      basePoints: -4, points: -8, nextMultiplier: 1 })).toBe('Hole 5: double bogey or worse (pickup) at 2x, -8 points');
    expect(holeDescription({ status: 'waiting', number: 6, result: 'birdie' }))
      .toBe('Hole 6: birdie, waiting for an earlier hole');
    expect(holeDescription({ status: 'unavailable', number: 7 })).toBe('Hole 7: saved, points unavailable');
  });

  it('shows Waiting, not 0, when saved holes have no counted points yet', () => {
    expect(standingTotalText(standingWithRoundPoints(null))).toBe('Waiting');
    expect(standingTotalText(standingWithRoundPoints(0))).toBe('0');
  });
});
