import { describe, expect, it } from 'vitest';
import type { RoundGroup } from '../../domain/setup';
import {
  balancedSizes, copyGroups, fillInOrder, nextGroupNumber, placeGolfer, sameGroups, shuffleGroups,
} from './group-board';

const golfers = (count: number) => Array.from({ length: count }, (_, index) => `g${String(index + 1)}`);

/** A repeatable stand-in for Math.random that walks through fixed fractions. */
function sequence(values: readonly number[]): () => number {
  let next = 0;
  return () => {
    const value = values[next % values.length] ?? 0;
    next += 1;
    return value;
  };
}

describe('placeGolfer', () => {
  const groups: readonly RoundGroup[] = [
    { number: 1, playerIds: ['g1', 'g2', 'g3', 'g4'], startingHole: 1 },
    { number: 2, playerIds: ['g5'], startingHole: 10 },
  ];

  it('moves a golfer to the end of another group and keeps both starting holes', () => {
    expect(placeGolfer(groups, 'g1', 2)).toEqual([
      { number: 1, playerIds: ['g2', 'g3', 'g4'], startingHole: 1 },
      { number: 2, playerIds: ['g5', 'g1'], startingHole: 10 },
    ]);
  });

  it('refuses a full group by leaving the groups unchanged', () => {
    expect(placeGolfer(groups, 'g5', 1)).toBe(groups);
  });

  it('drops a group the move empties', () => {
    expect(placeGolfer(groups, 'g5', 'none')).toEqual([groups[0]]);
  });

  it('starts a new group at the first free number, even for a golfer who was alone', () => {
    expect(placeGolfer(groups, 'g6', 'new')).toContainEqual({ number: 3, playerIds: ['g6'] });
    expect(placeGolfer(groups, 'g5', 'new')).toEqual([groups[0], { number: 3, playerIds: ['g5'] }]);
  });

  it('fills a gap left by an emptied group', () => {
    expect(nextGroupNumber([{ number: 2, playerIds: ['g1'] }])).toBe(1);
  });
});

describe('fillInOrder', () => {
  it('keeps placed golfers and fills open spots by group number before new foursomes', () => {
    const groups: readonly RoundGroup[] = [{ number: 2, playerIds: ['g1', 'g2', 'g3'] }];
    expect(fillInOrder(groups, golfers(9))).toEqual([
      { number: 2, playerIds: ['g1', 'g2', 'g3', 'g4'] },
      { number: 1, playerIds: ['g5', 'g6', 'g7', 'g8'] },
      { number: 3, playerIds: ['g9'] },
    ]);
  });

  it('changes nothing when everyone already has a group', () => {
    const groups: readonly RoundGroup[] = [{ number: 1, playerIds: ['g1', 'g2'] }];
    expect(fillInOrder(groups, ['g2', 'g1'])).toBe(groups);
  });
});

describe('shuffleGroups', () => {
  it('splits golfers into the fewest, most even groups', () => {
    expect(balancedSizes(0)).toEqual([]);
    expect(balancedSizes(4)).toEqual([4]);
    expect(balancedSizes(5)).toEqual([3, 2]);
    expect(balancedSizes(9)).toEqual([3, 3, 3]);
    expect(balancedSizes(10)).toEqual([4, 3, 3]);
    expect(balancedSizes(12)).toEqual([4, 4, 4]);
  });

  it('places every golfer exactly once and keeps starting holes with group numbers', () => {
    const groups: readonly RoundGroup[] = [{ number: 2, playerIds: ['g1'], startingHole: 10 }];
    const shuffled = shuffleGroups(groups, golfers(10), sequence([0.9, 0.1, 0.5, 0.3]));
    expect(shuffled.map((group) => group.playerIds.length)).toEqual([4, 3, 3]);
    expect(shuffled.flatMap((group) => group.playerIds).sort()).toEqual(golfers(10).sort());
    expect(shuffled[1]).toMatchObject({ number: 2, startingHole: 10 });
    expect(shuffled[0]).not.toHaveProperty('startingHole');
  });

  it('returns no groups for an empty round', () => {
    expect(shuffleGroups([{ number: 1, playerIds: ['g1'] }], [])).toEqual([]);
  });
});

describe('copyGroups', () => {
  it('copies foursomes for golfers in this round and keeps this round\'s starting holes', () => {
    const roundOne: readonly RoundGroup[] = [
      { number: 2, playerIds: ['g5', 'gone'], startingHole: 7 },
      { number: 1, playerIds: ['g1', 'g2'] },
      { number: 3, playerIds: ['gone'] },
    ];
    const current: readonly RoundGroup[] = [{ number: 2, playerIds: ['g1'], startingHole: 12 }];
    expect(copyGroups(roundOne, current, ['g1', 'g2', 'g5', 'g9'])).toEqual([
      { number: 1, playerIds: ['g1', 'g2'] },
      { number: 2, playerIds: ['g5'], startingHole: 12 },
    ]);
  });
});

describe('sameGroups', () => {
  it('compares group numbers, starting holes and golfer order', () => {
    const groups: readonly RoundGroup[] = [{ number: 1, playerIds: ['g1', 'g2'] }];
    expect(sameGroups(groups, [{ number: 1, playerIds: ['g1', 'g2'] }])).toBe(true);
    expect(sameGroups(groups, [{ number: 1, playerIds: ['g2', 'g1'] }])).toBe(false);
    expect(sameGroups(groups, [{ number: 1, playerIds: ['g1', 'g2'], startingHole: 3 }])).toBe(false);
    expect(sameGroups(groups, [])).toBe(false);
  });
});
