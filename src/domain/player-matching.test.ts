import { describe, expect, it } from 'vitest';
import { duplicateNameGroups, nameWords, similarPlayers } from './player-matching';

const player = (id: string, displayName: string) => ({ id, displayName });
const saved = [
  player('a', 'Bo Fictional'), player('b', 'Robert Sample'), player('c', 'Ana Exampleton'),
  player('d', 'Fictional, Bo'), player('e', 'José Pretend'),
];

describe('player name matching', () => {
  it('ignores case, accents, punctuation and word order', () => {
    expect(nameWords("  O'Neil,  José ")).toEqual(['oneil', 'jose']);
  });

  it('offers saved golfers as the name is typed, in either direction of a shortened name', () => {
    expect(similarPlayers('bo fic', saved).map((match) => match.id)).toEqual(['a', 'd']);
    expect(similarPlayers('Rob Sample', saved).map((match) => match.id)).toEqual(['b']);
    expect(similarPlayers('Ana Sample', saved)).toEqual([]);
    expect(similarPlayers('jose', saved).map((match) => match.id)).toEqual(['e']);
    // A short word that also starts an earlier saved word must not use it up.
    expect(similarPlayers('Jo John', [player('g', 'John Jones')]).map((match) => match.id)).toEqual(['g']);
  });

  it('stays fast for long names made of repeated words', () => {
    const typed = `${'a '.repeat(12)}b`;
    const saved = [player('h', `${'a '.repeat(12)}c`)];
    const started = performance.now();
    expect(similarPlayers(typed, saved)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(50);
  });

  it('waits for at least two letters before suggesting anyone', () => {
    expect(similarPlayers('b', saved)).toEqual([]);
    expect(similarPlayers('  ', saved)).toEqual([]);
  });

  it('groups saved players that share a name, ignoring order and case', () => {
    const groups = duplicateNameGroups([...saved, player('f', 'ana exampleton')]);
    const ids = groups.map((group) => group.map((entry) => entry.id).sort());
    expect(ids).toEqual([['c', 'f'], ['a', 'd']]);
  });
});
