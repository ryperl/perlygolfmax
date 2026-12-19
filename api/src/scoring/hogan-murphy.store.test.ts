import { describe, expect, it } from 'vitest';
import { hoganMurphyClientUpdateCode } from '../../../src/contracts/hogan-murphy-negotiation.js';
import { isRoundScores } from '../../../src/contracts/scoring.js';
import type { ChurchieGameDefinitionV3 } from '../../../src/domain/churchie.js';
import type { DotsGameDefinition } from '../../../src/domain/dots.js';
import type { HoleScore, RoundScores } from '../../../src/domain/scoring.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { publicFixture } from '../public-access/test-support.js';
import { runWithHoganMurphySupport } from '../game-negotiation.js';

type GameKind = 'rotating Dots' | 'Churchie';

function cardEtag(round: RoundScores, playerId: string): string | null {
  return round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
}

/** A foursome's game whose first hole can hold a Hogan, a Dime and a called Murphy. */
async function fixture(kind: GameKind) {
  const f = await publicFixture();
  const playerIds = f.input.playerIds.slice(0, 4);
  const common = { id: identifier(43000), name: 'Fictional specials', groupNumber: 1, playerIds,
    specials: (['hogan', 'dime', 'murphy'] as const).map((special) => ({ kind: special, units: 1 })) };
  const churchie: ChurchieGameDefinitionV3 = { ...common, kind: 'churchy', version: 3, basis: 'net', orderMode: 'tee',
    amountPerDotMinor: 0, currency: 'USD' };
  const dots: DotsGameDefinition = { ...common, kind: 'dots', version: 2, mode: 'rotating', rotationHoles: 3, stakeMinor: null };
  const game = kind === 'Churchie' ? churchie : dots;
  const setup = await runWithHoganMurphySupport(true, () =>
    f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(43001)));
  const gameEtag = setup.round.games?.configuration.etag ?? 'missing';
  const par = setup.round.layout.find((hole) => hole.number === 1)?.par ?? 0;

  /** Hole 1 (a birdie unless told otherwise) with the first golfer's Hogan, Dime and a Murphy called for `murphyTarget`. */
  function birdie(murphyTarget: 'par' | 'birdie', overPar = -1): HoleScore {
    const record = { number: 1, gameId: game.id, gameEtag, contests: [],
      players: [{ playerId: f.playerId, counts: { hogan: 1, dime: 1 },
        calls: [{ id: identifier(43002), kind: 'murphy' as const, result: 'pending' as const, murphyTarget }] }] };
    const strokes = { kind: 'strokes' as const, strokes: par + overPar };
    if (kind === 'Churchie') return { ...strokes, churchy: { ...record, version: 3 } };
    return { ...strokes, dots: [{ ...record, rotation: { playerIds } }] };
  }
  const write = (playerId: string, hole: number, score: HoleScore, etag: string | null, operation: number, supported: boolean) =>
    runWithHoganMurphySupport(supported, () =>
      f.scores.write(f.actor, event.id, f.roundId, playerId, hole, score, etag, identifier(operation)));
  return { ...f, game, playerIds, birdie, write };
}

describe.each(['rotating Dots', 'Churchie'] as const)('Hogan with a Murphy in %s', (kind) => {
  it('saves Hogan, Dime and a birdie Murphy together and pays all three', async () => {
    const f = await fixture(kind);
    const { round } = await f.write(f.playerId, 1, f.birdie('birdie'), null, 43010, true);
    expect(round.hoganBirdieMurphy).toBe(true);
    // The browser decoder recomputes every result and accepts the round.
    expect(isRoundScores(round)).toBe(true);
    const result = round.games?.results.find((entry) => entry.gameId === f.game.id);
    const awards = kind === 'Churchie' ? result?.churchy?.awards : result?.dots?.awards;
    expect(awards?.map((award) => award.kind).sort()).toEqual(['dime', 'hogan', 'murphy']);
  });

  it('keeps Hogan and Dime when the birdie Murphy misses but makes par, and pays the opponents for the Murphy', async () => {
    const f = await fixture(kind);
    const { round } = await f.write(f.playerId, 1, f.birdie('birdie', 0), null, 43015, true);
    expect(isRoundScores(round)).toBe(true);
    const result = round.games?.results.find((entry) => entry.gameId === f.game.id);
    const awards = (kind === 'Churchie' ? result?.churchy?.awards : result?.dots?.awards) ?? [];
    const recipients = (special: string) => awards.filter((award) => award.kind === special).flatMap((award) => award.recipientIds);
    expect(recipients('hogan')).toContain(f.playerId);
    expect(recipients('dime')).toContain(f.playerId);
    expect(recipients('murphy')).toHaveLength(2);
    expect(recipients('murphy')).not.toContain(f.playerId);
  });

  it('refuses the Dime when the birdie Murphy ends in bogey', async () => {
    const f = await fixture(kind);
    await expect(f.write(f.playerId, 1, f.birdie('birdie', 1), null, 43016, true)).rejects.toMatchObject({ status: 409 });
  });

  it('still refuses a Hogan with a Murphy called for par, even when birdie is made', async () => {
    const f = await fixture(kind);
    f.submit.mockClear();
    await expect(f.write(f.playerId, 1, f.birdie('par'), null, 43020, true)).rejects.toMatchObject({ status: 409 });
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('refuses an older browser before any write, whether it sends the pair or the round already holds it', async () => {
    const f = await fixture(kind);
    const refused = { status: 426, code: hoganMurphyClientUpdateCode };
    f.submit.mockClear();
    await expect(f.write(f.playerId, 1, f.birdie('birdie'), null, 43030, false)).rejects.toMatchObject(refused);
    expect(f.submit).not.toHaveBeenCalled();

    const saved = await f.write(f.playerId, 1, f.birdie('birdie'), null, 43031, true);
    const peer = f.playerIds[1] ?? '';
    f.submit.mockClear();
    await expect(f.write(peer, 2, { kind: 'strokes', strokes: 4 }, cardEtag(saved.round, peer), 43032, false))
      .rejects.toMatchObject(refused);
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('lets an older browser keep scoring a round without the pair', async () => {
    const f = await fixture(kind);
    await expect(f.write(f.playerId, 1, { kind: 'strokes', strokes: 4 }, null, 43040, false)).resolves.toBeDefined();
  });
});
