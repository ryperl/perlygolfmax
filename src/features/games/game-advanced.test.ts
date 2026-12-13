import { describe, expect, it } from 'vitest';
import { addBand, newGameDraft, setFormat, setGameKind, setPreset } from './game-draft';
import { advancedOptionsInUse, hasAdvancedSettings, usesAdvancedSection } from './game-advanced';

describe('Advanced game settings', () => {
  it('applies to every game type', () => {
    expect(hasAdvancedSettings(newGameDraft())).toBe(true);
    expect(hasAdvancedSettings(setGameKind(newGameDraft(), 'nassau', 4))).toBe(true);
    for (const kind of ['ball-drop', 'stroke-play', 'match-play', 'wolf', 'sixes', 'nines', 'churchy', 'dots'] as const) {
      expect(usesAdvancedSection(setGameKind(newGameDraft(true), kind, 4))).toBe(true);
    }
  });

  it('leaves SO out of Advanced, since the Net or gross card shows it', () => {
    for (const kind of ['ball-drop', 'stroke-play', 'match-play', 'wolf', 'sixes', 'nines', 'churchy'] as const) {
      const so = { ...setGameKind(newGameDraft(true), kind, 4), handicapRule: 'group-low-v1' as const, basis: 'net' as const };
      expect(advancedOptionsInUse(so)).toEqual([]);
    }
  });

  it('draws no empty section for a game whose only option was the net rule', () => {
    expect(hasAdvancedSettings(setGameKind(newGameDraft(true), 'stroke-play', 4))).toBe(false);
    expect(hasAdvancedSettings({ ...setGameKind(newGameDraft(true), 'stroke-play', 4), basis: 'net' })).toBe(false);
    expect(hasAdvancedSettings(setGameKind(newGameDraft(true), 'sixes', 4))).toBe(false);
    expect(hasAdvancedSettings(setGameKind(newGameDraft(true), 'wolf', 4))).toBe(false);
    expect(hasAdvancedSettings(setGameKind(newGameDraft(true), 'ball-drop', 4))).toBe(false);
    expect(hasAdvancedSettings(setGameKind(newGameDraft(true), 'skins', 4))).toBe(false);
    expect(hasAdvancedSettings({ ...setGameKind(newGameDraft(true), 'skins', 4), carryovers: true })).toBe(true);
  });

  it('names nothing for a saved legacy net rule, which the Net or gross card shows instead', () => {
    expect(advancedOptionsInUse(setGameKind(newGameDraft(), 'match-play', 4))).toEqual([]);
    expect(advancedOptionsInUse({ ...newGameDraft(), basis: 'net' })).toEqual([]);
  });

  it('lists nothing for a new game on default rules', () => {
    expect(advancedOptionsInUse(newGameDraft(true))).toEqual([]);
    expect(advancedOptionsInUse({ ...newGameDraft(true), basis: 'net' })).toEqual([]);
    expect(advancedOptionsInUse(setGameKind(newGameDraft(true), 'nassau', 4))).toEqual([]);
  });

  it('names Modified, custom points and a non-default allowance', () => {
    expect(advancedOptionsInUse(setPreset(newGameDraft(true), 'modified'))).toEqual(['Modified points']);
    expect(advancedOptionsInUse(addBand(newGameDraft(true), 'better'))).toEqual(['Custom points']);
    expect(advancedOptionsInUse({ ...newGameDraft(true), better: '7' })).toEqual(['Custom points']);
    const net = { ...newGameDraft(true), basis: 'net' as const };
    expect(advancedOptionsInUse({ ...net, allowance: '80' })).toEqual(['80% allowance']);
    // SO uses no allowance, so a saved allowance is not in play.
    expect(advancedOptionsInUse({ ...net, allowance: '80', handicapRule: 'group-low-v1' })).toEqual([]);
  });

  it('treats 100% as the default for team Stableford', () => {
    const team = setFormat({ ...newGameDraft(true), basis: 'net' }, 'two-net-better-ball', 4);
    expect(advancedOptionsInUse(team)).toEqual([]);
    expect(advancedOptionsInUse({ ...team, allowance: '95' })).toEqual(['95% allowance']);
  });

  it('names a saved printed hole order for Nassau and a printed carry order for Skins', () => {
    const { playOrder, ...nassau } = setGameKind(newGameDraft(true), 'nassau', 4);
    void playOrder;
    expect(advancedOptionsInUse(nassau)).toEqual(['Printed hole order']);
    const { carryOrder, ...skins } = setGameKind(newGameDraft(true), 'skins', 4);
    void carryOrder;
    expect(advancedOptionsInUse(skins)).toEqual([]);
    expect(advancedOptionsInUse({ ...skins, carryovers: true })).toEqual(['Printed carry order']);
  });
});

describe('Advanced settings for Dots and Churchie', () => {
  /** A new 3s draft on updated rules, playing net High/Low. */
  function threes() {
    return { ...setGameKind(newGameDraft(true), 'dots', 4), dotsMode: 'rotating' as const, dotsRotationHoles: 3 as const,
      dotsVersion: 3 as const, dotsHighLow: true };
  }

  it('draws no section for individual Dots, which has no game net rule', () => {
    const dots = { ...setGameKind(newGameDraft(true), 'dots', 4), basis: 'net' as const, handicapRule: 'group-low-v1' as const };
    expect(hasAdvancedSettings(dots)).toBe(false);
    expect(advancedOptionsInUse(dots)).toEqual([]);
  });

  it('holds the High/Low rule for net 3s and names SO only when chosen', () => {
    expect(hasAdvancedSettings(threes())).toBe(true);
    expect(advancedOptionsInUse(threes())).toEqual([]);
    expect(advancedOptionsInUse({ ...threes(), dotsHighLowHandicapRule: 'group-low-v1' })).toEqual(['SO High/Low']);
    expect(hasAdvancedSettings({ ...threes(), dotsHighLow: false })).toBe(false);
  });

  it('names saved version 2 team rules and a saved legacy Sweep, which are never converted', () => {
    const version2 = { ...threes(), dotsHighLow: false, dotsVersion: 2 as const };
    expect(advancedOptionsInUse(version2, { dotsV3Supported: true })).toEqual(['Version 2 team rules']);
    // Without version 3 support, version 2 is the current rules for a new game, so nothing is named.
    expect(advancedOptionsInUse(version2)).toEqual([]);
    expect(hasAdvancedSettings(version2)).toBe(false);
    const legacySweep = { ...setGameKind(newGameDraft(true), 'dots', 4), dotsLegacySweep: true };
    expect(hasAdvancedSettings(legacySweep)).toBe(true);
    expect(advancedOptionsInUse(legacySweep)).toEqual(['Saved legacy Sweep']);
    expect(advancedOptionsInUse({ ...legacySweep, dotsSweepRule: 'manual-v1' as const })).toEqual([]);
  });

  it('has a section only for a legacy Churchie version and names it', () => {
    const churchie = setGameKind(newGameDraft(true), 'churchy', 4);
    expect(hasAdvancedSettings(churchie)).toBe(false);
    expect(hasAdvancedSettings({ ...churchie, churchieVersion: 2 })).toBe(true);
    expect(advancedOptionsInUse(churchie)).toEqual([]);
    expect(advancedOptionsInUse({ ...churchie, churchieVersion: 2 })).toEqual(['Churchie version 2 rules']);
    expect(advancedOptionsInUse({ ...churchie, churchieVersion: 1 })).toEqual(['Churchie version 1 rules']);
  });
});
