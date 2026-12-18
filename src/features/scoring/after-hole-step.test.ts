import { describe, expect, it } from 'vitest';
import type { DotsHoleRecord } from '../../domain/dots';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import type { RoundGroup } from '../../domain/setup';
import { churchieFixture } from '../../domain/churchie.test-support';
import { churchieV3Fixture } from '../../domain/churchie-v3.test-support';
import { matchGamesFixture } from '../../domain/match-games.test-support';
import { dotsFixture } from '../dots/dots.test-support';
import { afterHoleStep, countedClaimHolders, dotsSpecialsHeld, golfersHoldingClaims, heldDotsSpecials, specialsHeldLabel } from './after-hole-step';
import { mixedTeeRound } from './tees.test-support';

/** The fixture round with only the given games saved. */
function withGames(round: RoundScores, games: readonly RoundGameDefinition[]): RoundScores {
  const configuration = round.games?.configuration;
  if (!configuration) throw new Error('Missing fictional game configuration.');
  return { ...round, games: { configuration: { ...configuration, games }, results: [] } };
}

/** The round with its Nassau results offering one manual press that starts on the given hole. */
function withPressOptionOnHole(round: RoundScores, startHole: number): RoundScores {
  const games = round.games;
  if (!games) throw new Error('Missing fictional games.');
  const option = { parentBetId: 'fictional-front', matchId: 'fictional-match', startHole,
    declaredAfterHole: startHole - 1, pressingSide: 'a' as const, proof: 'fictional-proof' };
  const results = games.results.map((result) => {
    if (!result.nassau) return result;
    return { ...result, nassau: { ...result.nassau, pressOptions: [option] } };
  });
  return { ...round, games: { ...games, results } };
}

function firstGroup(round: RoundScores): RoundGroup {
  const group = round.groups[0];
  if (!group) throw new Error('Missing fictional group.');
  return group;
}

function record(players: DotsHoleRecord['players'], contests: DotsHoleRecord['contests'] = []): DotsHoleRecord {
  return { number: 1, gameId: dotsFixture().game.id, gameEtag: 'fictional-game-revision', players, contests };
}

const anyHole = { number: 1, par: 4, kpEligible: false };
const kpHole = { number: 1, par: 3, kpEligible: true };

describe('after-hole step', () => {
  it('keeps entry to one step when the group plays nothing called after the hole', () => {
    const { round } = dotsFixture();
    expect(afterHoleStep(withGames(round, []), firstGroup(round), anyHole)).toBeNull();
  });

  it('gives every Dots golfer a specials tab in playing-group order', () => {
    const { round, ids } = dotsFixture();
    expect(afterHoleStep(round, firstGroup(round), anyHole)).toEqual({ title: 'Specials', golferIds: ids });
  });

  it('ignores games saved for another group', () => {
    const { round, game } = dotsFixture();
    const elsewhere = withGames(round, [{ ...game, groupNumber: 2 }]);
    expect(afterHoleStep(elsewhere, firstGroup(round), anyHole)).toBeNull();
  });

  it('opens a specials step with no golfer tabs for KP alone', () => {
    const { round } = dotsFixture();
    expect(afterHoleStep(withGames(round, []), firstGroup(round), kpHole)).toEqual({ title: 'Specials', golferIds: [] });
  });

  it('names the step for game choices when the group plays only Nassau', () => {
    const f = matchGamesFixture();
    const round = f.round(undefined, [f.nassau]);
    expect(afterHoleStep(round, firstGroup(round), anyHole)).toEqual({ title: 'Game choices', golferIds: [] });
  });

  it('marks a press offered only on the hole where a saved Nassau result lets one start', () => {
    const f = matchGamesFixture();
    const round = withPressOptionOnHole(f.round(f.cards, [f.nassau]), 5);
    expect(afterHoleStep(round, firstGroup(round), { ...anyHole, number: 5 })?.pressOffered).toBe(true);
    expect(afterHoleStep(round, firstGroup(round), { ...anyHole, number: 6 })?.pressOffered).not.toBe(true);
  });

  it('offers no press when the Nassau result is unavailable', () => {
    const f = matchGamesFixture();
    const round = withGames(f.round(f.cards, [f.nassau]), [f.nassau]);
    expect(afterHoleStep(round, firstGroup(round), anyHole)?.pressOffered).not.toBe(true);
  });

  it('includes Churchie golfers only while Churchie is enabled', () => {
    const f = churchieFixture();
    const enabled = f.round();
    expect(afterHoleStep(enabled, firstGroup(enabled), anyHole)?.golferIds).toEqual(f.game.playerIds);
    const disabled = f.round(undefined, false);
    expect(afterHoleStep(disabled, firstGroup(disabled), anyHole)).toBeNull();
  });

  it('counts each special, call and contest won, but not a second place', () => {
    const { ids } = dotsFixture();
    const [first, second] = ids;
    if (!first || !second) throw new Error('Missing fictional golfers.');
    const held = record([{ playerId: first, counts: { sandy: 2, dime: 0 }, calls: [
      { id: 'fictional-call', kind: 'paree', result: 'pending' },
    ] }], [{ kind: 'kp', status: 'awarded', winnerId: first, secondId: second }]);
    expect(dotsSpecialsHeld([held], first)).toBe(4);
    expect(dotsSpecialsHeld([held], second)).toBe(0);
  });

  it('counts staged specials over saved ones, and nothing for a group that also plays Churchie', () => {
    const { round, ids, game } = dotsFixture();
    const [first] = ids;
    if (!first) throw new Error('Missing fictional golfer.');
    const saved = [record([{ playerId: first, counts: { sandy: 1 }, calls: [] }])];
    const staged = [record([{ playerId: first, counts: { sandy: 3 }, calls: [] }])];
    expect(heldDotsSpecials(round, 1, first, undefined, saved)).toBe(1);
    expect(heldDotsSpecials(round, 1, first, staged, saved)).toBe(3);
    const churchie = { ...churchieFixture().game, playerIds: ids };
    const mixed = { ...withGames(round, [game, churchie]), churchyEnabled: true };
    expect(heldDotsSpecials(mixed, 1, first, staged, saved)).toBeUndefined();
  });

  it('keeps one step for Dots with nothing to enter by hand on this hole', () => {
    const { round, game } = dotsFixture();
    const noSpecials = withGames(round, [{ ...game, specials: [] }]);
    expect(afterHoleStep(noSpecials, firstGroup(round), anyHole)).toBeNull();
    const automaticOnly = withGames(round, [{ ...game, specials: [{ kind: 'birdie' as const, units: 1 }] }]);
    expect(afterHoleStep(automaticOnly, firstGroup(round), anyHole)).toBeNull();
  });

  it('offers a category contest only on the par it is played on', () => {
    const { round, game } = dotsFixture();
    const kpOnly = withGames(round, [{ ...game, specials: [{ kind: 'kp' as const, units: 1 }] }]);
    expect(afterHoleStep(kpOnly, firstGroup(round), anyHole)).toBeNull();
    // KP is a group choice below the tabs, so no golfer gets an empty tab for it.
    expect(afterHoleStep(kpOnly, firstGroup(round), { number: 1, par: 3, kpEligible: false }))
      .toEqual({ title: 'Specials', golferIds: [] });
  });

  it('gives no golfer a tab when the only specials are contests, unless a golfer holds a claim', () => {
    const { round, game, ids } = dotsFixture();
    const contests = withGames(round, [{ ...game, specials: [
      { kind: 'kp' as const, units: 1 }, { kind: 'long-drive' as const, units: 1 }, { kind: 'assassin' as const, units: 1 },
    ] }]);
    const par5 = { number: 1, par: 5, kpEligible: false };
    expect(afterHoleStep(contests, firstGroup(round), par5)).toEqual({ title: 'Specials', golferIds: [] });
    const [, second] = ids;
    if (!second) throw new Error('Missing fictional golfer.');
    const claimed = { ...par5, claimedBy: new Set([second]) };
    expect(afterHoleStep(contests, firstGroup(round), claimed)?.golferIds).toEqual([second]);
  });

  it('opens Gorilla only on a golfer\'s own par 5, from their personal tee', () => {
    const { round, game, ids } = dotsFixture();
    const gorillaOnly = withGames(round, [{ ...game, specials: [{ kind: 'gorilla' as const, units: 1 }] }]);
    expect(afterHoleStep(gorillaOnly, firstGroup(round), anyHole)).toBeNull();
    expect(afterHoleStep(gorillaOnly, firstGroup(round), { number: 1, par: 5, kpEligible: false })?.golferIds)
      .toEqual(ids);
    const [first] = ids;
    const personal = mixedTeeRound().playerTees?.[0];
    if (!first || !personal) throw new Error('Missing fictional golfer or tee.');
    // The first golfer plays a personal tee where every hole is a par 5; the hole itself is a par 4.
    const longTee = { ...gorillaOnly, playerTees: [{ ...personal, playerId: first }] };
    expect(afterHoleStep(longTee, firstGroup(round), anyHole)?.golferIds).toEqual([first]);
  });

  it('collects golfers holding a special or call, and nobody for empty claims', () => {
    const { ids } = dotsFixture();
    const [first, second, third] = ids;
    if (!first || !second || !third) throw new Error('Missing fictional golfers.');
    const holders = golfersHoldingClaims([
      record([{ playerId: first, counts: { sandy: 1 }, calls: [] }, { playerId: third, counts: { sandy: 0 }, calls: [] }]),
      undefined,
      record([{ playerId: second, counts: {}, calls: [{ id: 'fictional-call', kind: 'paree', result: 'pending' }] }]),
    ]);
    expect([...holders].sort()).toEqual([first, second].sort());
  });

  it('opens the specials step for Assassin qualifiers on par 3s and 5s only', () => {
    const { round, game } = dotsFixture();
    const assassinOnly = withGames(round, [{ ...game, specials: [{ kind: 'assassin' as const, units: 1 }] }]);
    expect(afterHoleStep(assassinOnly, firstGroup(round), anyHole)).toBeNull();
    expect(afterHoleStep(assassinOnly, firstGroup(round), { number: 1, par: 5, kpEligible: false })?.title).toBe('Specials');
  });

  it('leaves a switched-off special out of the tab count', () => {
    const { round, ids, game } = dotsFixture();
    const [first] = ids;
    if (!first) throw new Error('Missing fictional golfer.');
    const sandyOff = withGames(round, [{ ...game, specials: game.specials.filter((entry) => entry.kind !== 'sandy') }]);
    const saved = [record([{ playerId: first, counts: { sandy: 1 }, calls: [] }])];
    expect(heldDotsSpecials(sandyOff, 1, first, undefined, saved)).toBe(0);
  });

  it('keeps a tab only for counted claims in the group\'s current games', () => {
    const { round, game, ids } = dotsFixture();
    const [first, second] = ids;
    if (!first || !second) throw new Error('Missing fictional golfers.');
    const sandyOff = withGames(round, [{ ...game, specials: game.specials.filter((entry) => entry.kind !== 'sandy') }]);
    const sandy = record([{ playerId: first, counts: { sandy: 1 }, calls: [] }]);
    const deletedGame = { ...record([{ playerId: second, counts: { sandy: 1 }, calls: [] }]), gameId: 'fictional-deleted-game' };
    expect([...countedClaimHolders(round, 1, [sandy, deletedGame])]).toEqual([first]);
    // A switched-off claim stays saved, but the tab would have no control for it.
    expect(countedClaimHolders(sandyOff, 1, [sandy]).size).toBe(0);
    expect(countedClaimHolders(round, 2, [sandy]).size).toBe(0);
  });

  it('ignores Churchie v3 claims while Churchie is switched off', () => {
    const f = churchieV3Fixture(9, 1, 'tee');
    const [first] = f.ids;
    if (!first) throw new Error('Missing fictional golfer.');
    const claim: DotsHoleRecord = { number: 1, gameId: f.game.id, gameEtag: 'fictional-game-revision',
      players: [{ playerId: first, counts: { sandy: 1 }, calls: [] }], contests: [] };
    const enabled = { ...f.round(), churchyEnabled: true };
    expect([...countedClaimHolders(enabled, f.game.groupNumber, [claim])]).toEqual([first]);
    expect(countedClaimHolders({ ...enabled, churchyEnabled: false }, f.game.groupNumber, [claim]).size).toBe(0);
  });

  it('labels the tab count in words', () => {
    expect(specialsHeldLabel(0)).toBe('none yet');
    expect(specialsHeldLabel(1)).toBe('1 special');
    expect(specialsHeldLabel(3)).toBe('3 specials');
  });
});
