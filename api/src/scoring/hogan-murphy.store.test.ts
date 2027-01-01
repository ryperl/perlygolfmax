import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import { hoganMurphyClientUpdateCode } from '../../../src/contracts/hogan-murphy-negotiation.js';
import { isRoundScores } from '../../../src/contracts/scoring.js';
import type { ChurchieGameDefinitionV3 } from '../../../src/domain/churchie.js';
import type { DotsCall, DotsGameDefinition } from '../../../src/domain/dots.js';
import type { HoleScore, RoundScores } from '../../../src/domain/scoring.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { createPublicHandler } from '../public-access/handlers.js';
import { publicFixture } from '../public-access/test-support.js';
import { runWithHoganMurphySupport, withGameNegotiation } from '../game-negotiation.js';

/** Every other marker, but neither `murphy=score-v1` nor `hoganMurphy=1`: such a reader gets projected Murphy calls. */
const rulesWithoutMurphy = 'paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1&churchyNames=1&sweepRules=2'
  + '&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2&ballDrop=2&sixes=2'
  + '&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1&sixesOrderChanges=1'
  + '&rotationOrderChanges=1&nassauTurnPress=1&nassauDots=1';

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
  const api = { publicEvents: f.publicEvents, workspace: f.workspace, scores: f.scores, purse: f.purse,
    limiter: { check: vi.fn().mockResolvedValue(undefined) } };
  /** Reads the round's scores through the real route wrapper with the given query. */
  async function read(query: string) {
    const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/scores?${query}`,
      params: { id: event.id, roundId: f.roundId } });
    return withGameNegotiation(createPublicHandler(() => api, 'scores'))(request,
      new InvocationContext({ invocationId: 'fictional-hogan-murphy', logHandler: () => undefined }));
  }
  return { ...f, game, playerIds, birdie, write, read };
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

  it('refuses an older browser that adds a Hogan while echoing a saved birdie Murphy without its target', async () => {
    const f = await fixture(kind);
    const withPlayer = (counts: { readonly hogan?: number }, call: Pick<DotsCall, 'result' | 'murphyTarget'>): HoleScore => {
      const score = f.birdie('birdie');
      const players = [{ playerId: f.playerId, counts, calls: [{ id: identifier(43002), kind: 'murphy' as const, ...call }] }];
      return { ...score, ...(score.dots ? { dots: score.dots.map((record) => ({ ...record, players })) } : {}),
        ...(score.churchy?.version === 3 ? { churchy: { ...score.churchy, players } } : {}) };
    };
    const murphyOnly = withPlayer({}, { result: 'pending', murphyTarget: 'birdie' });
    const saved = await f.write(f.playerId, 1, murphyOnly, null, 43070, true);
    const etag = cardEtag(saved.round, f.playerId);
    // The API restores the saved birdie target, which is what completes the pair.
    const echoed = withPlayer({ hogan: 1 }, { result: 'success' });
    const refused = { status: 426, code: hoganMurphyClientUpdateCode };
    f.submit.mockClear();
    await expect(f.write(f.playerId, 1, echoed, etag, 43071, false)).rejects.toMatchObject(refused);
    await expect(runWithHoganMurphySupport(false, () => f.scores.receiveGameScore(f.actor, event.id, f.roundId, f.playerId, 1,
      { score: echoed }, etag, identifier(43072)))).rejects.toMatchObject(refused);
    expect(f.submit).not.toHaveBeenCalled();
  });

  it.each(['', '&format=lean'])('refuses an old read whose Murphy targets would be projected away (%s)', async (format) => {
    const f = await fixture(kind);
    expect(await f.read(`${rulesWithoutMurphy}${format}`)).toMatchObject({ status: 200 });
    await f.write(f.playerId, 1, f.birdie('birdie'), null, 43050, true);
    expect(await f.read(`${rulesWithoutMurphy}${format}`))
      .toMatchObject({ status: 426, jsonBody: { code: hoganMurphyClientUpdateCode } });
    expect(await f.read(`${rulesWithoutMurphy}&murphy=score-v1&hoganMurphy=1${format}`)).toMatchObject({ status: 200 });
  });

  it('refuses an older browser that corrects the scored round, refreshes its Handicap Index or edits the setup, before any write', async () => {
    const f = await fixture(kind);
    await f.write(f.playerId, 1, f.birdie('birdie'), null, 43060, true);
    const refused = { status: 426, code: hoganMurphyClientUpdateCode };
    const model = await f.workspace.correctionModel(creator, event.id, f.roundId);
    const body = { reason: 'Fictional correction',
      expected: { eventEtag: model.eventEtag, roundEtag: model.roundEtag, gamesEtag: model.gamesEtag ?? null,
        inputRevision: model.inputRevision ?? null },
      correction: { teeProfileId: model.teeProfileId, groups: model.groups,
        players: model.players.map((player) => ({ playerId: player.playerId, handicapIndexValue: '8.4' })) } };
    const correct = (supported: boolean) => runWithHoganMurphySupport(supported, () =>
      f.workspace.correctRound(creator, event.id, f.roundId, identifier(43061), body));
    f.submit.mockClear();
    await expect(correct(false)).rejects.toMatchObject(refused);
    await expect(runWithHoganMurphySupport(false, () => f.workspace.refreshPlayerIndex(creator, event.id, f.playerId,
      identifier(43062), model.eventEtag, identifier(43063)))).rejects.toMatchObject(refused);
    await expect(runWithHoganMurphySupport(false, () => f.workspace.save(creator, event.id, f.input, model.eventEtag)))
      .rejects.toMatchObject(refused);
    expect(f.submit).not.toHaveBeenCalled();
    await expect(correct(true)).resolves.toMatchObject({ applied: true });
  });

  it('lets an older browser keep scoring a round without the pair', async () => {
    const f = await fixture(kind);
    await expect(f.write(f.playerId, 1, { kind: 'strokes', strokes: 4 }, null, 43040, false)).resolves.toBeDefined();
  });
});
