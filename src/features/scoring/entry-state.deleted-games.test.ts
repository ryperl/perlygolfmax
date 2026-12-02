import { describe, expect, it } from 'vitest';
import type { RoundGameDefinition } from '../../domain/games';
import type { NassauHoleRecord } from '../../domain/nassau';
import type { SixesHoleRecord } from '../../domain/sixes';
import { stablefordPoints } from '../../domain/stableford';
import type { HoleDraft } from './entry-state';
import { withoutDeletedGameRecords } from './entry-state';

const keptId = '00000000-0000-4000-8000-000000000701';
const deletedId = '00000000-0000-4000-8000-000000000799';
const saved: RoundGameDefinition = { id: keptId, name: 'Fictional Stableford', preset: 'standard', basis: 'gross',
  handicapAllowancePercent: 95, points: stablefordPoints('standard') };
const sixes = (gameId: string): SixesHoleRecord => ({ number: 1, gameId, gameEtag: 'games-v1',
  order: { playerIds: ['a', 'b', 'c', 'd'] } });
const nassau = (gameId: string): NassauHoleRecord => ({ number: 1, gameId, gameEtag: 'games-v1', outcomes: [], presses: [] });

/** A conflicted draft: typed strokes plus declarations staged before someone deleted a game. */
function draft(changes: Partial<HoleDraft>): HoleDraft {
  return { text: '5', baseEtag: 'card-v1', status: 'conflict', conflictAt: 1, rawEdited: true, ...changes };
}

describe('drafts after a game is deleted', () => {
  it('drops only the deleted game’s declarations and keeps the strokes and other games', () => {
    const result = withoutDeletedGameRecords(draft({ sixes: [sixes(deletedId), sixes(keptId)],
      nassau: [nassau(deletedId)], churchie: { gameId: deletedId, gameEtag: 'games-v1', paree: false, murphy: false,
        murphyPresses: 0, sandy: false, pully: false } }), [saved]);
    expect(result.dropped).toBe(true);
    expect(result.draft).toEqual(draft({ sixes: [sixes(keptId)] }));
  });

  it('returns the same draft when every declaration belongs to a saved game', () => {
    const unchanged = draft({ sixes: [sixes(keptId)] });
    expect(withoutDeletedGameRecords(unchanged, [saved])).toEqual({ draft: unchanged, dropped: false });
  });
});
