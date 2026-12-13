import { describe, expect, it } from 'vitest';
import { dotsSpecialCatalog } from '../../domain/dots';
import type { DotsSpecialSelection } from '../../domain/dots';
import { defaultSpecialUnits, fitDotsCommon, legacyDotsSpecialKinds, sameSpecials } from './dot-preset-options';
import type { PresetFitRules } from './dot-preset-options';

const allKinds = dotsSpecialCatalog.map((special) => special.kind);
const rotatingWithHighLow: PresetFitRules = {
  mode: 'rotating', supportedKinds: allKinds, manualSweep: true, highLowSweep: true,
};

describe('Dots common and Select all', () => {
  it('adds every usable special and keeps custom units on the ones already chosen', () => {
    const chosen: readonly DotsSpecialSelection[] = [{ kind: 'sandy', units: 7 }];
    const fit = fitDotsCommon(chosen, rotatingWithHighLow, 'dots');
    expect(fit.specials[0]).toEqual({ kind: 'sandy', units: 7 });
    expect(fit.specials.find((special) => special.kind === 'birdie')?.units).toBe(2);
  });

  it('leaves out a manual Sweep when High/Low already adds Sweep, and says so', () => {
    const fit = fitDotsCommon([], rotatingWithHighLow, 'dots');
    expect(fit.specials.some((special) => special.kind === 'sweep')).toBe(false);
    expect(fit.leftOut).toEqual([{ kind: 'sweep', reason: 'high-low-sweep' }]);
  });

  it('keeps a Sweep the scorer already chose by hand', () => {
    const fit = fitDotsCommon([{ kind: 'sweep', units: 3 }], rotatingWithHighLow, 'dots');
    expect(fit.specials).toContainEqual({ kind: 'sweep', units: 3 });
    expect(fit.leftOut).toEqual([]);
  });

  it('names every special it leaves out: mode limits and API support alike', () => {
    const rules: PresetFitRules = {
      mode: 'individual', supportedKinds: legacyDotsSpecialKinds, manualSweep: false, highLowSweep: false,
    };
    const fit = fitDotsCommon([], rules, 'dots');
    expect(fit.leftOut).toEqual([
      { kind: 'assassin', reason: 'mode' },
      { kind: 'sweep', reason: 'mode' },
      { kind: 'other', reason: 'api' },
    ]);
  });

  it('starts Churchie specials at their familiar units', () => {
    expect(defaultSpecialUnits('eagle', 'churchie')).toBe(4);
    expect(defaultSpecialUnits('eagle', 'dots')).toBe(5);
  });
});

describe('matching specials to a preset', () => {
  it('ignores order but not units', () => {
    const first: readonly DotsSpecialSelection[] = [{ kind: 'birdie', units: 2 }, { kind: 'kp', units: 1 }];
    expect(sameSpecials(first, [{ kind: 'kp', units: 1 }, { kind: 'birdie', units: 2 }])).toBe(true);
    expect(sameSpecials(first, [{ kind: 'kp', units: 1 }, { kind: 'birdie', units: 3 }])).toBe(false);
    expect(sameSpecials(first, [{ kind: 'kp', units: 1 }])).toBe(false);
  });
});
