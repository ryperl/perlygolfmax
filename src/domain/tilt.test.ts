import { describe, expect, it } from 'vitest';
import type { TiltHole, TiltPlayerRound } from './tilt.js';
import { nextTiltMultiplier, scoreTiltRound, tiltCarryAfter, tiltPlayingHandicap, tiltResult } from './tilt.js';
import {
  albatross, birdie, bogey, double, eagle, grossSettings, holesFromToPar, playerRound,
} from './tilt.test-support.js';
import type { TiltSettings } from './tilt-settings.js';

const par = 0;

function score(results: readonly (number | null | 'pickup')[], settings: TiltSettings = grossSettings(),
  startingMultiplier: number | null = 1): TiltPlayerRound {
  return scoreTiltRound(settings, 'round-1', playerRound('golfer-1', results), startingMultiplier);
}

function counted(round: TiltPlayerRound): readonly Extract<TiltHole, { status: 'scored' }>[] {
  return round.holes.filter((hole) => hole.status === 'scored');
}

describe('Tilt acceptance tests', () => {
  it('test 1: par, birdie, birdie, double, eagle, par totals 16 with negative points on', () => {
    const round = score([par, birdie, birdie, double, eagle, par]);
    const holes = counted(round);
    expect(holes.map((hole) => [hole.multiplier, hole.points, hole.nextMultiplier])).toEqual([
      [1, 2, 1], [1, 4, 2], [2, 8, 3], [3, -12, 1], [1, 8, 3], [3, 6, 1],
    ]);
    expect(round.points).toBe(16);
  });

  it('test 2: the same holes with negative points off score the double as 0 and total 28', () => {
    const round = score([par, birdie, birdie, double, eagle, par], grossSettings({ negativePoints: false }));
    expect(counted(round)[3]).toMatchObject({ multiplier: 3, basePoints: 0, points: 0, nextMultiplier: 1 });
    expect(round.points).toBe(28);
  });

  it('test 3: birdie, eagle, bogey totals 20', () => {
    const round = score([birdie, eagle, bogey]);
    expect(counted(round).map((hole) => [hole.multiplier, hole.points, hole.nextMultiplier])).toEqual([
      [1, 4, 2], [2, 16, 4], [4, 0, 1],
    ]);
    expect(round.points).toBe(20);
  });
});

describe('Tilt hole rules', () => {
  it('classifies results relative to par, with anything past bogey as a double', () => {
    expect([-5, -3, -2, -1, 0, 1, 2, 6].map(tiltResult))
      .toEqual(['albatross', 'albatross', 'eagle', 'birdie', 'par', 'bogey', 'double', 'double']);
  });

  it('raises the multiplier by 1, 2 or 3 and resets on par or worse', () => {
    expect(nextTiltMultiplier(2, 'birdie', null)).toBe(3);
    expect(nextTiltMultiplier(2, 'eagle', null)).toBe(4);
    expect(nextTiltMultiplier(1, 'albatross', null)).toBe(4);
    expect(nextTiltMultiplier(5, 'par', null)).toBe(1);
    expect(nextTiltMultiplier(5, 'bogey', null)).toBe(1);
    expect(nextTiltMultiplier(5, 'double', null)).toBe(1);
  });

  it('never raises the multiplier above the cap', () => {
    const round = score([birdie, birdie, birdie, birdie, albatross], grossSettings({ multiplierCap: 3 }));
    expect(counted(round).map((hole) => hole.multiplier)).toEqual([1, 2, 3, 3, 3]);
    expect(round.currentMultiplier).toBe(3);
  });

  it('scores an albatross 16 points at the current multiplier', () => {
    const round = score([birdie, albatross]);
    expect(counted(round)[1]).toMatchObject({ multiplier: 2, points: 32, nextMultiplier: 5 });
  });

  it('scores a pickup as a double bogey: -4 times the multiplier, then back to 1x', () => {
    const round = score([birdie, 'pickup', birdie]);
    expect(counted(round)[1]).toMatchObject({ result: 'double', unfinished: true, multiplier: 2, points: -8,
      nextMultiplier: 1 });
    expect(round.points).toBe(0);
  });
});

describe('Tilt round progress', () => {
  it('shows the multiplier for the next hole while a round is in progress', () => {
    const round = score([birdie, birdie]);
    expect(round.status).toBe('in-progress');
    expect(round.currentMultiplier).toBe(3);
    expect(round.holes[2]).toEqual({ status: 'unplayed', number: 3, multiplier: 3 });
  });

  it('keeps later saved holes waiting, not scored, behind an unplayed hole', () => {
    const round = score([birdie, null, eagle]);
    expect(round.holes[2]).toEqual({ status: 'waiting', number: 3, result: 'eagle' });
    expect(round.points).toBe(4);
    expect(round.holesCounted).toBe(1);
    expect(round.currentMultiplier).toBe(2);
  });

  it('is complete only when every hole is counted', () => {
    const round = score(Array.from({ length: 18 }, () => par));
    expect(round.status).toBe('complete');
    expect(round.points).toBe(36);
    expect(round.currentMultiplier).toBe(1);
  });

  it('distinguishes a round with no saved holes from zero points', () => {
    const round = score([]);
    expect(round.status).toBe('not-started');
    expect(round.points).toBeNull();
  });

  it('waits for an earlier round when the carried multiplier is unknown', () => {
    const round = score([birdie], grossSettings(), null);
    expect(round.status).toBe('waiting');
    expect(round.points).toBeNull();
    expect(round.birdiesOrBetter).toBe(1);
  });

  it('follows the group playing order when it starts on hole 10', () => {
    const input = { playerId: 'golfer-1', courseHandicap: 0, holes: holesFromToPar([birdie, par], 18, 10) };
    const round = scoreTiltRound(grossSettings(), 'round-1', input, 1);
    expect(counted(round).map((hole) => [hole.number, hole.points])).toEqual([[10, 4], [11, 4]]);
    expect(round.backNinePoints).toBe(8);
  });
});

describe('Tilt handicaps', () => {
  it('nets strokes by stroke index on the Net basis', () => {
    // CH 1 gives one stroke on stroke index 1 only, so a gross par there is a net birdie.
    const input = playerRound('golfer-1', [par, par], 1);
    const round = scoreTiltRound(grossSettings({ scoreBasis: 'net' }), 'round-1', input, 1);
    expect(counted(round).map((hole) => hole.result)).toEqual(['birdie', 'par']);
    expect(round.points).toBe(8);
  });

  it('applies the allowance to Course Handicap, rounding exact halves up', () => {
    expect(tiltPlayingHandicap(18, 100)).toBe(18);
    expect(tiltPlayingHandicap(15, 90)).toBe(14);
    expect(tiltPlayingHandicap(5, 90)).toBe(5);
    expect(tiltPlayingHandicap(-3, 50)).toBe(-1);
  });

  it('gives strokes back on the easiest holes for a plus handicap', () => {
    const holes = holesFromToPar(Array.from({ length: 18 }, () => par));
    const round = scoreTiltRound(grossSettings({ scoreBasis: 'net' }), 'round-1',
      { playerId: 'golfer-1', courseHandicap: -1, holes }, 1);
    expect(counted(round).at(-1)).toMatchObject({ number: 18, result: 'bogey' });
  });

  it('is unavailable, never scratch, when a net round has no Course Handicap', () => {
    const round = scoreTiltRound(grossSettings({ scoreBasis: 'net' }), 'round-1',
      playerRound('golfer-1', [par], null), 1);
    expect(round).toMatchObject({ status: 'unavailable', reason: 'missing-handicap', points: null });
  });

  it('is unavailable when the Course Handicap is not a whole number', () => {
    for (const courseHandicap of [Number.NaN, Number.POSITIVE_INFINITY, 4.5]) {
      const round = scoreTiltRound(grossSettings({ scoreBasis: 'net' }), 'round-1',
        playerRound('golfer-1', [par], courseHandicap), 1);
      expect(round).toMatchObject({ status: 'unavailable', reason: 'missing-handicap', points: null });
    }
  });

  it('does not need a Course Handicap on the Gross basis', () => {
    const round = scoreTiltRound(grossSettings(), 'round-1', playerRound('golfer-1', [birdie], null), 1);
    expect(round.points).toBe(4);
  });

  it('marks saved holes unavailable, not unplayed, when the net handicap is missing', () => {
    const round = scoreTiltRound(grossSettings({ scoreBasis: 'net' }), 'round-1',
      playerRound('golfer-1', [par], null), 1);
    expect(round.holes[0]).toEqual({ status: 'unavailable', number: 1 });
    expect(round.holes[1]).toEqual({ status: 'unplayed', number: 2, multiplier: null });
  });

  it('is unavailable when a net stroke index is missing, instead of inventing a stroke', () => {
    const holes = [{ number: 1, par: 4, strokeIndex: 0, score: { kind: 'strokes' as const, strokes: 4 } }];
    // One hole, so stroke index 1 would be the only valid allocation.
    const round = scoreTiltRound(grossSettings({ scoreBasis: 'net' }), 'round-1',
      { playerId: 'golfer-1', courseHandicap: 0, holes }, 1);
    expect(round).toMatchObject({ status: 'unavailable', reason: 'missing-stroke-index', points: null });
  });

  it('is unavailable when net stroke indexes repeat, instead of giving extra strokes', () => {
    const holes = holesFromToPar([par, par]).map((hole) => ({ ...hole, strokeIndex: 1 }));
    const round = scoreTiltRound(grossSettings({ scoreBasis: 'net' }), 'round-1',
      { playerId: 'golfer-1', courseHandicap: 1, holes }, 1);
    expect(round).toMatchObject({ status: 'unavailable', reason: 'missing-stroke-index' });
  });

  it('scores a very high stroke count as a double bogey or worse', () => {
    const input = { playerId: 'golfer-1', courseHandicap: 0,
      holes: [{ number: 1, par: 4, strokeIndex: 1, score: { kind: 'strokes' as const, strokes: 31 } }] };
    expect(counted(scoreTiltRound(grossSettings(), 'round-1', input, 1))[0]).toMatchObject({ result: 'double' });
  });

  it('ignores stroke indexes on the Gross basis', () => {
    const holes = [{ number: 1, par: 4, strokeIndex: 0, score: { kind: 'strokes' as const, strokes: 4 } }];
    const round = scoreTiltRound(grossSettings(), 'round-1', { playerId: 'golfer-1', courseHandicap: 18, holes }, 1);
    expect(counted(round)[0]).toMatchObject({ result: 'par', points: 2, nextMultiplier: 1 });
  });

  it('marks a saved hole with an invalid par unavailable instead of scoring it', () => {
    for (const par of [Number.NaN, 0, 4.5]) {
      const input = { playerId: 'golfer-1', courseHandicap: 0,
        holes: [{ number: 1, par, strokeIndex: 1, score: { kind: 'strokes' as const, strokes: 4 } }] };
      expect(scoreTiltRound(grossSettings(), 'round-1', input, 1)).toMatchObject({ status: 'unavailable',
        reason: 'invalid-par', points: null });
    }
  });

  it('marks an impossible stroke count unavailable', () => {
    const input = { playerId: 'golfer-1', courseHandicap: 0,
      holes: [{ number: 1, par: 4, strokeIndex: 1, score: { kind: 'strokes' as const, strokes: 0 } }] };
    expect(scoreTiltRound(grossSettings(), 'round-1', input, 1)).toMatchObject({ status: 'unavailable',
      reason: 'invalid-score' });
  });
});

describe('Tilt carry between rounds', () => {
  const finishedOnThree = score([...Array.from({ length: 16 }, () => par), birdie, birdie]);

  it('test 4: a golfer finishing on 3x starts the next round at 1x when the multiplier resets', () => {
    expect(finishedOnThree.currentMultiplier).toBe(3);
    expect(tiltCarryAfter(grossSettings({ multiplierBetweenRounds: 'reset' }), finishedOnThree, 1)).toBe(1);
  });

  it('test 4: the same golfer starts the next round at 3x when the multiplier carries over', () => {
    expect(tiltCarryAfter(grossSettings({ multiplierBetweenRounds: 'carry' }), finishedOnThree, 1)).toBe(3);
  });

  it('passes the carry through a round the golfer did not play', () => {
    expect(tiltCarryAfter(grossSettings({ multiplierBetweenRounds: 'carry' }), score([]), 3)).toBe(3);
  });

  it('makes the carry unknown while the earlier round is unfinished', () => {
    expect(tiltCarryAfter(grossSettings({ multiplierBetweenRounds: 'carry' }), score([birdie]), 1)).toBeNull();
  });
});
