import { describe, expect, it } from 'vitest';
import { containsChangedMatchSides } from './game-sides-negotiation';

describe('Nassau and Match Play sides changed after scoring', () => {
  it('finds a changed-sides game anywhere in a value, including a game-save receipt', () => {
    expect(containsChangedMatchSides({ games: [{ kind: 'nassau', sidesVersion: 1 }] })).toBe(true);
    expect(containsChangedMatchSides({ change: { after: [{ kind: 'match-play', sidesVersion: 2 }] } })).toBe(true);
  });

  it('ignores games whose sides never changed, and other kinds', () => {
    expect(containsChangedMatchSides({ games: [{ kind: 'nassau', sides: [] }] })).toBe(false);
    expect(containsChangedMatchSides({ games: [{ kind: 'wolf', sidesVersion: 1 }] })).toBe(false);
    expect(containsChangedMatchSides([null, 'nassau', 3])).toBe(false);
  });
});
