import { describe, expect, it } from 'vitest';
import { fictionalRoundScores } from '../../client/scoring.test-support';
import { canManageGame, canManageRoundGames } from './game-permissions';
import type { NinesGameDefinition } from '../../domain/nines';
import type { WolfGameDefinition } from '../../domain/wolf';
import type { DotsGameDefinition } from '../../domain/dots';

describe('game management permissions', () => {
  it('admits only owners or explicitly capable public Quick rounds', () => {
    expect(canManageRoundGames(fictionalRoundScores)).toBe(true);
    for (const role of ['owner', 'public', 'player', 'viewer', 'tester'] as const) {
      const round = { ...fictionalRoundScores, quickRound: true as const,
        permissions: { role, writePlayerIds: [], canManageGames: true } };
      expect(canManageRoundGames(round)).toBe(role === 'owner' || role === 'public');
      expect(canManageRoundGames({ ...round, permissions: { ...round.permissions, canManageGames: false } })).toBe(false);
    }
    expect(canManageRoundGames({ ...fictionalRoundScores,
      permissions: { role: 'public', writePlayerIds: [], canManageGames: true } })).toBe(false);
  });

  it('offers Nines for editing before and after the first saved score, since its stake stays editable', () => {
    const nines: NinesGameDefinition = { id: '00000000-0000-4000-8000-000000001500', name: 'Fictional Nines',
      kind: 'nines', version: 1, basis: 'gross', groupNumber: 1,
      playerIds: fictionalRoundScores.cards.slice(0, 3).map((card) => card.playerId), stakeMinor: null };
    expect(canManageGame({ ...fictionalRoundScores, setupLocked: false }, nines)).toBe(true);
    expect(canManageGame({ ...fictionalRoundScores, setupLocked: true }, nines)).toBe(true);
  });

  it('keeps a scored money game with no stake of its own closed, like linked Dots or legacy Wolf', () => {
    const playerIds = fictionalRoundScores.cards.slice(0, 4).map((card) => card.playerId);
    const legacyWolf: WolfGameDefinition = { id: '00000000-0000-4000-8000-000000001501', name: 'Fictional Wolf',
      kind: 'wolf', version: 1, basis: 'net', groupNumber: 1, playerIds, allowPig: false };
    expect(canManageGame({ ...fictionalRoundScores, setupLocked: false }, legacyWolf)).toBe(true);
    expect(canManageGame({ ...fictionalRoundScores, setupLocked: true }, legacyWolf)).toBe(false);
  });

  it('opens scored linked Dots for its specials only when the API supports settings after scoring', () => {
    const playerIds = fictionalRoundScores.cards.slice(0, 4).map((card) => card.playerId);
    const linkedDots: DotsGameDefinition = { id: '00000000-0000-4000-8000-000000001502', name: 'Fictional linked Dots',
      kind: 'dots', version: 1, groupNumber: 1, playerIds, mode: 'linked', linkedGameId: '00000000-0000-4000-8000-000000001501',
      specials: [{ kind: 'birdie', units: 2 }] };
    const scored = { ...fictionalRoundScores, setupLocked: true, internalGamesSupported: true };
    expect(canManageGame(scored, linkedDots)).toBe(false);
    expect(canManageGame({ ...scored, scoredGameSettings: true }, linkedDots)).toBe(true);
  });
});
