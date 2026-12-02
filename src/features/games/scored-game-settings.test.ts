import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition } from '../../domain/dots';
import type { NassauGameDefinition } from '../../domain/nassau';
import { allowedAfterScoring, identicalGameLists, lockedAfterScoringMessage, scoredChangeProblem, scoredEditSupport,
  scoredGamesHint, scoredSettingsSupported, withSavedSidesVersion } from './scored-game-settings';
import type { ScoredEditSupport } from './scored-game-settings';

/** What the API supports changing after scoring: the settings when `settings`, and the given orders and sides. */
function support(settings: boolean, extra: Partial<ScoredEditSupport> = {}): ScoredEditSupport {
  return { settings, sides: false, wolfOrder: false, sixesOrder: false, rotationOrder: false, ...extra };
}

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
    expect(allowedAfterScoring(dots, otherSpecials, support(true))).toBe(true);
    expect(allowedAfterScoring(dots, otherSpecials, support(false))).toBe(false);
    expect(allowedAfterScoring(dots, { ...dots, stakeMinor: 50 }, support(false))).toBe(true);
  });

  it('never allows different golfers', () => {
    expect(allowedAfterScoring(dots, { ...dots, playerIds: ['00000000-0000-4000-8000-000000039002'] }, support(true))).toBe(false);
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
    expect(lockedAfterScoringMessage(support(true))).toMatch(/specials and handicap rules can still change/);
    expect(lockedAfterScoringMessage(support(false))).toMatch(/Only the money can change/);
  });
});

const ids = ['00000000-0000-4000-8000-000000039101', '00000000-0000-4000-8000-000000039102'];
const nassau: NassauGameDefinition = { id: '00000000-0000-4000-8000-000000039100', name: 'Fictional Nassau', kind: 'nassau',
  version: 1, basis: 'gross', groupNumber: 1, variant: 'singles', automaticPresses: false,
  sides: ids.map((id, index) => ({ id: `00000000-0000-4000-8000-00000003911${String(index)}`, name: 'Side', playerIds: [id] })),
  stakes: { currency: 'USD', frontMinor: 100, backMinor: 100, overallMinor: 200 } };
const swapped = { ...nassau, sides: nassau.sides.map((side, index) => ({ ...side, playerIds: nassau.sides[1 - index]?.playerIds ?? [] })) };

describe('Nassau sides after scoring', () => {
  it('needs every round to advertise changed sides and orders', () => {
    expect(scoredEditSupport({ scoredGameSides: true }, { scoredGameSides: true }).sides).toBe(true);
    expect(scoredEditSupport({ scoredGameSides: true }, {}).sides).toBe(false);
    expect(scoredEditSupport({ scoredSixesOrder: true, scoredWolfOrder: true }))
      .toEqual({ settings: false, sides: false, wolfOrder: true, sixesOrder: true, rotationOrder: false });
  });

  it('allows new sides only when the API supports them', () => {
    expect(allowedAfterScoring(nassau, swapped, support(true, { sides: true }))).toBe(true);
    expect(allowedAfterScoring(nassau, swapped, support(true))).toBe(false);
    expect(allowedAfterScoring(nassau, { ...nassau, stakes: { ...nassau.stakes, frontMinor: 50 } }, support(true))).toBe(true);
  });

  it('stamps the sides version the API expects, and leaves other games alone', () => {
    expect(withSavedSidesVersion(nassau, swapped, true)).toEqual({ ...swapped, sidesVersion: 1 });
    expect(withSavedSidesVersion(nassau, swapped, false)).toEqual(swapped);
    expect(withSavedSidesVersion({ ...nassau, sidesVersion: 3 }, nassau, true)).toEqual({ ...nassau, sidesVersion: 3 });
    expect(withSavedSidesVersion(undefined, nassau, true)).toEqual(nassau);
    expect(withSavedSidesVersion(dots, dots, true)).toBe(dots);
  });

  it('lets the handicap rule change once the only press belongs to the earlier sides', () => {
    const press = { id: '00000000-0000-4000-8000-000000039120', parentBetId: `${nassau.id}:match:0:1:front`,
      matchId: `${nassau.id}:match:0:1`, startHole: 3, declaredAfterHole: 2, pressingSide: 'b' as const, proof: 'nassau-v1:[]' };
    const record = { number: 3, gameId: nassau.id, gameEtag: 'fictional-revision', outcomes: [], presses: [press] };
    const round = { layout: [], groups: [{ number: 1, playerIds: ids }], cards: [{ playerId: ids[0] ?? '', displayName: 'Fictional golfer',
      etag: 'fictional-card', updatedAt: null, holes: [{ number: 3, score: { kind: 'strokes' as const, strokes: 4, nassau: [record] } }] }] };
    const net = { basis: 'net' as const, handicapRule: 'full-course-v1' as const };
    expect(scoredChangeProblem(nassau, { ...nassau, ...net }, round)).toMatch(/manual press/);
    expect(scoredChangeProblem(nassau, { ...swapped, ...net, sidesVersion: 1 }, round)).toBeNull();
  });

  it('says what can still change', () => {
    expect(lockedAfterScoringMessage(support(true, { sides: true }))).toMatch(/Nassau and Match Play sides, stakes, specials and handicap rules can still change/);
    expect(lockedAfterScoringMessage(support(true, { wolfOrder: true }))).toMatch(/The earned Wolf order, stakes, specials and handicap rules can still change/);
    expect(scoredGamesHint({ scoredGameSettings: true, scoredGameSides: true })).toMatch(/Nassau and Match Play sides/);
    expect(scoredGamesHint({ scoredGameSettings: true })).toMatch(/Golfers, sides and order are locked/);
    expect(scoredGamesHint({})).toMatch(/stakes can still change/);
  });
});
