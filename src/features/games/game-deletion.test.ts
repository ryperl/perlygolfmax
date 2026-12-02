import { describe, expect, it } from 'vitest';
import type { RoundGameDefinition } from '../../domain/games';
import { stablefordPoints } from '../../domain/stableford';
import { gamesAfterDeleting, linkedDotsGames } from './game-deletion';

const ids = ['00000000-0000-4000-8000-000000000200', '00000000-0000-4000-8000-000000000201',
  '00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000203'];
const points: RoundGameDefinition = { id: '00000000-0000-4000-8000-000000000701', name: 'Fictional Stableford',
  preset: 'standard', basis: 'gross', handicapAllowancePercent: 95, points: stablefordPoints('standard') };
const wolf: RoundGameDefinition = { id: '00000000-0000-4000-8000-000000000702', name: 'Fictional Wolf', kind: 'wolf',
  version: 2, basis: 'gross', groupNumber: 1, playerIds: ids, allowPig: false, stakeMinor: null };
const linked: RoundGameDefinition = { id: '00000000-0000-4000-8000-000000000703', name: 'Fictional linked Dots',
  kind: 'dots', version: 1, groupNumber: 1, playerIds: ids, mode: 'linked', linkedGameId: wolf.id, specials: [] };

describe('games after a deletion', () => {
  it('deletes the linked Dots game with its base game, keeping saved order', () => {
    expect(linkedDotsGames([points, wolf, linked], wolf)).toEqual([linked]);
    expect(gamesAfterDeleting([wolf, points, linked], wolf)).toEqual([points]);
  });

  it('deletes only the chosen game when nothing links to it, including a linked Dots game itself', () => {
    expect(gamesAfterDeleting([points, wolf, linked], points)).toEqual([wolf, linked]);
    expect(gamesAfterDeleting([points, wolf, linked], linked)).toEqual([points, wolf]);
  });
});
