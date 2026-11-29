import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition } from './dots.js';
import type { RoundGameDefinition } from './games.js';
import { calculateInternalSettlements } from './internal-games.js';
import { linkedSixesGame, sixesDotsContexts, sixesLinkSpecialsSupported } from './linked-dots.js';
import { matchGamesFixture } from './match-games.test-support.js';
import type { HoleScore, Scorecard } from './scoring.js';
import type { SixesGameDefinition, SixesHoleRecord } from './sixes.js';
import { strokeGameId } from './stroke-games.test-support.js';

/**
 * A fictional foursome playing Sixes at USD 1.00 per point with a linked Dots game. Everyone shoots
 * par, so every High and Low ties and Sixes scores 0 points each. The tee flip order is A, B, C, D,
 * so the first six holes pair A + B against C + D. Golfer A declares 2 Sandies on hole 1 and a Walk
 * on hole 2, recorded on the group's first card as score entry does.
 */
function fixture(options: { readonly order?: boolean; readonly rotationHoles?: 3 | 6 } = {}) {
  const f = matchGamesFixture();
  const [a = '', b = '', c = '', d = ''] = f.ids;
  const sixes: SixesGameDefinition = { id: strokeGameId(1700), name: 'Fictional Sixes', kind: 'sixes', version: 1,
    basis: 'gross', groupNumber: 1, playerIds: f.ids, rotationHoles: options.rotationHoles ?? 6, orderMode: 'tee-flip',
    highLowSweep: true, stakeMinor: 100 };
  const dots: DotsGameDefinition = { id: strokeGameId(1800), name: 'Fictional Dots', kind: 'dots', version: 1,
    groupNumber: 1, playerIds: f.ids, mode: 'linked', linkedGameId: sixes.id,
    specials: [{ kind: 'sandy', units: 1 }, { kind: 'walk', units: 1 }, { kind: 'assassin', units: 1 }] };
  const order: SixesHoleRecord = { number: 1, gameId: sixes.id, gameEtag: 'fictional-game-revision',
    order: { playerIds: [a, b, c, d] } };
  const declaration = (number: number, counts: Record<string, number>) => [{ number, gameId: dots.id,
    gameEtag: 'fictional-game-revision', players: [{ playerId: a, counts, calls: [] }], contests: [] }];
  const cards = f.cards.map((card): Scorecard => ({ ...card, holes: card.holes.map((hole) => {
    if (card.playerId !== a || hole.number > 2) return hole;
    const counts = hole.number === 1 ? { sandy: 2 } : { walk: 1 };
    const receipt = hole.number === 1 && options.order !== false ? { sixes: [order] } : {};
    return { ...hole, score: { ...hole.score, ...receipt, dots: declaration(hole.number, counts) } as HoleScore };
  }) }));
  function settle(games: readonly RoundGameDefinition[]) {
    const round = f.round(cards, games);
    return { round, settlements: calculateInternalSettlements(games, round.games?.results ?? [], round) };
  }
  const roundInput = { layoutNumbers: f.snapshot.teeProfile.holes.map((hole) => hole.number), groups: f.snapshot.groups, cards };
  return { ...f, a, b, c, d, sixes, dots, cards, roundInput, settle };
}

describe('Dots linked to Sixes', () => {
  it('takes each hole\'s sides from the saved Sixes order, changing partners with the rotation', () => {
    const f = fixture();
    const contexts = sixesDotsContexts(f.sixes, f.roundInput);
    expect(contexts.every((context) => context.status === 'ready' && context.multiplier === 1
      && context.sourceGameId === f.sixes.id)).toBe(true);
    expect(contexts.find((context) => context.number === 1)?.sides).toEqual([[f.a, f.b], [f.c, f.d]]);
    expect(contexts.find((context) => context.number === 7)?.sides).toEqual([[f.a, f.c], [f.b, f.d]]);
    const threes = fixture({ rotationHoles: 3 });
    expect(sixesDotsContexts({ ...threes.sixes, rotationHoles: 3 }, threes.roundInput)
      .find((context) => context.number === 4)?.sides).toEqual([[f.a, f.c], [f.b, f.d]]);
  });

  it('keeps partnered rules: a Sandy is shared with the current partner, a Walk pays the actual opponents', () => {
    const f = fixture();
    const { round } = f.settle([f.sixes, f.dots]);
    const result = round.games?.results.find((entry) => entry.gameId === f.dots.id);
    expect(result?.dots?.status).toBe('complete');
    expect(result?.dots?.awards.find((award) => award.kind === 'sandy')?.recipientIds).toEqual([f.a, f.b]);
    expect(result?.dots?.awards.find((award) => award.kind === 'walk')?.recipientIds).toEqual([f.c, f.d]);
    expect(result?.dots?.players.map((player) => player.totalPoints)).toEqual([2, 2, 1, 1]);
  });

  it('settles once at the Sixes stake: Sixes points plus Dots specials', () => {
    const f = fixture();
    const { settlements } = f.settle([f.sixes, f.dots]);
    expect(settlements).toHaveLength(1);
    const settlement = settlements[0];
    expect(settlement?.gameIds).toEqual([f.sixes.id, f.dots.id]);
    expect(settlement?.stakeMinor).toBe(100);
    expect(settlement?.players.map((player) => [player.baseDots, player.specialDots, player.totalDots]))
      .toEqual([[0, 2, 2], [0, 2, 2], [0, 1, 1], [0, 1, 1]]);
    // Each nets (4 x total - 6) x $1.
    expect(settlement?.players.map((player) => player.netMinor)).toEqual([200, 200, -200, -200]);
    expect(settlement?.status).toBe('complete');
  });

  it('leaves Dots pending until the Sixes order is saved, never guessing partners', () => {
    const f = fixture({ order: false });
    expect(sixesDotsContexts(f.sixes, f.roundInput).every((context) => context.status === 'pending')).toBe(true);
    const { round, settlements } = f.settle([f.sixes, f.dots]);
    const dots = round.games?.results.find((entry) => entry.gameId === f.dots.id)?.dots;
    expect(dots?.status).not.toBe('complete');
    expect(dots?.holes.find((hole) => hole.number === 1)?.status).toBe('pending');
    expect(dots?.awards).toEqual([]);
    expect(settlements[0]?.status).not.toBe('complete');
  });

  it('refuses an automatic Sweep, because Sixes owns the High/Low Sweep, but allows manual Sweep and Assassin', () => {
    const f = fixture();
    expect(sixesLinkSpecialsSupported(f.dots)).toBe(true);
    const automatic = { ...f.dots, specials: [...f.dots.specials, { kind: 'sweep' as const, units: 1 }] };
    expect(sixesLinkSpecialsSupported(automatic)).toBe(false);
    expect(sixesLinkSpecialsSupported({ ...automatic, sweepRule: 'manual-v1' })).toBe(true);
    expect(linkedSixesGame(automatic, [f.sixes, automatic], f.snapshot.groups)).toBeUndefined();
    expect(f.settle([f.sixes, automatic]).settlements[0]?.status).toBe('unavailable');
  });

  it('a duplicated link, a changed group or another foursome leaves the combined settlement unavailable', () => {
    const f = fixture();
    const second = { ...f.dots, id: strokeGameId(1801), name: 'Second Dots' };
    expect(f.settle([f.sixes, f.dots, second]).settlements.find((entry) => entry.gameIds[0] === f.sixes.id)?.status)
      .toBe('unavailable');
    const changedGroup = [{ number: 1, playerIds: [f.a, f.b, f.c] }, { number: 2, playerIds: [f.d] }];
    expect(linkedSixesGame(f.dots, [f.sixes, f.dots], changedGroup)).toBeUndefined();
    expect(linkedSixesGame({ ...f.dots, groupNumber: 2 }, [f.sixes, f.dots], f.snapshot.groups)).toBeUndefined();
  });

  it('Sixes without a linked Dots game settles exactly as before', () => {
    const f = fixture();
    const settlement = f.settle([f.sixes]).settlements[0];
    expect(settlement?.gameIds).toEqual([f.sixes.id]);
    expect(settlement?.players.map((player) => player.specialDots)).toEqual([0, 0, 0, 0]);
  });
});
