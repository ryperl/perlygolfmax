import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition, NassauDotPrice } from './dots.js';
import { dotsAutomaticWriteConflicts, dotsDefinitionMatchesRound } from './dots.js';
import type { RoundGameDefinition } from './games.js';
import { sameGameDefinitions } from './games.js';
import { changeAllowedAfterScoring, hasEditableMoney } from './game-money.js';
import { gameTemplateBlockReason } from './game-templates.js';
import { calculateInternalSettlements } from './internal-games.js';
import { matchGamesFixture } from './match-games.test-support.js';
import type { NassauGameDefinition, NassauSide, NassauVariant } from './nassau.js';
import { linkedNassauGame, nassauDotPrice, nassauDotsContexts, nassauLinkSpecialsSupported } from './nassau-dots.js';
import type { HoleScore, Scorecard } from './scoring.js';
import { strokeGameId } from './stroke-games.test-support.js';

const halfFront: NassauDotPrice = { kind: 'half-front' };

/** Nassau sides by format for golfers A, B, C, D (the first one, two or three sides). */
function sidesFor(variant: NassauVariant, [a = '', b = '', c = '', d = '']: readonly string[]): readonly NassauSide[] {
  const side = (index: number, playerIds: readonly string[]) => ({ id: strokeGameId(960 + index),
    name: `Fictional side ${String(index + 1)}`, playerIds });
  if (variant === 'singles') return [side(0, [a]), side(1, [b])];
  if (variant === 'three-way') return [side(0, [a]), side(1, [b]), side(2, [c])];
  if (variant === 'one-v-two') return [side(0, [a]), side(1, [b, c])];
  return [side(0, [a, b]), side(1, [c, d])];
}

/**
 * A fictional foursome in one playing group. A Nassau ($5 Front unless set) is played in the given format, and
 * a Dots game linked to it scores Sandy and Walk. Everyone shoots par, so only declarations earn dots:
 * golfer A declares `aCounts` on hole 1 and golfer B declares `bCounts` on hole 2, on the group's first card.
 */
function fixture(variant: NassauVariant, options: {
  readonly price?: NassauDotPrice; readonly frontMinor?: number;
  readonly aCounts?: Record<string, number>; readonly bCounts?: Record<string, number>;
  readonly specials?: DotsGameDefinition['specials']; readonly turnPress?: boolean;
} = {}) {
  const f = matchGamesFixture(4);
  const [a = '', b = '', c = '', d = ''] = f.ids;
  const sides = sidesFor(variant, f.ids);
  const nassau: NassauGameDefinition = { ...f.nassau, variant, sides, playOrder: 'shared-group-v1',
    stakes: { currency: 'USD', frontMinor: options.frontMinor ?? 500, backMinor: 500, overallMinor: 1000 },
    ...(options.turnPress ? { turnPress: 'one-down-v1' as const } : {}) };
  const dots: DotsGameDefinition = { id: strokeGameId(1900), name: 'Fictional Nassau Dots', kind: 'dots', version: 1,
    groupNumber: 1, playerIds: sides.flatMap((side) => side.playerIds), mode: 'linked', linkedGameId: nassau.id,
    nassauDotPrice: options.price ?? halfFront,
    specials: options.specials ?? [{ kind: 'sandy', units: 1 }, { kind: 'walk', units: 1 }] };
  const declarations = new Map<number, { readonly playerId: string; readonly counts: Record<string, number> }>();
  if (options.aCounts) declarations.set(1, { playerId: a, counts: options.aCounts });
  if (options.bCounts) declarations.set(2, { playerId: b, counts: options.bCounts });
  const cards = f.cards.map((card): Scorecard => ({ ...card, holes: card.holes.map((hole) => {
    const declaration = declarations.get(hole.number);
    if (card.playerId !== a || !declaration) return hole;
    const record = { number: hole.number, gameId: dots.id, gameEtag: 'fictional-game-revision',
      players: [{ playerId: declaration.playerId, counts: declaration.counts, calls: [] }], contests: [] };
    return { ...hole, score: { ...hole.score, dots: [record] } as HoleScore };
  }) }));
  function settle(games: readonly RoundGameDefinition[] = [nassau, dots]) {
    const round = f.round(cards, games);
    const settlements = calculateInternalSettlements(games, round.games?.results ?? [], round);
    const dotsResult = round.games?.results.find((entry) => entry.gameId === dots.id);
    return { round, settlements, dotsResult, settlement: settlements.find((entry) => entry.gameIds.includes(dots.id)) };
  }
  const totals = (games?: readonly RoundGameDefinition[]) => {
    const { dotsResult } = settle(games);
    return Object.fromEntries((dotsResult?.dots?.players ?? []).map((player) => [player.playerId, player.totalPoints]));
  };
  const nets = (games?: readonly RoundGameDefinition[]) => {
    const { settlement } = settle(games);
    return Object.fromEntries((settlement?.players ?? []).map((player) => [player.playerId, player.netMinor]));
  };
  return { ...f, a, b, c, d, nassau, dots, cards, settle, totals, nets };
}

describe('Dots linked to a Nassau: price per dot', () => {
  it('is half the Front stake by default, rounding an odd stake down and keeping the cent unallocated', () => {
    const even = fixture('singles');
    expect(nassauDotPrice(even.dots, even.nassau)).toEqual({ kind: 'half-front', priceMinor: 250, unallocatedMinor: 0 });
    const odd = fixture('singles', { frontMinor: 501 });
    expect(nassauDotPrice(odd.dots, odd.nassau)).toEqual({ kind: 'half-front', priceMinor: 250, unallocatedMinor: 1 });
    expect(odd.settle().settlement?.nassauDotPrice).toEqual({ kind: 'half-front', priceMinor: 250, unallocatedMinor: 1 });
  });

  it('can be a set price in exact cents, whatever the stakes', () => {
    const f = fixture('singles', { price: { kind: 'set', amountMinor: 100 }, frontMinor: 2000 });
    expect(nassauDotPrice(f.dots, f.nassau)).toEqual({ kind: 'set', priceMinor: 100, unallocatedMinor: 0 });
    expect(f.settle().settlement?.stakeMinor).toBe(100);
  });

  it('stays half the Front stake when the turn press doubles the back nine', () => {
    const f = fixture('singles', { turnPress: true });
    expect(nassauDotPrice(f.dots, f.nassau)?.priceMinor).toBe(250);
    expect(f.settle().settlement?.stakeMinor).toBe(250);
  });

  it('plays for dots only at a price of zero, and refuses a negative or fractional set price', () => {
    const free = fixture('singles', { aCounts: { sandy: 1 }, frontMinor: 1 });
    expect(free.settle().settlement?.status).toBe('points-only');
    const negative = fixture('singles', { price: { kind: 'set', amountMinor: -1 } });
    expect(nassauDotPrice(negative.dots, negative.nassau)).toBeNull();
    expect(linkedNassauGame(negative.dots, [negative.nassau, negative.dots], negative.snapshot.groups)).toBeUndefined();
    const fractional = fixture('singles', { price: { kind: 'set', amountMinor: 1.5 } });
    expect(nassauDotPrice(fractional.dots, fractional.nassau)).toBeNull();
  });
});

describe('Dots linked to a Nassau: sides and settlement by format', () => {
  it('singles: the two golfers, in a foursome, settle every dot with each other on their own line', () => {
    const f = fixture('singles', { aCounts: { sandy: 2 } });
    expect(f.dots.playerIds).toEqual([f.a, f.b]);
    expect(f.totals()).toEqual({ [f.a]: 2, [f.b]: 0 });
    const { settlement, settlements } = f.settle();
    expect(settlement).toMatchObject({ gameIds: [f.dots.id], stakeMinor: 250, status: 'complete',
      pairwise: [{ fromPlayerId: f.b, toPlayerId: f.a, amountMinor: 500 }] });
    // The Nassau bets settle in the Nassau result, never in this line.
    expect(settlements.some((entry) => entry.gameIds.includes(f.nassau.id))).toBe(false);
  });

  it('three pairwise matches: every golfer alone, a Walk pays both opponents, everyone settles with everyone', () => {
    const f = fixture('three-way', { aCounts: { sandy: 1 }, bCounts: { walk: 1 } });
    expect(f.totals()).toEqual({ [f.a]: 2, [f.b]: 0, [f.c]: 1 });
    // (3 x dots - 3 total) x 250: A +750, B -750, C 0.
    expect(f.nets()).toEqual({ [f.a]: 750, [f.b]: -750, [f.c]: 0 });
  });

  it('1v2: each golfer keeps their own dots and settles only with their opponents', () => {
    const f = fixture('one-v-two', { aCounts: { walk: 1 }, bCounts: { sandy: 1 } });
    // A's Walk pays B and C one dot each; B's Sandy stays with B, not partner C.
    expect(f.totals()).toEqual({ [f.a]: 0, [f.b]: 2, [f.c]: 1 });
    // A pays B 2 dots and C 1 dot; B and C never settle with each other.
    expect(f.nets()).toEqual({ [f.a]: -750, [f.b]: 500, [f.c]: 250 });
    expect(f.settle().settlement?.pairwise).toEqual([
      { fromPlayerId: f.a, toPlayerId: f.b, amountMinor: 500 },
      { fromPlayerId: f.a, toPlayerId: f.c, amountMinor: 250 },
    ]);
  });

  it('1v2: a Walk by one of the pair earns the single golfer a dot, never the partner', () => {
    const f = fixture('one-v-two', { bCounts: { walk: 1 } });
    expect(f.totals()).toEqual({ [f.a]: 1, [f.b]: 0, [f.c]: 0 });
    // A's dot is paid by each of A's opponents, as every dot is.
    expect(f.nets()).toEqual({ [f.a]: 500, [f.b]: -250, [f.c]: -250 });
  });

  it.each(['two-v-two-best-ball', 'two-v-two-aggregate'] as const)(
    '%s: the Nassau teams are the sides, so a dot is shared with the partner', (variant) => {
      const f = fixture(variant, { aCounts: { sandy: 1 } });
      expect(f.totals()).toEqual({ [f.a]: 1, [f.b]: 1, [f.c]: 0, [f.d]: 0 });
      // Partnered Dots settles N = 4: each of A and B collects 2 dots, each of C and D pays 2.
      expect(f.nets()).toEqual({ [f.a]: 500, [f.b]: 500, [f.c]: -500, [f.d]: -500 });
    });

  it('follows the Nassau sides on every hole, golfer-owned awards only in 1v2', () => {
    const pair = fixture('one-v-two');
    const contexts = nassauDotsContexts(pair.nassau, [1, 2]);
    expect(contexts[0]).toMatchObject({ status: 'ready', sides: [[pair.a], [pair.b, pair.c]], awards: 'golfer',
      sourceGameId: pair.nassau.id });
    const team = fixture('two-v-two-best-ball');
    expect(nassauDotsContexts(team.nassau, [1])[0]?.awards).toBeUndefined();
  });

  it('settles as projected while holes are still unplayed', () => {
    const f = fixture('singles', { aCounts: { sandy: 1 } });
    const cards = f.cards.map((card) => ({ ...card, holes: card.holes.filter((hole) => hole.number <= 9) }));
    const round = f.round(cards, [f.nassau, f.dots]);
    const settlement = calculateInternalSettlements([f.nassau, f.dots], round.games?.results ?? [], round)
      .find((entry) => entry.gameIds.includes(f.dots.id));
    expect(settlement?.status).toBe('projected');
  });
});

describe('Dots linked to a Nassau: specials and validity', () => {
  it('refuses an automatic Sweep in every format, since a Nassau plays no High/Low', () => {
    const f = fixture('two-v-two-best-ball');
    expect(nassauLinkSpecialsSupported({ ...f.dots, specials: [{ kind: 'sweep', units: 1 }] }, f.nassau)).toBe(false);
    expect(nassauLinkSpecialsSupported({ ...f.dots, specials: [{ kind: 'sweep', units: 1 }], sweepRule: 'manual-v1' },
      f.nassau)).toBe(true);
  });

  it('allows Assassin only in 2v2, where there are partners', () => {
    const assassin: DotsGameDefinition['specials'] = [{ kind: 'assassin', units: 1 }];
    for (const variant of ['singles', 'three-way', 'one-v-two'] as const) {
      const f = fixture(variant, { specials: assassin });
      expect(nassauLinkSpecialsSupported(f.dots, f.nassau)).toBe(false);
      expect(linkedNassauGame(f.dots, [f.nassau, f.dots], f.snapshot.groups)).toBeUndefined();
    }
    const team = fixture('two-v-two-aggregate', { specials: assassin });
    expect(linkedNassauGame(team.dots, [team.nassau, team.dots], team.snapshot.groups)).toBe(team.nassau);
  });

  it('makes the Dots line unavailable when its golfers no longer match the Nassau or a second link exists', () => {
    const f = fixture('singles', { aCounts: { sandy: 1 } });
    const otherGolfers = { ...f.dots, playerIds: [f.a, f.c] };
    expect(f.settle([f.nassau, otherGolfers]).settlement?.status).toBe('unavailable');
    const second = { ...f.dots, id: strokeGameId(1901) };
    expect(f.settle([f.nassau, f.dots, second]).settlement?.status).toBe('unavailable');
    expect(f.settle([f.dots]).settlement?.status).toBe('unavailable');
  });

  it('needs the price to link to a Nassau, and only a Nassau link may carry one', () => {
    const f = fixture('singles');
    const { nassauDotPrice: price, ...unpriced } = f.dots;
    void price;
    expect(linkedNassauGame(unpriced, [f.nassau, unpriced], f.snapshot.groups)).toBeUndefined();
    const priced = fixture('two-v-two-best-ball');
    expect(linkedNassauGame({ ...priced.dots, linkedGameId: priced.wolf.id },
      [priced.wolf, priced.dots], priced.snapshot.groups)).toBeUndefined();
  });

  it('covers only the Nassau golfers, while other linked Dots still covers the whole group', () => {
    const f = fixture('singles');
    const round = { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups, cards: f.cards };
    expect(dotsDefinitionMatchesRound(f.dots, round)).toBe(true);
    const { nassauDotPrice: price, ...unpriced } = f.dots;
    void price;
    expect(dotsDefinitionMatchesRound(unpriced, round)).toBe(false);
  });
});

describe('Dots linked to a Nassau: score writes', () => {
  it('sees a birdie earned against a failed Paree in singles inside a foursome', () => {
    const f = fixture('singles', { specials: [{ kind: 'paree', units: 1 }, { kind: 'birdie', units: 1 }] });
    const par = f.snapshot.teeProfile.holes.find((hole) => hole.number === 1)?.par ?? 4;
    const failedParee = { number: 1, gameId: f.dots.id, gameEtag: 'fictional-game-revision', contests: [],
      players: [{ playerId: f.a, counts: {}, calls: [{ id: 'fictional-call', kind: 'paree' as const,
        result: 'failure' as const }] }] };
    /** Golfer A's hole 1 set to `score`; the other golfers keep their saved par. */
    const withHoleOne = (score: HoleScore) => ({ layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups,
      cards: f.cards.map((card) => card.playerId !== f.a ? card : { ...card, holes: card.holes.map((hole) =>
        hole.number === 1 ? { ...hole, score } : hole) }) });
    const before = withHoleOne({ kind: 'unplayed' });
    const after = withHoleOne({ kind: 'strokes', strokes: par - 1 });
    expect(dotsAutomaticWriteConflicts(f.dots, before, after, [failedParee], [failedParee])).toEqual([f.a]);
  });
});

describe('Dots linked to a Nassau: setup', () => {
  it('keeps its price editable after scoring, but not its golfers or link', () => {
    const f = fixture('singles');
    expect(hasEditableMoney(f.dots)).toBe(true);
    const repriced = { ...f.dots, nassauDotPrice: { kind: 'set' as const, amountMinor: 100 } };
    expect(sameGameDefinitions([f.dots], [repriced])).toBe(false);
    expect(changeAllowedAfterScoring(f.dots, repriced)).toBe(true);
    expect(changeAllowedAfterScoring(f.dots, { ...repriced, playerIds: [f.a, f.c] })).toBe(false);
    expect(changeAllowedAfterScoring(f.dots, { ...repriced, linkedGameId: strokeGameId(1) })).toBe(false);
  });

  it('cannot become a game template, like every linked Dots game', () => {
    const f = fixture('singles');
    expect(gameTemplateBlockReason(f.dots)).toBe('Linked Dots belongs to its base game.');
  });
});
