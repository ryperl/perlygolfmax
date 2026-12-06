import { describe, expect, it } from 'vitest';
import type { HoleScore, RoundScores } from '../../domain/scoring';
import { canToggleKpEntries, holeListLabel, unfinishedParThrees } from './kp-close-guard';
import { fictionalKpRound } from './kp.test-support';

/** Two fictional groups, splitting the KP round's golfers in half. Par 3s are holes 1–4. */
function twoGroupRound(): RoundScores {
  const source = fictionalKpRound();
  const ids = source.cards.map((card) => card.playerId);
  const half = Math.ceil(ids.length / 2);
  return { ...source, groups: [
    { number: 1, playerIds: ids.slice(0, half) },
    { number: 2, playerIds: ids.slice(half) },
  ] };
}

/** Saves the same score for one golfer on the given holes. */
function withSaved(round: RoundScores, playerId: string, holeNumbers: readonly number[], score: HoleScore): RoundScores {
  const cards = round.cards.map((card) => card.playerId !== playerId ? card : { ...card,
    holes: card.holes.map((hole) => holeNumbers.includes(hole.number) ? { ...hole, score } : hole) });
  return { ...round, cards };
}

function playerIn(round: RoundScores, groupNumber: number): string {
  const id = round.groups.find((group) => group.number === groupNumber)?.playerIds[0];
  if (!id) throw new Error('Missing fictional golfer');
  return id;
}

const four: HoleScore = { kind: 'strokes', strokes: 4 };

describe('unfinished par 3s', () => {
  it('lists every par 3 before anyone has scored', () => {
    expect(unfinishedParThrees(twoGroupRound())).toEqual([1, 2, 3, 4]);
  });
  it('keeps a par 3 unfinished until every group has a saved score there', () => {
    const round = withSaved(twoGroupRound(), playerIn(twoGroupRound(), 1), [1, 2, 3, 4], four);
    expect(unfinishedParThrees(round)).toEqual([1, 2, 3, 4]);
    const bothOnHoleOne = withSaved(round, playerIn(round, 2), [1], four);
    expect(unfinishedParThrees(bothOnHoleOne)).toEqual([2, 3, 4]);
  });
  it('counts one golfer\'s pickup or DNF as the group having played the hole', () => {
    let round = twoGroupRound();
    round = withSaved(round, playerIn(round, 1), [1, 2, 3, 4], { kind: 'picked-up' });
    round = withSaved(round, playerIn(round, 2), [1, 2, 3, 4], { kind: 'did-not-finish' });
    expect(unfinishedParThrees(round)).toEqual([]);
  });
  it('is empty when the saved layout has no par 3s', () => {
    const source = twoGroupRound();
    expect(unfinishedParThrees({ ...source, layout: source.layout.map((hole) => ({ ...hole, par: 4 })) })).toEqual([]);
  });
  it('ignores a group with no golfers', () => {
    let round = fictionalKpRound();
    round = withSaved(round, playerIn(round, 1), [1, 2, 3, 4], four);
    expect(unfinishedParThrees({ ...round, groups: [...round.groups, { number: 2, playerIds: [] }] })).toEqual([]);
  });
});

describe('who may close and reopen KP entries', () => {
  const publicLink = { role: 'public' as const, writePlayerIds: [], canManageGames: false };
  it('lets the organizer on an active event', () => {
    expect(canToggleKpEntries(fictionalKpRound())).toBe(true);
    expect(canToggleKpEntries({ ...fictionalKpRound(), eventStatus: 'archived' })).toBe(false);
  });
  it('lets a public link only when the API advertises the public toggle', () => {
    const round = { ...fictionalKpRound(), permissions: publicLink };
    expect(canToggleKpEntries(round)).toBe(false);
    expect(canToggleKpEntries({ ...round, kpPublicEntryToggle: true })).toBe(true);
  });
});

describe('hole list labels', () => {
  it('names one, two or several holes', () => {
    expect(holeListLabel([9])).toBe('Hole 9');
    expect(holeListLabel([9, 13])).toBe('Holes 9 and 13');
    expect(holeListLabel([9, 13, 16])).toBe('Holes 9, 13 and 16');
  });
});
