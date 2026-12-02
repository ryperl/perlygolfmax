import { describe, expect, it } from 'vitest';
import type { RoundGameDefinition } from './games.js';
import type { NassauGameDefinition } from './nassau.js';
import type { DotsGameDefinition } from './dots.js';
import type { WolfGameDefinition } from './wolf.js';
import type { GameHandicapRule } from './game-handicaps.js';
import type { ChurchieGameDefinitionV3 } from './churchie.js';
import { defaultChurchieSpecialSelections } from './churchie.js';
import { changeAllowedAfterScoring, changesHandicap, changesMatchSides, hasEditableHandicapAfterScoring, hasEditableMoney, hasEditableSettingsAfterScoring,
  identicalGameDefinitions, withMoneyFrom } from './game-money.js';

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

describe('settings allowed after scoring starts', () => {
  const earnedWolf: WolfGameDefinition = { ...legacyWolf, version: 2, stakeMinor: 100 };

  it('allows a stake change for every game with its own stake', () => {
    const repriced: readonly [RoundGameDefinition, RoundGameDefinition][] = [
      [nassau, { ...nassau, stakes: { ...nassau.stakes, frontMinor: 50 } }],
      [dots, { ...dots, stakeMinor: 50 }],
      [churchie, { ...churchie, amountPerDotMinor: 50 }],
    ];
    for (const [previous, next] of repriced) {
      expect(hasEditableMoney(previous)).toBe(true);
      expect(changeAllowedAfterScoring(previous, next)).toBe(true);
      expect(withMoneyFrom(next, previous)).toEqual(previous);
    }
  });

  it('allows an unchanged game, so resaving peers still works', () => {
    for (const game of [nassau, dots, linkedDots, legacyWolf, churchie]) {
      expect(changeAllowedAfterScoring(game, game)).toBe(true);
    }
  });

  it('allows specials and their unit counts to change, together with the stake', () => {
    const otherSpecials = { ...dots, stakeMinor: 50, specials: [{ kind: 'birdie' as const, units: 3 }, { kind: 'hogan' as const, units: 1 }] };
    const fewerChurchieSpecials = { ...churchie, specials: defaultChurchieSpecialSelections.slice(0, 3) };
    expect(changeAllowedAfterScoring(dots, otherSpecials)).toBe(true);
    expect(changeAllowedAfterScoring(linkedDots, { ...linkedDots, specials: [] })).toBe(true);
    expect(changeAllowedAfterScoring(churchie, fewerChurchieSpecials)).toBe(true);
  });

  it('allows the Sweep rules to change', () => {
    expect(changeAllowedAfterScoring(earnedWolf, { ...earnedWolf, highLowSweep: true as const })).toBe(true);
    const manualSweep = { ...dots, sweepRule: 'manual-v1' as const, specials: [...dots.specials, { kind: 'sweep' as const, units: 1 }] };
    expect(changeAllowedAfterScoring(dots, manualSweep)).toBe(true);
  });

  it('allows the score basis and handicap rule of a money game to change', () => {
    expect(changeAllowedAfterScoring(nassau, { ...nassau, basis: 'net', handicapRule: 'group-low-v1' })).toBe(true);
    expect(changeAllowedAfterScoring(earnedWolf, { ...earnedWolf, basis: 'gross' })).toBe(true);
    expect(changeAllowedAfterScoring(churchie, { ...churchie, handicapRule: 'full-course-v1' })).toBe(true);
    expect(changesHandicap(nassau, { ...nassau, handicapRule: 'full-course-v1' })).toBe(true);
    expect(changesHandicap(nassau, { ...nassau, stakes: { ...nassau.stakes, backMinor: 0 } })).toBe(false);
  });

  it('allows the Dots High/Low handicap rule to change, but not turning High/Low on or off', () => {
    const rotating = (highLow?: GameHandicapRule): DotsGameDefinition => ({
      id: dots.id, name: dots.name, kind: 'dots', groupNumber: 1, playerIds: golfers, specials: dots.specials,
      version: 3, mode: 'rotating', rotationHoles: 3, orderMode: 'tee-flip', stakeMinor: 100,
      ...(highLow ? { highLow: { version: 2 as const, handicapRule: highLow } } : {}),
    });
    expect(changeAllowedAfterScoring(rotating('full-course-v1'), rotating('group-low-v1'))).toBe(true);
    expect(changeAllowedAfterScoring(rotating('full-course-v1'), rotating())).toBe(false);
  });

  it('keeps legacy Wolf rules locked, since it has no money of its own', () => {
    expect(changeAllowedAfterScoring(legacyWolf, { ...legacyWolf, basis: 'gross' })).toBe(false);
  });

  it('refuses golfer, order or mode changes, even alongside allowed changes', () => {
    const otherFormat = { ...nassau, variant: 'two-v-two-aggregate' as const, stakes: { ...nassau.stakes, frontMinor: 50 } };
    const otherNassauGroup = { ...nassau, groupNumber: 2 };
    const otherMode = { ...dots, mode: 'fixed' as const, partnerIds: golfers, specials: [] };
    const otherOrder = { ...churchie, orderMode: 'approach' as const, specials: [] };
    const otherPlayers = { ...legacyWolf, playerIds: [...golfers].reverse() };
    const otherGroup = { ...earnedWolf, groupNumber: 2, highLowSweep: true as const };
    expect(changeAllowedAfterScoring(nassau, otherFormat)).toBe(false);
    expect(changeAllowedAfterScoring(nassau, otherNassauGroup)).toBe(false);
    expect(changeAllowedAfterScoring(dots, otherMode)).toBe(false);
    expect(changeAllowedAfterScoring(churchie, otherOrder)).toBe(false);
    expect(changeAllowedAfterScoring(legacyWolf, otherPlayers)).toBe(false);
    expect(changeAllowedAfterScoring(earnedWolf, otherGroup)).toBe(false);
  });

  it('lets Nassau and Match Play sides change after scoring, with their stakes, instead of locking them', () => {
    const swappedSides = { ...nassau, sides: [...nassau.sides].reverse(), stakes: { ...nassau.stakes, frontMinor: 50 },
      sidesVersion: 1 };
    // The first and third golfers now play the second and fourth.
    const partners = [[golfers[0] ?? '', golfers[2] ?? ''], [golfers[1] ?? '', golfers[3] ?? '']];
    const newPartners = { ...nassau, sides: nassau.sides.map((side, index) => ({ ...side, playerIds: partners[index] ?? [] })) };
    const matchPlay = { ...nassau, kind: 'match-play' as const, stakes: { ...nassau.stakes, frontMinor: 0, backMinor: 0 } };
    expect(changeAllowedAfterScoring(nassau, swappedSides)).toBe(true);
    expect(changeAllowedAfterScoring(nassau, newPartners)).toBe(true);
    expect(changeAllowedAfterScoring(matchPlay, { ...matchPlay, sides: newPartners.sides })).toBe(true);
    expect(changesMatchSides(nassau, newPartners)).toBe(true);
    expect(changesMatchSides(nassau, { ...nassau, sides: nassau.sides.map((side) => ({ ...side, name: 'Renamed' })) }))
      .toBe(false);
    expect(changesMatchSides(dots, dots)).toBe(false);
  });

  it('compares Sweep rules when checking for an identical game', () => {
    expect(identicalGameDefinitions(earnedWolf, { ...earnedWolf, highLowSweep: true as const })).toBe(false);
    expect(identicalGameDefinitions(dots, { ...dots, sweepRule: 'manual-v1' as const })).toBe(false);
    expect(identicalGameDefinitions(dots, dots)).toBe(true);
  });

  it('accepts a change regardless of the order of the definition keys', () => {
    const reordered = Object.fromEntries(Object.entries({ ...dots, stakeMinor: 50 }).reverse()) as unknown as DotsGameDefinition;
    expect(changeAllowedAfterScoring(dots, reordered)).toBe(true);
  });

  it('knows which games have settings left to edit after scoring', () => {
    expect(hasEditableMoney(linkedDots)).toBe(false);
    expect(hasEditableSettingsAfterScoring(linkedDots)).toBe(true);
    expect(hasEditableMoney(legacyWolf)).toBe(false);
    expect(hasEditableSettingsAfterScoring(legacyWolf)).toBe(false);
    expect(hasEditableHandicapAfterScoring(dots)).toBe(false);
    expect(hasEditableHandicapAfterScoring(earnedWolf)).toBe(true);
  });

  it('never treats a different game as an allowed change', () => {
    expect(changeAllowedAfterScoring(nassau, dots)).toBe(false);
    expect(changeAllowedAfterScoring(dots, { ...dots, id: '00000000-0000-4000-8000-000000009299' })).toBe(false);
  });
});
