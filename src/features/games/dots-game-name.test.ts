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
    expect(withDotsModeName(threes, false).name).toBe('Dots · 3s');
    expect(withDotsModeName({ ...threes, name: 'Fictional Saturday Dots' }, false).name).toBe('Fictional Saturday Dots');
    expect(withDotsModeName(threes, true).name).toBe(dots.name);
  });

  it('keeps a name the organizer chose, even when it is plain "Dots"', () => {
    const chosen = { ...dots, dotsMode: 'fixed' as const, name: 'Dots', preserveName: true };
    expect(withDotsModeName(chosen, false).name).toBe('Dots');
  });

  it('lets a new kind replace a generated Dots name, but not a chosen one', () => {
    const threes = withDotsModeName({ ...dots, dotsMode: 'rotating' as const, dotsRotationHoles: 3 as const }, false);
    expect(setGameKind(threes, 'wolf', 4).name).toBe('Wolf');
    expect(setGameKind({ ...threes, preserveName: true }, 'wolf', 4).name).toBe('Dots · 3s');
  });
});
