import { describe, expect, it } from 'vitest';
import { dotsSpecialCatalog } from '../../domain/dots';
import { specialGroups } from './special-groups';

const catalogKinds = dotsSpecialCatalog.map((special) => special.kind);

describe('specials grid groups', () => {
  it.each([false, true])('lists every catalog special exactly once (manual Sweep %s)', (manualSweep) => {
    const listed = specialGroups(manualSweep).flatMap((group) => group.kinds);
    expect([...listed].sort()).toEqual([...catalogKinds].sort());
  });

  it('keeps an automatic Sweep with the automatic specials', () => {
    const [automatic] = specialGroups(false);
    expect(automatic?.heading).toBe('Automatic from scores');
    expect(automatic?.kinds).toContain('sweep');
  });

  it('moves a manual Sweep to the counted specials', () => {
    const groups = specialGroups(true);
    expect(groups[0]?.kinds).not.toContain('sweep');
    expect(groups[3]?.heading).toBe('Counted · Called · Against');
    expect(groups[3]?.kinds).toContain('sweep');
  });

  it('puts KP, Long Drive and Blue Plate in one row of contests', () => {
    const contests = specialGroups(false)[1];
    expect(contests?.heading).toBe('Contests');
    expect(contests?.kinds).toEqual(['kp', 'long-drive', 'blue-plate']);
  });
});
