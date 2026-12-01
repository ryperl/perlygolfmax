import { describe, expect, it } from 'vitest';
import { containsEmptiedGameConfiguration, containsGameRemovalState, containsOrphanedGameRecords }
  from './game-removal-negotiation';

const sixesId = '00000000-0000-4000-8000-000000000701';
const deletedId = '00000000-0000-4000-8000-000000000799';

/** One fictional card whose first hole carries the given score extras. */
function cards(extras: Record<string, unknown>) {
  return [{ playerId: 'a', holes: [{ number: 1, score: { kind: 'strokes', strokes: 4, ...extras } }] }];
}

function round(extras: Record<string, unknown>) {
  return { games: { configuration: { games: [{ id: sixesId, kind: 'sixes' }] } }, cards: cards(extras) };
}

describe('scorecard records left by a deleted game', () => {
  it('finds records of every kind whose game is no longer configured', () => {
    expect(containsOrphanedGameRecords(round({ sixes: [{ gameId: deletedId }] }))).toBe(true);
    expect(containsOrphanedGameRecords(round({ nassau: [{ gameId: deletedId }] }))).toBe(true);
    expect(containsOrphanedGameRecords(round({ dots: [{ gameId: deletedId }] }))).toBe(true);
    expect(containsOrphanedGameRecords(round({ wolf: [{ choice: { gameId: deletedId } }] }))).toBe(true);
    expect(containsOrphanedGameRecords(round({ churchy: { version: 3, gameId: deletedId } }))).toBe(true);
  });

  it('ignores configured games and legacy Churchie version 1 extras, which older browsers always skipped', () => {
    expect(containsOrphanedGameRecords(round({ sixes: [{ gameId: sixesId }] }))).toBe(false);
    expect(containsOrphanedGameRecords(round({ churchy: { gameId: deletedId } }))).toBe(false);
  });

  it('checks a plain games list (a server input) and rounds nested in a response, but not cards without games', () => {
    const input = { games: [{ id: sixesId, kind: 'sixes' }], cards: cards({ dots: [{ gameId: deletedId }] }) };
    expect(containsOrphanedGameRecords(input)).toBe(true);
    expect(containsOrphanedGameRecords({ version: 1, round: round({ dots: [{ gameId: deletedId }] }) })).toBe(true);
    expect(containsOrphanedGameRecords({ cards: cards({ dots: [{ gameId: deletedId }] }) })).toBe(false);
  });
});

describe('a round whose every game was deleted', () => {
  it('finds a saved empty configuration and changes that empty or rebuild a round', () => {
    expect(containsEmptiedGameConfiguration({ configuration: { games: [], etag: 'revision-2' } })).toBe(true);
    expect(containsEmptiedGameConfiguration({ change: { before: [{ id: sixesId }], after: [], expectedEtag: 'r' } }))
      .toBe(true);
    expect(containsEmptiedGameConfiguration({ before: [], after: [{ id: sixesId }], expectedEtag: 'r' })).toBe(true);
  });

  it('ignores a round that never had games and an ordinary first save', () => {
    expect(containsEmptiedGameConfiguration({ configuration: { games: [], etag: null } })).toBe(false);
    expect(containsEmptiedGameConfiguration({ before: [], after: [{ id: sixesId }], expectedEtag: null })).toBe(false);
    expect(containsGameRemovalState(round({}))).toBe(false);
  });
});
