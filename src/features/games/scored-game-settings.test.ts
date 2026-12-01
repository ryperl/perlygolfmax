import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition } from '../../domain/dots';
import { allowedAfterScoring, identicalGameLists, lockedAfterScoringMessage, scoredChangeProblem, scoredSettingsSupported }
  from './scored-game-settings';

const dots: DotsGameDefinition = { id: '00000000-0000-4000-8000-000000039000', name: 'Fictional Dots', kind: 'dots', version: 1,
  groupNumber: 1, playerIds: ['00000000-0000-4000-8000-000000039001'], mode: 'individual', stakeMinor: null,
  specials: [{ kind: 'other', units: 1 }] };

describe('what a scored game may still change', () => {
  it('needs every round to advertise settings after scoring', () => {
    expect(scoredSettingsSupported({ scoredGameSettings: true }, { scoredGameSettings: true })).toBe(true);
    expect(scoredSettingsSupported({ scoredGameSettings: true }, {})).toBe(false);
  });

  it('allows specials only when the API supports it, and the stake either way', () => {
    const otherSpecials = { ...dots, specials: [{ kind: 'other' as const, units: 2 }] };
    expect(allowedAfterScoring(dots, otherSpecials, true)).toBe(true);
    expect(allowedAfterScoring(dots, otherSpecials, false)).toBe(false);
    expect(allowedAfterScoring(dots, { ...dots, stakeMinor: 50 }, false)).toBe(true);
  });

  it('never allows different golfers', () => {
    expect(allowedAfterScoring(dots, { ...dots, playerIds: ['00000000-0000-4000-8000-000000039002'] }, true)).toBe(false);
  });

  it('explains when a saved claim would conflict once its special is switched back on', () => {
    const golfer = dots.playerIds[0] ?? '';
    const record = { number: 1, gameId: dots.id, gameEtag: 'fictional-revision', contests: [],
      players: [{ playerId: golfer, counts: { dime: 1, 'super-dime': 1 }, calls: [] }] };
    const layout = [{ number: 1, par: 4, sourceId: 1, allocation: 1, length: 300 }];
    const round = { layout, groups: [{ number: 1, playerIds: dots.playerIds }], cards: [{ playerId: golfer, displayName: 'Fictional golfer',
      etag: 'fictional-card', updatedAt: null, holes: [{ number: 1, score: { kind: 'strokes' as const, strokes: 4, dots: [record] } }] }] };
    const superDimeOnly = { ...dots, specials: [{ kind: 'super-dime' as const, units: 1 }] };
    const both = { ...dots, specials: [{ kind: 'dime' as const, units: 1 }, { kind: 'super-dime' as const, units: 1 }] };
    expect(scoredChangeProblem(superDimeOnly, both, round)).toMatch(/would conflict/);
    expect(scoredChangeProblem(superDimeOnly, { ...superDimeOnly, stakeMinor: 50 }, round)).toBeNull();
  });

  it('confirms a saved Sweep-only change', () => {
    const manual = { ...dots, sweepRule: 'manual-v1' as const };
    expect(identicalGameLists([manual], [manual])).toBe(true);
    expect(identicalGameLists([dots], [manual])).toBe(false);
  });

  it('says what can still change', () => {
    expect(lockedAfterScoringMessage(true)).toMatch(/specials and handicap rules can still change/);
    expect(lockedAfterScoringMessage(false)).toMatch(/Only the money can change/);
  });
});
