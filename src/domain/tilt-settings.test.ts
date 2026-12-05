import { describe, expect, it } from 'vitest';
import type { TiltSettings } from './tilt-settings.js';
import { defaultTiltSettings, tiltPlaceAmounts, tiltSettingsIssues } from './tilt-settings.js';

function withChanges(changes: Partial<TiltSettings>): TiltSettings {
  return { ...defaultTiltSettings(5), ...changes };
}

describe('Tilt settings defaults', () => {
  it('matches the agreed defaults for a multi-round event', () => {
    expect(defaultTiltSettings(5)).toEqual({
      version: 1, negativePoints: true, scoreBasis: 'net', handicapAllowancePercent: 100,
      multiplierBetweenRounds: 'carry', multiplierCap: null, roundsCounted: { kind: 'all' }, missedRound: 'zero',
      payout: { poolMinor: 500_00, placePercents: [50, 30, 20] }, tieHandling: 'split', dailyPrizeMinor: null,
    });
    expect(tiltSettingsIssues(defaultTiltSettings(5), 5)).toEqual([]);
  });

  it('resets the multiplier by default in a one-round event', () => {
    expect(defaultTiltSettings(1).multiplierBetweenRounds).toBe('reset');
  });

  it('splits the default $500 pool into $250, $150 and $100', () => {
    expect(tiltPlaceAmounts(defaultTiltSettings(5).payout)).toEqual([250_00, 150_00, 100_00]);
  });

  it('rounds each place down to whole cents', () => {
    expect(tiltPlaceAmounts({ poolMinor: 100_01, placePercents: [50, 50] })).toEqual([50_00, 50_00]);
  });
});

describe('Tilt settings validation', () => {
  it('requires place percentages totalling 100', () => {
    const settings = withChanges({ payout: { poolMinor: 500_00, placePercents: [50, 30, 10] } });
    expect(tiltSettingsIssues(settings, 5)).toEqual(['percents-not-100']);
  });

  it('rejects fractional or out-of-range percentages and too many places', () => {
    const fractional = withChanges({ payout: { poolMinor: 500_00, placePercents: [50.5, 49.5] } });
    const tooMany = withChanges({ payout: { poolMinor: 500_00, placePercents: Array.from({ length: 11 }, () => 0) } });
    expect(tiltSettingsIssues(fractional, 5)).toEqual(['invalid-places']);
    expect(tiltSettingsIssues(tooMany, 5)).toEqual(['invalid-places']);
  });

  it('requires a positive pool', () => {
    const settings = withChanges({ payout: { poolMinor: 0, placePercents: [100] } });
    expect(tiltSettingsIssues(settings, 5)).toEqual(['invalid-pool']);
  });

  it('limits Best N to the number of rounds', () => {
    expect(tiltSettingsIssues(withChanges({ roundsCounted: { kind: 'best', count: 6 } }), 5))
      .toEqual(['invalid-best-count']);
    expect(tiltSettingsIssues(withChanges({ roundsCounted: { kind: 'best', count: 0 } }), 5))
      .toEqual(['invalid-best-count']);
  });

  it('only excludes missed rounds with Best N', () => {
    expect(tiltSettingsIssues(withChanges({ missedRound: 'excluded' }), 5)).toEqual(['excluded-needs-best']);
    const best = withChanges({ missedRound: 'excluded', roundsCounted: { kind: 'best', count: 4 } });
    expect(tiltSettingsIssues(best, 5)).toEqual([]);
  });

  it('requires a whole allowance from 0 to 100 and a positive daily prize', () => {
    expect(tiltSettingsIssues(withChanges({ handicapAllowancePercent: 101 }), 5)).toEqual(['invalid-allowance']);
    expect(tiltSettingsIssues(withChanges({ handicapAllowancePercent: 85.5 }), 5)).toEqual(['invalid-allowance']);
    expect(tiltSettingsIssues(withChanges({ dailyPrizeMinor: 0 }), 5)).toEqual(['invalid-daily-prize']);
  });
});
