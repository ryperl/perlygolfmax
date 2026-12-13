import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition } from '../../domain/dots';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { churchieFixture } from '../../domain/churchie.test-support';
import { churchieV3Fixture } from '../../domain/churchie-v3.test-support';
import { dotsFixture } from '../dots/dots.test-support';
import { holeSides } from './hole-sides';

function withGames(round: RoundScores, games: readonly RoundGameDefinition[]): RoundScores {
  const configuration = round.games?.configuration;
  if (!configuration) throw new Error('Missing fictional game configuration.');
  return { ...round, games: { configuration: { ...configuration, games }, results: [] } };
}

function four(ids: readonly string[]): [string, string, string, string] {
  const [a, b, c, d] = ids;
  if (!a || !b || !c || !d) throw new Error('The fixture needs four fictional golfers.');
  return [a, b, c, d];
}

describe('hole sides for the specials header', () => {
  it('pairs fixed-partner Dots as saved, on every hole', () => {
    const { round, game, ids } = dotsFixture();
    const [a, b, c, d] = four(ids);
    const fixed: DotsGameDefinition = { ...game, mode: 'fixed', partnerIds: [a, c, b, d] };
    expect(holeSides(withGames(round, [fixed]), 1, 5)).toEqual([[a, c], [b, d]]);
  });

  it('says nothing for individual Dots or for another group’s game', () => {
    const { round, game } = dotsFixture();
    expect(holeSides(round, 1, 1)).toBeNull();
    expect(holeSides(withGames(round, [{ ...game, groupNumber: 2 }]), 1, 1)).toBeNull();
  });

  it('keeps a partnered game’s sides when the group also plays individual Dots', () => {
    const { round, game, ids } = dotsFixture();
    const [a, b, c, d] = four(ids);
    const fixed: DotsGameDefinition = { ...game, id: `${game.id.slice(0, -1)}9`, mode: 'fixed', partnerIds: [a, b, c, d] };
    expect(holeSides(withGames(round, [game, fixed]), 1, 1)).toEqual([[a, b], [c, d]]);
  });

  it('waits for rotating Dots’ partner order, then shows the staged order’s teams', () => {
    const { round, game, ids } = dotsFixture();
    const [a, b, c, d] = four(ids);
    const rotating: DotsGameDefinition = { ...game, version: 2, mode: 'rotating', rotationHoles: 3 };
    const rotatingRound = withGames(round, [rotating]);
    expect(holeSides(rotatingRound, 1, 1)).toBeNull();
    const staged = { number: 1, gameId: game.id, gameEtag: 'fictional-game-revision', players: [], contests: [],
      rotation: { playerIds: [a, b, c, d] } };
    // Version 2 always uses the tee flip: 12/34 first.
    expect(holeSides(rotatingRound, 1, 1, { dots: [staged] })).toEqual([[a, b], [c, d]]);
  });

  it('follows Churchie v3’s saved approach order through its three-hole blocks', () => {
    const f = churchieV3Fixture(18);
    const [a, b, c, d] = four(f.ids);
    expect(holeSides(f.round(), 1, 1)).toEqual([[a, d], [b, c]]);
    expect(holeSides(f.round(), 1, 4)).toEqual([[a, c], [b, d]]);
  });

  it('pairs tee-order Churchie from the saved order, and not at all while Churchie is switched off', () => {
    const f = churchieFixture();
    const [a, b, c, d] = four(f.game.playerIds);
    // Tee order pairs P1 with P4 against P2 with P3 on the first hole.
    expect(holeSides(f.round(), 1, 1)).toEqual([[a, d], [b, c]]);
    expect(holeSides(f.round(f.cards, false), 1, 1)).toBeNull();
  });

  it('shows nothing when two games pair the group differently', () => {
    const { round, game, ids } = dotsFixture();
    const [a, b, c, d] = four(ids);
    const first: DotsGameDefinition = { ...game, mode: 'fixed', partnerIds: [a, b, c, d] };
    const second: DotsGameDefinition = { ...game, id: `${game.id.slice(0, -1)}9`, mode: 'fixed', partnerIds: [a, c, b, d] };
    const same: DotsGameDefinition = { ...second, partnerIds: [d, c, b, a] };
    expect(holeSides(withGames(round, [first, second]), 1, 1)).toBeNull();
    expect(holeSides(withGames(round, [first, same]), 1, 1)).toEqual([[a, b], [c, d]]);
  });
});
