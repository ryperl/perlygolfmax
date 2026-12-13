import { describe, expect, it } from 'vitest';
import type { HoleScore, RoundScores } from '../../domain/scoring';
import { groupHasUnplayedHole, resumedView } from './resume-view';

const layout = [1, 2, 3].map((number) => ({ number, sourceId: number, length: 300, par: 4, allocation: number }));
function cards(scores: Readonly<Record<string, readonly HoleScore[]>>): Pick<RoundScores, 'cards' | 'layout'> {
  return { layout, cards: Object.entries(scores).map(([playerId, holes]) => ({
    playerId, displayName: `Fictional ${playerId}`, etag: null, updatedAt: null,
    holes: holes.map((score, index) => ({ number: index + 1, score })),
  })) };
}
const strokes: HoleScore = { kind: 'strokes', strokes: 4 };
const unplayed: HoleScore = { kind: 'unplayed' };

describe('groupHasUnplayedHole', () => {
  it('is true while any golfer in the group has an unplayed hole', () => {
    const round = cards({ a: [strokes, strokes, strokes], b: [strokes, unplayed, strokes] });
    expect(groupHasUnplayedHole(round, { playerIds: ['a', 'b'] })).toBe(true);
  });

  it('treats pickups and DNF as finished holes', () => {
    const pickup: HoleScore = { kind: 'picked-up', reportedStrokes: 7 };
    const dnf: HoleScore = { kind: 'did-not-finish' };
    const round = cards({ a: [strokes, pickup, dnf] });
    expect(groupHasUnplayedHole(round, { playerIds: ['a'] })).toBe(false);
  });

  it('counts a hole missing from the card as unplayed and ignores golfers outside the group', () => {
    const round = cards({ a: [strokes, strokes], b: [unplayed, unplayed, unplayed] });
    expect(groupHasUnplayedHole(round, { playerIds: ['a'] })).toBe(true);
    expect(groupHasUnplayedHole(cards({ a: [strokes, strokes, strokes], b: [unplayed] }), { playerIds: ['a'] })).toBe(false);
  });
});

describe('resumedView', () => {
  it('opens Score for an unfinished group the golfer can score', () => {
    expect(resumedView('cards', true, true)).toBe('entry');
    expect(resumedView('leaderboard', true, true)).toBe('entry');
  });

  it('keeps the last tab when the group is finished or read-only', () => {
    expect(resumedView('cards', true, false)).toBe('cards');
    expect(resumedView('games', false, true)).toBe('games');
  });
});
