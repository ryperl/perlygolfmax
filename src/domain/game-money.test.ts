import { describe, expect, it } from 'vitest';
import type { RoundGameDefinition } from './games.js';
import type { NassauGameDefinition } from './nassau.js';
import type { DotsGameDefinition } from './dots.js';
import type { WolfGameDefinition } from './wolf.js';
import type { ChurchieGameDefinitionV3 } from './churchie.js';
import { defaultChurchieSpecialSelections } from './churchie.js';
import { changesOnlyMoney, hasEditableMoney, withMoneyFrom } from './game-money.js';

const golfers = [
  '00000000-0000-4000-8000-000000009001', '00000000-0000-4000-8000-000000009002',
  '00000000-0000-4000-8000-000000009003', '00000000-0000-4000-8000-000000009004',
];

const nassau: NassauGameDefinition = {
  id: '00000000-0000-4000-8000-000000009100', name: 'Fictional Nassau', kind: 'nassau', version: 1,
  basis: 'gross', groupNumber: 1, variant: 'two-v-two-best-ball', automaticPresses: false,
  sides: [
    { id: '00000000-0000-4000-8000-000000009101', name: 'Fictional Red', playerIds: golfers.slice(0, 2) },
    { id: '00000000-0000-4000-8000-000000009102', name: 'Fictional Blue', playerIds: golfers.slice(2) },
  ],
  stakes: { currency: 'USD', frontMinor: 100, backMinor: 100, overallMinor: 200 },
};

const dots: DotsGameDefinition = {
  id: '00000000-0000-4000-8000-000000009200', name: 'Fictional Dots', kind: 'dots', version: 1,
  groupNumber: 1, playerIds: golfers, mode: 'individual', stakeMinor: 100,
  specials: [{ kind: 'birdie', units: 2 }],
};

const linkedDots: DotsGameDefinition = {
  id: '00000000-0000-4000-8000-000000009201', name: 'Fictional linked Dots', kind: 'dots', version: 1,
  groupNumber: 1, playerIds: golfers, mode: 'linked', linkedGameId: '00000000-0000-4000-8000-000000009300',
  specials: [{ kind: 'birdie', units: 2 }],
};

const legacyWolf: WolfGameDefinition = {
  id: '00000000-0000-4000-8000-000000009300', name: 'Fictional Wolf', kind: 'wolf', version: 1,
  basis: 'net', groupNumber: 1, playerIds: golfers, allowPig: true,
};

const churchie: ChurchieGameDefinitionV3 = {
  id: '00000000-0000-4000-8000-000000009400', name: 'Churchie', kind: 'churchy', version: 3, basis: 'net',
  currency: 'USD', groupNumber: 1, playerIds: golfers, amountPerDotMinor: 100, orderMode: 'tee',
  specials: defaultChurchieSpecialSelections,
};

describe('money edits after scoring starts', () => {
  it('treats a stake change as money-only, for every game with its own stake', () => {
    const repriced: readonly [RoundGameDefinition, RoundGameDefinition][] = [
      [nassau, { ...nassau, stakes: { ...nassau.stakes, frontMinor: 50 } }],
      [dots, { ...dots, stakeMinor: 50 }],
      [churchie, { ...churchie, amountPerDotMinor: 50 }],
    ];
    for (const [previous, next] of repriced) {
      expect(hasEditableMoney(previous)).toBe(true);
      expect(changesOnlyMoney(previous, next)).toBe(true);
      expect(withMoneyFrom(next, previous)).toEqual(previous);
    }
  });

  it('treats an unchanged game as money-only, so resaving peers still works', () => {
    for (const game of [nassau, dots, linkedDots, legacyWolf, churchie]) {
      expect(changesOnlyMoney(game, game)).toBe(true);
    }
  });

  it('refuses golfer, side, order or rule changes, even alongside a stake change', () => {
    const swappedSides = { ...nassau, sides: [...nassau.sides].reverse(), stakes: { ...nassau.stakes, frontMinor: 50 } };
    const otherSpecials = { ...dots, specials: [{ kind: 'birdie' as const, units: 3 }] };
    const otherOrder = { ...churchie, orderMode: 'approach' as const };
    const otherPlayers = { ...legacyWolf, playerIds: [...golfers].reverse() };
    expect(changesOnlyMoney(nassau, swappedSides)).toBe(false);
    expect(changesOnlyMoney(dots, otherSpecials)).toBe(false);
    expect(changesOnlyMoney(churchie, otherOrder)).toBe(false);
    expect(changesOnlyMoney(legacyWolf, otherPlayers)).toBe(false);
  });

  it('refuses a stake change that also changes a rule the game comparison skips', () => {
    const earnedWolf: WolfGameDefinition = { ...legacyWolf, version: 2, stakeMinor: 100 };
    expect(changesOnlyMoney(earnedWolf, { ...earnedWolf, stakeMinor: 50 })).toBe(true);
    expect(changesOnlyMoney(earnedWolf, { ...earnedWolf, stakeMinor: 50, highLowSweep: true as const })).toBe(false);
    expect(changesOnlyMoney(dots, { ...dots, stakeMinor: 50, sweepRule: 'manual-v1' as const })).toBe(false);
  });

  it('refuses a Sweep rule change even when the stake is unchanged', () => {
    const earnedWolf: WolfGameDefinition = { ...legacyWolf, version: 2, stakeMinor: 100 };
    expect(changesOnlyMoney(earnedWolf, { ...earnedWolf, highLowSweep: true as const })).toBe(false);
    expect(changesOnlyMoney(dots, { ...dots, sweepRule: 'manual-v1' as const })).toBe(false);
  });

  it('accepts a stake change regardless of the order of the definition keys', () => {
    const reordered = Object.fromEntries(Object.entries({ ...dots, stakeMinor: 50 }).reverse()) as unknown as DotsGameDefinition;
    expect(changesOnlyMoney(dots, reordered)).toBe(true);
  });

  it('has no money of its own for linked Dots or legacy Wolf', () => {
    expect(hasEditableMoney(linkedDots)).toBe(false);
    expect(hasEditableMoney(legacyWolf)).toBe(false);
  });

  it('never treats a different game as a money-only change', () => {
    expect(changesOnlyMoney(nassau, dots)).toBe(false);
    expect(changesOnlyMoney(dots, { ...dots, id: '00000000-0000-4000-8000-000000009299' })).toBe(false);
  });
});
