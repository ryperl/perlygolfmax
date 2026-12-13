import { describe, expect, it } from 'vitest';
import { addBand, newGameDraft, setFormat, setGameKind, setPreset } from './game-draft';
import { advancedOptionsInUse, hasAdvancedSettings } from './game-advanced';

describe('Advanced game settings', () => {
  it('applies to Stableford, Nassau and Skins only', () => {
    expect(hasAdvancedSettings(newGameDraft())).toBe(true);
    expect(hasAdvancedSettings(setGameKind(newGameDraft(), 'nassau', 4))).toBe(true);
    expect(hasAdvancedSettings(setGameKind(newGameDraft(), 'skins', 4))).toBe(true);
    for (const kind of ['ball-drop', 'stroke-play', 'match-play', 'wolf', 'dots'] as const) {
      expect(advancedOptionsInUse({ ...setGameKind(newGameDraft(), kind, 4), handicapRule: 'group-low-v1', basis: 'net' }))
        .toEqual([]);
    }
  });

  it('lists nothing for a new game on default rules', () => {
    expect(advancedOptionsInUse(newGameDraft(true))).toEqual([]);
    expect(advancedOptionsInUse({ ...newGameDraft(true), basis: 'net' })).toEqual([]);
    expect(advancedOptionsInUse(setGameKind(newGameDraft(true), 'nassau', 4))).toEqual([]);
  });

  it('names SO and a saved legacy net rule, but not on gross games', () => {
    expect(advancedOptionsInUse({ ...newGameDraft(true), basis: 'net', handicapRule: 'group-low-v1' })).toEqual(['SO handicap']);
    expect(advancedOptionsInUse({ ...newGameDraft(), basis: 'net' })).toEqual(['Saved legacy net rule']);
    expect(advancedOptionsInUse({ ...newGameDraft(), basis: 'gross' })).toEqual([]);
  });

  it('names Modified, custom points and a non-default allowance', () => {
    expect(advancedOptionsInUse(setPreset(newGameDraft(true), 'modified'))).toEqual(['Modified points']);
    expect(advancedOptionsInUse(addBand(newGameDraft(true), 'better'))).toEqual(['Custom points']);
    expect(advancedOptionsInUse({ ...newGameDraft(true), better: '7' })).toEqual(['Custom points']);
    const net = { ...newGameDraft(true), basis: 'net' as const };
    expect(advancedOptionsInUse({ ...net, allowance: '80' })).toEqual(['80% allowance']);
    // SO uses no allowance, so a saved allowance is not in play.
    expect(advancedOptionsInUse({ ...net, allowance: '80', handicapRule: 'group-low-v1' })).toEqual(['SO handicap']);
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
