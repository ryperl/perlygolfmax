import { describe, expect, it } from 'vitest';
import type { RoundGroup } from '../../domain/setup';
import { newGameDraft, setGameKind } from './game-draft';
import { hasStakeQuestion } from './stake-question';

const groups: readonly RoundGroup[] = [
  { number: 1, playerIds: ['fictional-a', 'fictional-b', 'fictional-c', 'fictional-d'] },
  { number: 2, playerIds: ['fictional-e'] },
];

describe('which games ask a stake', () => {
  it('asks money games for their stake and leaves purse games to the purse', () => {
    for (const kind of ['nassau', 'match-play', 'churchy', 'nines', 'sixes', 'wolf', 'dots'] as const) {
      expect(hasStakeQuestion(setGameKind(newGameDraft(true), kind, 4), groups)).toBe(true);
    }
    for (const kind of ['stableford', 'skins', 'ball-drop', 'stroke-play'] as const) {
      expect(hasStakeQuestion(setGameKind(newGameDraft(true), kind, 4), groups)).toBe(false);
    }
  });

  it('asks no stake of legacy Wolf, linked Dots or solo Dots', () => {
    expect(hasStakeQuestion({ ...setGameKind(newGameDraft(true), 'wolf', 4), wolfVersion: 1 }, groups)).toBe(false);
    const dots = setGameKind(newGameDraft(true), 'dots', 4);
    expect(hasStakeQuestion({ ...dots, dotsMode: 'linked' }, groups)).toBe(false);
    expect(hasStakeQuestion({ ...dots, groupNumber: 2 }, groups)).toBe(false);
    expect(hasStakeQuestion({ ...dots, groupNumber: 1 }, groups)).toBe(true);
  });
});
