import { describe, expect, it } from 'vitest';
import { containsUncountedSpecialClaim } from './game-settings-negotiation.js';
import type { DotsGameDefinition } from '../domain/dots.js';
import type { ChurchieGameDefinitionV2 } from '../domain/churchie.js';

const golfers = [
  '00000000-0000-4000-8000-000000036001', '00000000-0000-4000-8000-000000036002',
  '00000000-0000-4000-8000-000000036003', '00000000-0000-4000-8000-000000036004',
];
const dotsId = '00000000-0000-4000-8000-000000036100';
const churchieId = '00000000-0000-4000-8000-000000036200';
const revision = '"fictional-revision"';

function dots(kinds: readonly ('sandy' | 'other')[]): DotsGameDefinition {
  return { id: dotsId, name: 'Fictional Dots', kind: 'dots', version: 1, groupNumber: 1, playerIds: golfers,
    mode: 'individual', stakeMinor: 100, specials: kinds.map((kind) => ({ kind, units: 1 })) };
}

function churchie(enabledSpecials: ChurchieGameDefinitionV2['enabledSpecials']): ChurchieGameDefinitionV2 {
  return { id: churchieId, name: 'Churchie', kind: 'churchy', version: 2, basis: 'net', currency: 'USD', groupNumber: 2,
    playerIds: golfers, amountPerDotMinor: 100, enabledSpecials };
}

/** A round read with one hole score claiming a Dots Sandy and a Churchie Sticky. */
function roundWith(games: readonly unknown[]) {
  const score = { kind: 'strokes', strokes: 4,
    dots: [{ number: 1, gameId: dotsId, gameEtag: revision, contests: [],
      players: [{ playerId: golfers[0], counts: { sandy: 1 }, calls: [] }] }],
    churchy: { version: 2, gameId: churchieId, gameEtag: revision, paree: false, murphy: false, murphyPresses: 0,
      pully: false, sandyCount: 0, sticky: true, otherDots: 0 } };
  return { games: { configuration: { games } }, cards: [{ playerId: golfers[0], holes: [{ number: 1, score }] }] };
}

describe('saved claims for switched-off specials', () => {
  it('finds nothing while every claimed special is still on', () => {
    expect(containsUncountedSpecialClaim(roundWith([dots(['sandy']), churchie(['sticky'])]))).toBe(false);
  });

  it('finds a Dots claim for a switched-off special', () => {
    expect(containsUncountedSpecialClaim(roundWith([dots(['other']), churchie(['sticky'])]))).toBe(true);
  });

  it('finds a Churchie version 2 claim for a switched-off special', () => {
    expect(containsUncountedSpecialClaim(roundWith([dots(['sandy']), churchie([])]))).toBe(true);
  });

  it('checks every definition seen, so a historical receipt cannot hide the current one', () => {
    const replay = { change: { before: [dots(['sandy'])], after: [dots(['other'])] }, round: roundWith([dots(['sandy'])]) };
    expect(containsUncountedSpecialClaim(replay)).toBe(true);
  });

  it('finds Dime with Super Dime even without the game, since older clients reject that record outright', () => {
    const record = { number: 1, gameId: dotsId, gameEtag: revision, contests: [],
      players: [{ playerId: golfers[0], counts: { dime: 1, 'super-dime': 1 }, calls: [] }] };
    expect(containsUncountedSpecialClaim({ changes: [{ after: { kind: 'strokes', strokes: 4, dots: [record] } }] })).toBe(true);
  });

  it('ignores claims without their game alongside, since an older client has nothing to recount', () => {
    const { cards } = roundWith([]);
    expect(containsUncountedSpecialClaim({ cards })).toBe(false);
  });
});
