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

describe('after-hole step', () => {
  it('keeps entry to one step when the group plays nothing called after the hole', () => {
    const { round } = dotsFixture();
    expect(afterHoleStep(withGames(round, []), firstGroup(round), false)).toBeNull();
  });

  it('gives every Dots golfer a specials tab in playing-group order', () => {
    const { round, ids } = dotsFixture();
    expect(afterHoleStep(round, firstGroup(round), false)).toEqual({ title: 'Specials', golferIds: ids });
  });

  it('ignores games saved for another group', () => {
    const { round, game } = dotsFixture();
    const elsewhere = withGames(round, [{ ...game, groupNumber: 2 }]);
    expect(afterHoleStep(elsewhere, firstGroup(round), false)).toBeNull();
  });

  it('opens a specials step with no golfer tabs for KP alone', () => {
    const { round } = dotsFixture();
    expect(afterHoleStep(withGames(round, []), firstGroup(round), true)).toEqual({ title: 'Specials', golferIds: [] });
  });

  it('names the step for game choices when the group plays only Nassau', () => {
    const f = matchGamesFixture();
    const round = f.round(undefined, [f.nassau]);
    expect(afterHoleStep(round, firstGroup(round), false)).toEqual({ title: 'Game choices', golferIds: [] });
  });

  it('includes Churchie golfers only while Churchie is enabled', () => {
    const f = churchieFixture();
    const enabled = f.round();
    expect(afterHoleStep(enabled, firstGroup(enabled), false)?.golferIds).toEqual(f.game.playerIds);
    const disabled = f.round(undefined, false);
    expect(afterHoleStep(disabled, firstGroup(disabled), false)).toBeNull();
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

  it('labels the tab count in words', () => {
    expect(specialsHeldLabel(0)).toBe('none yet');
    expect(specialsHeldLabel(1)).toBe('1 special');
    expect(specialsHeldLabel(3)).toBe('3 specials');
  });
});
