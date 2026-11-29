import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import type { DotsGameDefinition } from '../../../src/domain/dots.js';
import type { RoundGameDefinition } from '../../../src/domain/games.js';
import type { HoleScore } from '../../../src/domain/scoring.js';
import type { SixesGameDefinition } from '../../../src/domain/sixes.js';
import { sixesQuery } from '../../../src/contracts/sixes-negotiation.js';
import { ninesQuery } from '../../../src/contracts/nines-negotiation.js';
import { ballDropQuery } from '../../../src/contracts/ball-drop-negotiation.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithSixesSupport, withGameNegotiation } from '../game-negotiation.js';
import { createScoringHandler } from './handlers.js';

/** Every rules flag the live website sends, then the newest Sixes level. */
const rulesBeforeSixes = 'murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1&churchyNames=1'
  + `&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&${ninesQuery}&${ballDropQuery}`;
const scoringRulesQuery = `${rulesBeforeSixes}&${sixesQuery}`;
/** The site that shipped Sixes before Dots could link to it: the same flags, but `sixes=1`. */
const sixesOneQuery = `${rulesBeforeSixes}&sixes=1`;

async function fixture() {
  const f = await scoringFixture(4);
  const ids = f.input.playerIds;
  const [anchor = '', second = '', third = '', fourth = ''] = ids;
  const sixes: SixesGameDefinition = { id: identifier(35000), name: 'Fictional Sixes', kind: 'sixes', version: 1,
    basis: 'gross', groupNumber: 1, playerIds: ids, rotationHoles: 6, orderMode: 'tee-flip', highLowSweep: true,
    stakeMinor: 100 };
  const dots = (specials: DotsGameDefinition['specials'] = [{ kind: 'walk', units: 1 }],
    id = identifier(35001)): DotsGameDefinition => ({ id, name: 'Fictional linked Dots', kind: 'dots', version: 1,
    groupNumber: 1, playerIds: ids, mode: 'linked', linkedGameId: sixes.id, specials });
  const api = { verify: vi.fn().mockResolvedValue(creator), limiter: { check: vi.fn().mockResolvedValue(undefined) }, scores: f.scores };
  /** Reads round scores through the real route wrapper with the given rules query. */
  async function read(query: string) {
    const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/scores?${query}`,
      params: { id: event.id, roundId: f.roundId } });
    return withGameNegotiation(createScoringHandler(() => api, 'scores'))(request,
      new InvocationContext({ invocationId: 'fictional-sixes-linked', logHandler: () => undefined }));
  }
  const saveGames = (games: readonly RoundGameDefinition[], etag: string | null, operation: number, level: 1 | 2 = 2) =>
    runWithSixesSupport(level, () => f.scores.saveGames(creator, event.id, f.roundId, games, etag, identifier(operation)));
  async function save(playerId: string, hole: number, score: HoleScore, operation: number, level: 1 | 2 = 2) {
    const round = await runWithSixesSupport(2, () => f.scores.get(creator, event.id, f.roundId));
    const etag = round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
    return runWithSixesSupport(level, () => f.scores.write(creator, event.id, f.roundId, playerId, hole, score, etag,
      identifier(operation)));
  }
  return { ...f, ids, anchor, second, third, fourth, sixes, dots, read, saveGames, save };
}

describe('Dots linked to Sixes through the API', () => {
  it('saves the link, gives a Walk to the current opponents and settles once at the Sixes stake', async () => {
    const f = await fixture();
    const dots = f.dots();
    const saved = await f.saveGames([f.sixes, dots], null, 35002);
    const gameEtag = saved.round.games?.configuration.etag ?? '';
    // Tee flip A, B, C, D: A + B play C + D for the first six holes.
    const order = { number: 1, gameId: f.sixes.id, gameEtag, order: { playerIds: [f.anchor, f.second, f.third, f.fourth] } };
    const walk = { number: 1, gameId: dots.id, gameEtag, contests: [],
      players: [{ playerId: f.anchor, counts: { walk: 1 }, calls: [] }] };
    await f.save(f.anchor, 1, { kind: 'strokes', strokes: 4, sixes: [order], dots: [walk] }, 35003);
    for (const [index, playerId] of [f.second, f.third, f.fourth].entries()) {
      await f.save(playerId, 1, { kind: 'strokes', strokes: 4 }, 35010 + index);
    }
    const round = await runWithSixesSupport(2, () => f.scores.get(creator, event.id, f.roundId));
    expect(round.sixesLinkedDots).toBe(true);
    const result = round.games?.results.find((entry) => entry.gameId === dots.id);
    expect(result?.dots?.awards.find((award) => award.kind === 'walk')?.recipientIds).toEqual([f.third, f.fourth]);
    const settlement = round.internalSettlements?.find((entry) => entry.gameIds[0] === f.sixes.id);
    expect(settlement?.gameIds).toEqual([f.sixes.id, dots.id]);
    expect(settlement?.stakeMinor).toBe(100);
    expect(settlement?.players.map((player) => player.specialDots)).toEqual([0, 0, 1, 1]);
    expect(round.internalSettlements).toHaveLength(1);
  });

  it('the site that predates linked Dots (sixes=1) still reads plain Sixes, but must refresh for a linked round', async () => {
    const f = await fixture();
    const plain = await f.saveGames([f.sixes], null, 35020);
    const etag = plain.round.games?.configuration.etag ?? null;
    expect((await f.read(sixesOneQuery)).status).toBe(200);
    // A level-1 site may not add the link.
    await expect(f.saveGames([f.sixes, f.dots()], etag, 35021, 1)).rejects.toMatchObject({ status: 426 });
    const linked = await f.saveGames([f.sixes, f.dots()], etag, 35022);
    const response = await f.read(sixesOneQuery);
    expect(response.status).toBe(426);
    expect('jsonBody' in response && response.jsonBody).toEqual({ code: 'SIXES_CLIENT_UPDATE_REQUIRED' });
    expect((await f.read(scoringRulesQuery)).status).toBe(200);
    // Nor may it save a score in the linked round; nothing is stored.
    const before = new Map(f.rows);
    await expect(f.save(f.anchor, 1, { kind: 'strokes', strokes: 4 }, 35023, 1)).rejects.toMatchObject({ status: 426 });
    expect(new Map(f.rows)).toEqual(before);
    expect(linked.round.games?.configuration.games).toHaveLength(2);
  });

  it('refuses an automatic Sweep, which Sixes already owns, but accepts manual Sweep and Assassin', async () => {
    const f = await fixture();
    const automatic = f.dots([{ kind: 'sweep', units: 1 }]);
    await expect(f.saveGames([f.sixes, automatic], null, 35030)).rejects.toMatchObject({ code: 'INCOMPATIBLE_SWEEP_RULES' });
    const manual: DotsGameDefinition = { ...f.dots([{ kind: 'sweep', units: 1 }, { kind: 'assassin', units: 1 }]),
      sweepRule: 'manual-v1' };
    const saved = await f.saveGames([f.sixes, manual], null, 35031);
    expect(saved.round.games?.configuration.games.find((game) => game.id === manual.id)).toEqual(manual);
    // Dropping manual Sweep later would turn it automatic.
    const { sweepRule, ...dropped } = manual;
    void sweepRule;
    await expect(f.saveGames([f.sixes, dropped], saved.round.games?.configuration.etag ?? null, 35032))
      .rejects.toMatchObject({ code: 'INCOMPATIBLE_SWEEP_RULES' });
  });

  it('allows only one Dots game per Sixes game, in the same foursome', async () => {
    const f = await fixture();
    await expect(f.saveGames([f.sixes, f.dots(), f.dots(undefined, identifier(35041))], null, 35040))
      .rejects.toMatchObject({ code: 'INVALID_DOTS_LINK' });
    await expect(f.saveGames([f.sixes, { ...f.dots(), groupNumber: 2 }], null, 35042)).rejects.toMatchObject({ status: 400 });
  });
});
