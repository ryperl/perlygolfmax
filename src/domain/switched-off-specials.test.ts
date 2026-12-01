import { describe, expect, it } from 'vitest';
import { calculateDots, countedDotsRecord, dotsRecordsMatchGame, dotsSpecialCatalog, hasUncountedDotsClaims, keepsUncountedDotsClaims,
  reenabledClaimsConflict }
  from './dots.js';
import { isDotsHoleRecord } from '../contracts/dots.js';
import type { DotsGameDefinition, DotsHoleRecord, DotsSpecialKind } from './dots.js';
import type { DotRoundInput } from './dot-context.js';
import { countedChurchieSpecials, hasUncountedChurchieClaims, keepsUncountedChurchieClaims } from './churchie.js';
import type { ChurchieGameDefinitionV2, ChurchieGameDefinitionV3, ChurchieSpecialsV3 } from './churchie.js';
import { churchieV2Fixture } from './churchie-v2.test-support.js';
import { churchieV3Fixture } from './churchie-v3.test-support.js';
import { strokeGameCards } from './stroke-games.test-support.js';
import { calculateGameResults } from './stableford.js';

const golfers = ['A', 'B', 'C', 'D'];

function dotsGame(kinds: readonly DotsSpecialKind[]): DotsGameDefinition {
  return { id: 'dots-A', name: 'Fictional Dots', kind: 'dots', version: 1, groupNumber: 1, playerIds: golfers,
    mode: 'individual', stakeMinor: null,
    specials: kinds.map((kind) => ({ kind, units: dotsSpecialCatalog.find((entry) => entry.kind === kind)?.defaultUnits ?? 1 })) };
}

/** One par 4 where every golfer made par: Sandy qualifies, and Other needs no score. */
function parRound(): DotRoundInput {
  const layout = [{ number: 1, par: 4, sourceId: 1, allocation: 1, length: 300 }];
  return { layout, groups: [{ number: 1, playerIds: golfers }],
    cards: golfers.map((playerId) => ({ playerId, displayName: playerId, etag: null, updatedAt: null,
      holes: [{ number: 1, score: { kind: 'strokes' as const, strokes: 4 } }] })) };
}

/** Golfer A claimed a Sandy and two Other dots on hole 1. */
const claims: DotsHoleRecord = { number: 1, gameId: 'dots-A', gameEtag: 'revision-A', contests: [],
  players: [{ playerId: 'A', counts: { sandy: 1, other: 2 }, calls: [] }] };

const totals = (game: DotsGameDefinition) => calculateDots(game, parRound(), [claims]).players.map((player) => player.totalPoints);

describe('a Dots special switched off after scoring', () => {
  it('stops counting on every played hole, and counts again when switched back on', () => {
    const both = dotsGame(['sandy', 'other']);
    const otherOnly = dotsGame(['other']);
    expect(totals(both)).toEqual([3, 0, 0, 0]);
    // Before Phase 3 the saved Sandy made the whole game unavailable; now it is simply not counted.
    const switchedOff = calculateDots(otherOnly, parRound(), [claims]);
    expect(switchedOff.issues).toEqual([]);
    expect(switchedOff.players.map((player) => player.totalPoints)).toEqual([2, 0, 0, 0]);
    expect(totals(both)).toEqual([3, 0, 0, 0]);
  });

  it('keeps the saved record whole and only leaves the switched-off parts out of the count', () => {
    const otherOnly = dotsGame(['other']);
    expect(hasUncountedDotsClaims(claims, otherOnly)).toBe(true);
    expect(countedDotsRecord(claims, otherOnly).players[0]?.counts).toEqual({ other: 2 });
    expect(claims.players[0]?.counts).toEqual({ sandy: 1, other: 2 });
    expect(countedDotsRecord(claims, dotsGame(['sandy', 'other']))).toBe(claims);
  });

  it('leaves out a zero count, a call and a contest for a switched-off special too', () => {
    const record: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: { hogan: 0 },
      calls: [{ id: 'fictional-call', kind: 'paree', result: 'success' }] }],
    contests: [{ kind: 'kp', status: 'no-qualifier' }] };
    const counted = countedDotsRecord(record, dotsGame(['other']));
    expect(counted.players[0]).toEqual({ playerId: 'A', counts: {}, calls: [] });
    expect(counted.contests).toEqual([]);
    // Assassin needs the KP winner, so a KP contest still counts while Assassin is on.
    expect(countedDotsRecord(record, dotsGame(['assassin'])).contests).toEqual(record.contests);
  });

  it('lets a write keep or clear switched-off claims, but never add or change them', () => {
    const otherOnly = dotsGame(['other']);
    const cleared: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: { other: 1 }, calls: [] }] };
    const added: DotsHoleRecord = { ...claims, players: [{ playerId: 'B', counts: { sandy: 1 }, calls: [] }] };
    const changed: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: { sandy: 2, other: 2 }, calls: [] }] };
    expect(keepsUncountedDotsClaims(claims, claims, otherOnly)).toBe(true);
    expect(keepsUncountedDotsClaims(cleared, claims, otherOnly)).toBe(true);
    expect(keepsUncountedDotsClaims(added, claims, otherOnly)).toBe(false);
    expect(keepsUncountedDotsClaims(changed, claims, otherOnly)).toBe(false);
    expect(keepsUncountedDotsClaims(claims, undefined, otherOnly)).toBe(false);
  });

  it('lets each switched-off claim be cleared on its own', () => {
    const otherOnly = dotsGame(['other']);
    const call = { id: 'fictional-call', kind: 'paree' as const, result: 'success' as const };
    const saved: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: { hogan: 1, dime: 1 }, calls: [call] }] };
    const hoganCleared: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: { dime: 1 }, calls: [call] }] };
    const callCleared: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: { hogan: 1, dime: 1 }, calls: [] }] };
    expect(keepsUncountedDotsClaims(hoganCleared, saved, otherOnly)).toBe(true);
    expect(keepsUncountedDotsClaims(callCleared, saved, otherOnly)).toBe(true);
  });

  it('notices when switching a special back on would restore a conflicting claim', () => {
    const saved: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: { hogan: 1, seve: 1 }, calls: [] }] };
    expect(reenabledClaimsConflict([saved], dotsGame(['seve']), dotsGame(['seve', 'hogan']), parRound())).toBe(true);
    expect(reenabledClaimsConflict([saved], dotsGame(['seve']), dotsGame(['seve', 'other']), parRound())).toBe(false);
  });

  it('also notices a restored category win or failed call that conflicts on the same hole', () => {
    // A par 3, so KP is a category hole; golfer A won KP and also claimed Seve.
    const parThree: DotRoundInput = { ...parRound(), layout: [{ number: 1, par: 3, sourceId: 1, allocation: 1, length: 150 }] };
    const kpAndSeve: DotsHoleRecord = { ...claims, contests: [{ kind: 'kp', status: 'awarded', winnerId: 'A' }],
      players: [{ playerId: 'A', counts: { seve: 1 }, calls: [] }] };
    expect(reenabledClaimsConflict([kpAndSeve], dotsGame(['seve']), dotsGame(['seve', 'kp']), parThree)).toBe(true);
    // A failed Murphy rules out a Dime on the same hole.
    const failedMurphy: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: { dime: 1 },
      calls: [{ id: 'fictional-murphy', kind: 'murphy', result: 'failure' }] }] };
    expect(reenabledClaimsConflict([failedMurphy], dotsGame(['dime']), dotsGame(['dime', 'murphy']), parRound())).toBe(true);
  });

  it('notices a restored failed call next to an automatic award', () => {
    // Golfer A made birdie, which Birdie awards automatically, but a saved Paree call failed on the same hole.
    const birdieRound: DotRoundInput = { ...parRound(), cards: parRound().cards.map((card) => card.playerId === 'A'
      ? { ...card, holes: [{ number: 1, score: { kind: 'strokes' as const, strokes: 3 } }] } : card) };
    const failedParee: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: {},
      calls: [{ id: 'fictional-paree', kind: 'paree', result: 'failure' }] }] };
    expect(reenabledClaimsConflict([failedParee], dotsGame(['birdie']), dotsGame(['birdie', 'paree']), birdieRound)).toBe(true);
    expect(reenabledClaimsConflict([failedParee], dotsGame(['birdie', 'paree']), dotsGame(['birdie', 'paree']), birdieRound)).toBe(false);
  });

  it('sees automatic awards on the starting hole of a tee-order Churchie game too', () => {
    const f = churchieV3Fixture(18, 1, 'tee');
    const golfer = f.ids[0] ?? '';
    const par = f.snapshot.teeProfile.holes.find((hole) => hole.number === 1)?.par ?? 4;
    // The starting hole holds the group's saved record: a failed Paree for a golfer who then made birdie.
    const record: ChurchieSpecialsV3 = { ...f.declaration(1), players: [{ playerId: golfer, counts: {},
      calls: [{ id: 'fictional-paree', kind: 'paree', result: 'failure' }] }] };
    const cards = f.cards.map((card) => card.playerId === golfer ? { ...card, holes: card.holes.map((hole) =>
      hole.number === 1 ? { ...hole, score: { kind: 'strokes' as const, strokes: par - 1, churchy: record } } : hole) } : card);
    const round: DotRoundInput = { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups, cards };
    const withoutBirdie = { ...f.game, specials: f.game.specials.filter((special) => special.kind !== 'birdie') };
    expect(reenabledClaimsConflict([record], withoutBirdie, f.game, round)).toBe(true);
  });

  it('refuses Dime with Super Dime only when both are counted', () => {
    const both: DotsHoleRecord = { ...claims, players: [{ playerId: 'A', counts: { dime: 1, 'super-dime': 1 }, calls: [] }] };
    const fictionalUuid = '00000000-0000-4000-8000-000000039900';
    expect(isDotsHoleRecord({ ...both, gameId: fictionalUuid, players: [{ ...both.players[0], playerId: fictionalUuid }] })).toBe(true);
    expect(dotsRecordsMatchGame([both], dotsGame(['dime', 'super-dime']), parRound())).toBe(false);
    expect(dotsRecordsMatchGame([countedDotsRecord(both, dotsGame(['super-dime']))], dotsGame(['super-dime']), parRound())).toBe(true);
  });
});

describe('a Churchie special switched off after scoring', () => {
  it('stops counting a version 2 claim on played holes, and counts it again when switched back on', () => {
    const f = churchieV2Fixture();
    const cards = strokeGameCards(f.cards, 1, [{ kind: 'strokes', strokes: 4, churchy: { ...f.extras, sticky: true, otherDots: 1 } }]);
    const withoutSticky: ChurchieGameDefinitionV2 = { ...f.game, enabledSpecials: f.game.enabledSpecials.filter((key) => key !== 'sticky') };
    const points = (game: ChurchieGameDefinitionV2) =>
      calculateGameResults([game], f.snapshot, cards)[0]?.players.map((player) => player.totalPoints);
    const switchedOff = calculateGameResults([withoutSticky], f.snapshot, cards)[0];
    expect(switchedOff?.players.every((player) => player.status !== 'unavailable')).toBe(true);
    const [withSticky, stickyOff] = [points(f.game), points(withoutSticky)];
    // Sticky is one dot for golfer A and their partner, so both drop by one; the Other dot still counts.
    expect(stickyOff?.[0]).toBe((withSticky?.[0] ?? 0) - 1);
    expect(stickyOff?.[1]).toBe((withSticky?.[1] ?? 0) - 1);
    expect(stickyOff?.[0]).toBeGreaterThan(0);
  });

  it('leaves out only the switched-off version 2 flags, and keeps or clears them on a write', () => {
    const f = churchieV2Fixture();
    const saved = { ...f.extras, murphy: true, murphyPresses: 1 as const, sticky: true };
    const noMurphy: ChurchieGameDefinitionV2 = { ...f.game, enabledSpecials: ['sticky'] };
    expect(hasUncountedChurchieClaims(saved, noMurphy)).toBe(true);
    expect(countedChurchieSpecials(saved, noMurphy)).toMatchObject({ murphy: false, murphyPresses: 0, sticky: true });
    expect(countedChurchieSpecials(saved, f.game)).toBe(saved);
    expect(keepsUncountedChurchieClaims(saved, saved, noMurphy)).toBe(true);
    expect(keepsUncountedChurchieClaims({ ...saved, murphy: false, murphyPresses: 0 }, saved, noMurphy)).toBe(true);
    expect(keepsUncountedChurchieClaims({ ...saved, murphyPresses: 2 }, saved, noMurphy)).toBe(false);
    expect(keepsUncountedChurchieClaims({ ...f.extras, paree: true }, f.extras, { ...f.game, enabledSpecials: [] })).toBe(false);
  });

  it('treats a version 3 record like Dots', () => {
    const f = churchieV2Fixture();
    const { enabledSpecials, ...common } = f.game;
    expect(enabledSpecials.length).toBeGreaterThan(0);
    const game: ChurchieGameDefinitionV3 = { ...common, version: 3, orderMode: 'tee', specials: [{ kind: 'other', units: 1 }] };
    const record: ChurchieSpecialsV3 = { version: 3, number: 1, gameId: game.id, gameEtag: 'revision-A', contests: [],
      players: [{ playerId: game.playerIds[0] ?? '', counts: { sandy: 1, other: 1 }, calls: [] }] };
    expect(countedChurchieSpecials(record, game).players[0]?.counts).toEqual({ other: 1 });
    expect(keepsUncountedChurchieClaims(record, record, game)).toBe(true);
    expect(keepsUncountedChurchieClaims(record, undefined, game)).toBe(false);
  });
});
