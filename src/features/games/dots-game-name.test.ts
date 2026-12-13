import { describe, expect, it } from 'vitest';
import { newGameDraft, setGameKind } from './game-draft';
import { dotsModeName, withDotsModeName } from './dots-game-name';

describe('Dots game names', () => {
  const dots = setGameKind(newGameDraft(true), 'dots', 4);

  it('names each mode the way the group says it', () => {
    expect(dotsModeName({ dotsMode: 'rotating', dotsRotationHoles: 3 })).toBe('Dots · 3s');
    expect(dotsModeName({ dotsMode: 'rotating', dotsRotationHoles: 6 })).toBe('Dots · 6s');
    expect(dotsModeName({ dotsMode: 'individual' })).toBe('Dots · Individual');
    expect(dotsModeName({})).toBe('Dots · Individual');
  });

  it('follows the mode while the name is a default, and keeps a typed or saved name', () => {
    const threes = { ...dots, dotsMode: 'rotating' as const, dotsRotationHoles: 3 as const };
    expect(withDotsModeName(dots, threes, false).name).toBe('Dots · 3s');
    const named = { ...dots, name: 'Fictional Saturday Dots' };
    expect(withDotsModeName(named, { ...threes, name: named.name }, false).name).toBe('Fictional Saturday Dots');
    expect(withDotsModeName(dots, threes, true).name).toBe(dots.name);
  });
});
