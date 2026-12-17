import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import type { DotsGameDefinition, NassauDotPrice } from '../../../src/domain/dots.js';
import type { RoundGameDefinition } from '../../../src/domain/games.js';
import type { NassauGameDefinition, NassauVariant } from '../../../src/domain/nassau.js';
import type { HoleScore, RoundScores } from '../../../src/domain/scoring.js';
import { nassauDotsClientUpdateCode, nassauDotsQuery } from '../../../src/contracts/nassau-dots-negotiation.js';
import { isRoundScores } from '../../../src/contracts/scoring.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithNassauDotsSupport, withGameNegotiation } from '../game-negotiation.js';
import { createScoringHandler } from './handlers.js';

/** Every rules flag the live website sends before Dots could link to a Nassau. */
const rulesBeforeNassauDots = 'murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1'
  + '&churchyNames=1&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2'
  + '&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1'
  + '&wolfOrderChanges=1&sixesOrderChanges=1&rotationOrderChanges=1&nassauTurnPress=1';
const currentRules = `${rulesBeforeNassauDots}&${nassauDotsQuery}`;

const nassauId = identifier(42000);
const dotsId = identifier(42001);
const halfFront: NassauDotPrice = { kind: 'half-front' };

/** The golfers on each Nassau side, by format, for golfers A, B, C, D. */
function sideMembers(variant: NassauVariant, [a = '', b = '', c = '', d = '']: readonly string[]): readonly string[][] {
  if (variant === 'singles') return [[a], [b]];
  if (variant === 'three-way') return [[a], [b], [c]];
  if (variant === 'one-v-two') return [[a], [b, c]];
  return [[a, b], [c, d]];
}

async function fixture() {
  const f = await scoringFixture(4);
  const ids = f.input.playerIds;
  const [a = '', b = '', c = ''] = ids;
  function nassau(variant: NassauVariant = 'singles', members = sideMembers(variant, ids)): NassauGameDefinition {
    return { id: nassauId, name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'gross', groupNumber: 1,
      variant, automaticPresses: false, playOrder: 'shared-group-v1',
      sides: members.map((playerIds, index) => ({ id: identifier(42010 + index), name: `Fictional side ${String(index + 1)}`,
        playerIds })),
      stakes: { currency: 'USD', frontMinor: 501, backMinor: 500, overallMinor: 1000 } };
  }
  function dots(base: NassauGameDefinition, options: { readonly price?: NassauDotPrice | null;
    readonly specials?: DotsGameDefinition['specials']; readonly sweepRule?: 'manual-v1' } = {}): DotsGameDefinition {
    const price = options.price === undefined ? halfFront : options.price;
    return { id: dotsId, name: 'Fictional Nassau Dots', kind: 'dots', version: 1, groupNumber: 1,
      playerIds: base.sides.flatMap((side) => side.playerIds), mode: 'linked', linkedGameId: base.id,
      specials: options.specials ?? [{ kind: 'sandy', units: 1 }],
      ...(price === null ? {} : { nassauDotPrice: price }),
      ...(options.sweepRule ? { sweepRule: options.sweepRule } : {}) };
  }
  const saveGames = (games: readonly RoundGameDefinition[], etag: string | null, operation: number, supported = true) =>
    runWithNassauDotsSupport(supported, () => f.scores.saveGames(creator, event.id, f.roundId, games, etag,
      identifier(operation)));
  const get = () => runWithNassauDotsSupport(true, () => f.scores.get(creator, event.id, f.roundId));
  async function save(playerId: string, hole: number, score: HoleScore, operation: number, supported = true) {
    const round = await get();
    const etag = round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
    return runWithNassauDotsSupport(supported, () => f.scores.write(creator, event.id, f.roundId, playerId, hole, score,
      etag, identifier(operation)));
  }
  const api = { verify: vi.fn().mockResolvedValue(creator), limiter: { check: vi.fn().mockResolvedValue(undefined) },
    scores: f.scores };
  /** Reads round scores through the real route wrapper with the given rules query. */
  async function read(query: string) {
    const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/scores?${query}`,
      params: { id: event.id, roundId: f.roundId } });
    return withGameNegotiation(createScoringHandler(() => api, 'scores'))(request,
      new InvocationContext({ invocationId: 'fictional-nassau-dots', logHandler: () => undefined }));
  }
  return { ...f, ids, a, b, c, nassau, dots, saveGames, get, save, read };
}

const etagOf = (round: RoundScores) => round.games?.configuration.etag ?? null;

describe('Dots linked to a Nassau through the API', () => {
  it('saves a singles link in a foursome and settles the dots on their own line at half the Front stake', async () => {
    const f = await fixture();
    const base = f.nassau();
    const linked = f.dots(base);
    const saved = await f.saveGames([base, linked], null, 42100);
    const gameEtag = etagOf(saved.round) ?? '';
    const sandy = { number: 1, gameId: dotsId, gameEtag, contests: [],
      players: [{ playerId: f.a, counts: { sandy: 1 }, calls: [] }] };
    await f.save(f.a, 1, { kind: 'strokes', strokes: 4, dots: [sandy] }, 42101);
    await f.save(f.b, 1, { kind: 'strokes', strokes: 4 }, 42102);
    const round = await f.get();
    expect(round.nassauDots).toBe(true);
    // The browser decoder recomputes the settlement and accepts the round.
    expect(isRoundScores(round)).toBe(true);
    const settlement = round.internalSettlements?.find((entry) => entry.gameIds.includes(dotsId));
    // Half of an odd 5.01 Front stake: 2.50 a dot, one cent unallocated.
    expect(settlement).toMatchObject({ gameIds: [dotsId], stakeMinor: 250, status: 'projected',
      nassauDotPrice: { kind: 'half-front', priceMinor: 250, unallocatedMinor: 1 },
      pairwise: [{ fromPlayerId: f.b, toPlayerId: f.a, amountMinor: 250 }] });
  });

  it.each(['three-way', 'one-v-two', 'two-v-two-best-ball', 'two-v-two-aggregate'] as const)(
    'saves a %s link with a set price', async (variant) => {
      const f = await fixture();
      const base = f.nassau(variant);
      const linked = f.dots(base, { price: { kind: 'set', amountMinor: 100 } });
      const saved = await f.saveGames([base, linked], null, 42110);
      expect(saved.round.games?.configuration.games.find((game) => game.id === dotsId)).toEqual(linked);
    });

  it('refuses a Nassau link without a price', async () => {
    const f = await fixture();
    // A foursome, so the unpriced game still reads as an ordinary linked Dots game.
    const base = f.nassau('two-v-two-aggregate');
    await expect(f.saveGames([base, f.dots(base, { price: null })], null, 42120))
      .rejects.toMatchObject({ code: 'INVALID_DOTS_LINK' });
    const singles = f.nassau();
    await expect(f.saveGames([singles, f.dots(singles, { price: null })], null, 42121))
      .rejects.toMatchObject({ code: 'INVALID_GAME_SETUP' });
  });

  it('refuses an automatic Sweep in every format, and Assassin without partners', async () => {
    const f = await fixture();
    const team = f.nassau('two-v-two-best-ball');
    await expect(f.saveGames([team, f.dots(team, { specials: [{ kind: 'sweep', units: 1 }] })], null, 42130))
      .rejects.toMatchObject({ code: 'INCOMPATIBLE_SWEEP_RULES' });
    const pair = f.nassau('one-v-two');
    await expect(f.saveGames([pair, f.dots(pair, { specials: [{ kind: 'assassin', units: 1 }] })], null, 42131))
      .rejects.toMatchObject({ code: 'INVALID_DOTS_LINK' });
    const allowed = f.dots(team, { specials: [{ kind: 'assassin', units: 1 }, { kind: 'sweep', units: 1 }],
      sweepRule: 'manual-v1' });
    await expect(f.saveGames([team, allowed], null, 42132)).resolves.toBeDefined();
  });

  it('allows only one Dots game per Nassau, with the Nassau golfers', async () => {
    const f = await fixture();
    const base = f.nassau();
    const second = { ...f.dots(base), id: identifier(42002) };
    await expect(f.saveGames([base, f.dots(base), second], null, 42140))
      .rejects.toMatchObject({ code: 'INVALID_DOTS_LINK' });
    await expect(f.saveGames([base, { ...f.dots(base), playerIds: [f.a, f.c] }], null, 42141))
      .rejects.toMatchObject({ code: 'INVALID_DOTS_LINK' });
  });

  it('refuses a Nassau change to other golfers while Dots is linked, but keeps the same golfers on new sides', async () => {
    const f = await fixture();
    const base = f.nassau('two-v-two-best-ball');
    const saved = await f.saveGames([base, f.dots(base)], null, 42150);
    const [a = '', b = '', c = '', d = ''] = f.ids;
    const otherGolfers = f.nassau('one-v-two');
    await expect(f.saveGames([otherGolfers, f.dots(base)], etagOf(saved.round), 42151))
      .rejects.toMatchObject({ code: 'INVALID_DOTS_LINK' });
    const newPartners = f.nassau('two-v-two-best-ball', [[a, c], [b, d]]);
    await expect(f.saveGames([newPartners, f.dots(base)], etagOf(saved.round), 42152)).resolves.toBeDefined();
  });

  it('deletes the Dots game with its Nassau, and refuses a save that keeps it alone', async () => {
    const f = await fixture();
    const base = f.nassau();
    const linked = f.dots(base);
    const saved = await f.saveGames([base, linked], null, 42160);
    await expect(f.saveGames([linked], etagOf(saved.round), 42161)).rejects.toMatchObject({ code: 'INVALID_DOTS_LINK' });
    const emptied = await f.saveGames([], etagOf(saved.round), 42162);
    expect(emptied.round.games?.configuration.games).toEqual([]);
  });

  it('keeps the price editable after the first score', async () => {
    const f = await fixture();
    const base = f.nassau();
    const saved = await f.saveGames([base, f.dots(base)], null, 42170);
    await f.save(f.a, 1, { kind: 'strokes', strokes: 4 }, 42171);
    const scored = await f.get();
    const repriced = f.dots(base, { price: { kind: 'set', amountMinor: 100 } });
    const result = await f.saveGames([base, repriced], etagOf(scored), 42172);
    expect(result.round.internalSettlements?.find((entry) => entry.gameIds.includes(dotsId))?.stakeMinor).toBe(100);
    expect(etagOf(saved.round)).not.toBe(etagOf(result.round));
  });
});

describe('Dots linked to a Nassau for older browsers', () => {
  it('reads and scores rounds without the link as before', async () => {
    const f = await fixture();
    await f.saveGames([f.nassau()], null, 42200, false);
    expect((await f.read(rulesBeforeNassauDots)).status).toBe(200);
    await expect(f.save(f.a, 1, { kind: 'strokes', strokes: 4 }, 42201, false)).resolves.toBeDefined();
  });

  it('gets 426 before any write, and on reads, for a round with the link', async () => {
    const f = await fixture();
    const base = f.nassau();
    const plain = await f.saveGames([base], null, 42210);
    await expect(f.saveGames([base, f.dots(base)], etagOf(plain.round), 42211, false))
      .rejects.toMatchObject({ status: 426 });
    await f.saveGames([base, f.dots(base)], etagOf(plain.round), 42212);
    const response = await f.read(rulesBeforeNassauDots);
    expect(response.status).toBe(426);
    expect('jsonBody' in response && response.jsonBody).toEqual({ code: nassauDotsClientUpdateCode });
    expect((await f.read(currentRules)).status).toBe(200);
    const before = new Map(f.rows);
    await expect(f.save(f.a, 1, { kind: 'strokes', strokes: 4 }, 42213, false)).rejects.toMatchObject({ status: 426 });
    expect(new Map(f.rows)).toEqual(before);
  });
});
