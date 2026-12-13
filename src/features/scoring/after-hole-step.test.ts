import { describe, expect, it } from 'vitest';
import type { DotsHoleRecord } from '../../domain/dots';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import type { RoundGroup } from '../../domain/setup';
import { churchieFixture } from '../../domain/churchie.test-support';
import { matchGamesFixture } from '../../domain/match-games.test-support';
import { dotsFixture } from '../dots/dots.test-support';
import { afterHoleStep, dotsSpecialsHeld, heldDotsSpecials, specialsHeldLabel } from './after-hole-step';

/** The fixture round with only the given games saved. */
function withGames(round: RoundScores, games: readonly RoundGameDefinition[]): RoundScores {
  const configuration = round.games?.configuration;
  if (!configuration) throw new Error('Missing fictional game configuration.');
  return { ...round, games: { configuration: { ...configuration, games }, results: [] } };
}

function firstGroup(round: RoundScores): RoundGroup {
  const group = round.groups[0];
  if (!group) throw new Error('Missing fictional group.');
  return group;
}

function record(players: DotsHoleRecord['players'], contests: DotsHoleRecord['contests'] = []): DotsHoleRecord {
  return { number: 1, gameId: dotsFixture().game.id, gameEtag: 'fictional-game-revision', players, contests };
}

const anyHole = { par: 4, kpEligible: false };
const kpHole = { par: 3, kpEligible: true };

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

  it('includes Churchie golfers only while Churchie is enabled', () => {
    const f = churchieFixture();
    const enabled = f.round();
    expect(afterHoleStep(enabled, firstGroup(enabled), anyHole)?.golferIds).toEqual(f.game.playerIds);
    const disabled = f.round(undefined, false);
    expect(afterHoleStep(disabled, firstGroup(disabled), anyHole)).toBeNull();
  });

  it('keeps a legacy Churchie tab for Other dots with every named special off', () => {
    const f = churchieFixture();
    const round = f.round();
    const noNamed = { ...withGames(round, [{ ...f.game, version: 2 as const, enabledSpecials: [] }]), churchyEnabled: true };
    expect(afterHoleStep(noNamed, firstGroup(round), kpHole)?.golferIds).toEqual(f.game.playerIds);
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
    const { round, game, ids } = dotsFixture();
    const kpOnly = withGames(round, [{ ...game, specials: [{ kind: 'kp' as const, units: 1 }] }]);
    expect(afterHoleStep(kpOnly, firstGroup(round), anyHole)).toBeNull();
    expect(afterHoleStep(kpOnly, firstGroup(round), { par: 3, kpEligible: false })?.golferIds).toEqual(ids);
  });

  it('opens the specials step for Assassin qualifiers on par 3s and 5s only', () => {
    const { round, game } = dotsFixture();
    const assassinOnly = withGames(round, [{ ...game, specials: [{ kind: 'assassin' as const, units: 1 }] }]);
    expect(afterHoleStep(assassinOnly, firstGroup(round), anyHole)).toBeNull();
    expect(afterHoleStep(assassinOnly, firstGroup(round), { par: 5, kpEligible: false })?.title).toBe('Specials');
  });

  it('leaves a switched-off special out of the tab count', () => {
    const { round, ids, game } = dotsFixture();
    const [first] = ids;
    if (!first) throw new Error('Missing fictional golfer.');
    const sandyOff = withGames(round, [{ ...game, specials: game.specials.filter((entry) => entry.kind !== 'sandy') }]);
    const saved = [record([{ playerId: first, counts: { sandy: 1 }, calls: [] }])];
    expect(heldDotsSpecials(sandyOff, 1, first, undefined, saved)).toBe(0);
  });

  it('labels the tab count in words', () => {
    expect(specialsHeldLabel(0)).toBe('none yet');
    expect(specialsHeldLabel(1)).toBe('1 special');
    expect(specialsHeldLabel(3)).toBe('3 specials');
  });
});
