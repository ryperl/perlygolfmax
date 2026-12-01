import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import type { SixesGameDefinition, SixesHoleRecord } from '../../../src/domain/sixes.js';
import { roundGameKinds } from '../../../src/domain/games.js';
import type { RoundGameDefinition } from '../../../src/domain/games.js';
import type { HoleScore } from '../../../src/domain/scoring.js';
import { isRecord } from '../../../src/contracts/events.js';
import { sixesQuery } from '../../../src/contracts/sixes-negotiation.js';
import { ninesQuery } from '../../../src/contracts/nines-negotiation.js';
import { ballDropQuery } from '../../../src/contracts/ball-drop-negotiation.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithSixesSupport, withGameNegotiation } from '../game-negotiation.js';
import { createScoringHandler } from './handlers.js';
import { TablePurseStore } from '../purse/store.js';

/** Exactly the rules query the live website sends before Sixes, including Nines and Ball Drop 3 Net. */
const olderBrowserQuery = 'murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1&churchyNames=1'
  + `&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&${ninesQuery}&${ballDropQuery}`;
const newerBrowserQuery = `${olderBrowserQuery}&${sixesQuery}`;

async function fixture() {
  const f = await scoringFixture(4);
  const ids = f.input.playerIds;
  const [anchor = '', second = '', third = '', fourth = ''] = ids;
  const game: SixesGameDefinition = { id: identifier(33000), name: 'Fictional 3s', kind: 'sixes', version: 1,
    basis: 'gross', groupNumber: 1, playerIds: ids, rotationHoles: 3, orderMode: 'tee-flip', highLowSweep: true,
    stakeMinor: 100 };
  const api = { verify: vi.fn().mockResolvedValue(creator), limiter: { check: vi.fn().mockResolvedValue(undefined) }, scores: f.scores };
  const context = new InvocationContext({ invocationId: 'fictional-sixes', logHandler: () => undefined });
  /** Reads round scores through the real route wrapper, as a browser that does or does not ask for Sixes. */
  async function read(asksForSixes: boolean) {
    const query = `?${asksForSixes ? newerBrowserQuery : olderBrowserQuery}`;
    const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/scores${query}`,
      params: { id: event.id, roundId: f.roundId } });
    return withGameNegotiation(createScoringHandler(() => api, 'scores'))(request, context);
  }
  const saveGames = (games: readonly RoundGameDefinition[], etag: string | null, operation: number) =>
    runWithSixesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, games, etag, identifier(operation)));
  /** The current card revision for one golfer, needed for the next conditional save. */
  async function cardEtag(playerId: string): Promise<string | null> {
    const round = await runWithSixesSupport(true, () => f.scores.get(creator, event.id, f.roundId));
    return round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
  }
  async function save(playerId: string, hole: number, score: HoleScore, operation: number) {
    const etag = await cardEtag(playerId);
    return runWithSixesSupport(true, () => f.scores.write(creator, event.id, f.roundId, playerId, hole, score, etag,
      identifier(operation)));
  }
  function order(gameEtag: string, playerIds: readonly string[] = [fourth, third, second, anchor], number = 1): SixesHoleRecord {
    return { number, gameId: game.id, gameEtag, order: { playerIds } };
  }
  return { ...f, ids, anchor, second, third, fourth, game, read, saveGames, save, order };
}

function body(result: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>['read']>>): Record<string, unknown> {
  const value: unknown = 'jsonBody' in result ? result.jsonBody : undefined;
  if (!isRecord(value)) throw new Error('Expected a JSON body.');
  return value;
}

describe('Sixes through the API, without disturbing older browsers', () => {
  it('a round without Sixes reads exactly as before for older browsers; only new browsers see sixes advertised', async () => {
    const f = await fixture();
    const older = body(await f.read(false));
    const newer = body(await f.read(true));
    expect(older.supportedGameKinds).toEqual(roundGameKinds.filter((kind) => kind !== 'sixes'));
    expect(newer.supportedGameKinds).toEqual(roundGameKinds);
    expect({ ...newer, supportedGameKinds: older.supportedGameKinds }).toEqual(older);
  });

  it('an older browser reading a round with Sixes is told to refresh (426), never sent data it would reject', async () => {
    const f = await fixture();
    await f.saveGames([f.game], null, 33001);
    const response = await f.read(false);
    expect(response.status).toBe(426);
    expect('jsonBody' in response && response.jsonBody).toEqual({ code: 'SIXES_CLIENT_UPDATE_REQUIRED' });
    expect((await f.read(true)).status).toBe(200);
  });

  it('an older browser cannot save a score, games or a purse change on a round with Sixes', async () => {
    const f = await fixture();
    const saved = await f.saveGames([f.game], null, 33002);
    const before = new Map(f.rows);
    await expect(runWithSixesSupport(false, () => f.scores.write(creator, event.id, f.roundId, f.anchor, 1,
      { kind: 'strokes', strokes: 4 }, null, identifier(33003)))).rejects.toMatchObject({ status: 426 });
    await expect(runWithSixesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...f.game, name: 'Renamed' }], saved.round.games?.configuration.etag ?? null, identifier(33004))))
      .rejects.toMatchObject({ status: 426 });
    const purse = new TablePurseStore(f.table, f.workspace, f.scores);
    await expect(runWithSixesSupport(false, () => purse.receive(creator, event.id, null, identifier(33005), {})))
      .rejects.toMatchObject({ status: 426 });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('refuses Sixes unless the saved group has exactly the game’s four golfers', async () => {
    const f = await fixture();
    const stranger = identifier(209);
    await expect(f.saveGames([{ ...f.game, playerIds: [...f.ids.slice(0, 3), stranger] }], null, 33006))
      .rejects.toMatchObject({ status: 400 });
  });

  it('locks Sixes rules once scoring starts, but lets the stake change and reprice the round', async () => {
    const f = await fixture();
    const saved = await f.saveGames([f.game], null, 33007);
    await f.save(f.anchor, 1, { kind: 'strokes', strokes: 4 }, 33008);
    const etag = saved.round.games?.configuration.etag ?? null;
    const otherRotation = { ...f.game, rotationHoles: f.game.rotationHoles === 6 ? 3 as const : 6 as const };
    await expect(f.saveGames([otherRotation], etag, 33009)).rejects.toMatchObject({ code: 'MATCH_SETUP_LOCKED' });
    const repriced = await f.saveGames([{ ...f.game, stakeMinor: 500 }], etag, 33010);
    expect(repriced.round.games?.configuration.games).toEqual([{ ...f.game, stakeMinor: 500 }]);
  });
});

describe('Sixes before the first score', () => {
  it('refuses a raw first score while the saved Sixes foursome is stale, so setup can still be repaired', async () => {
    const f = await fixture();
    await f.saveGames([f.game], null, 33200);
    // The organizer regroups the golfers before anyone scores: the Sixes foursome no longer exists.
    const workspace = await runWithSixesSupport(true, () => f.workspace.get(creator, event.id));
    const regrouped = { ...f.input, rounds: f.input.rounds.map((round) => ({ ...round,
      groups: [{ number: 1, playerIds: f.ids.slice(0, 3) }, { number: 2, playerIds: f.ids.slice(3) }] })) };
    await runWithSixesSupport(true, () => f.workspace.save(creator, event.id, regrouped, workspace.etag));
    const before = new Map(f.rows);
    await expect(f.save(f.anchor, 1, { kind: 'strokes', strokes: 4 }, 33201))
      .rejects.toMatchObject({ code: 'MATCH_SETUP_CHANGED' });
    expect(new Map(f.rows)).toEqual(before);
  });
});

describe('Sixes order receipt writes', () => {
  it('saves the order once on the group-first card with the first played hole, then scores and settles', async () => {
    const f = await fixture();
    const saved = await f.saveGames([f.game], null, 33100);
    const etag = saved.round.games?.configuration.etag ?? '';
    const result = await f.save(f.anchor, 1, { kind: 'strokes', strokes: 3, sixes: [f.order(etag)] }, 33101);
    expect(result.change.after.sixes).toEqual([f.order(etag)]);
    // Order D, C, B, A: first teams D + C vs B + A.
    for (const [index, [playerId, strokes]] of ([[f.second, 5], [f.third, 4], [f.fourth, 6]] as const).entries()) {
      await f.save(playerId, 1, { kind: 'strokes', strokes }, 33102 + index);
    }
    const round = await runWithSixesSupport(true, () => f.scores.get(creator, event.id, f.roundId));
    const sixes = round.games?.results.find((entry) => entry.gameId === f.game.id)?.sixes;
    const hole = sixes?.holes.find((entry) => entry.number === 1);
    expect(hole?.sides).toEqual([[f.fourth, f.third], [f.second, f.anchor]]);
    // B + A (5, 3) vs D + C (6, 4): both contests and the Sweep go to B + A.
    expect(hole?.points.map((entry) => [entry.playerId, entry.points])).toEqual([
      [f.anchor, 3], [f.second, 3], [f.third, 0], [f.fourth, 0],
    ]);
    const settlement = round.internalSettlements?.find((entry) => entry.gameIds[0] === f.game.id);
    expect(settlement?.gameIds).toEqual([f.game.id]);
    // Only hole 1 is scored, so the money is projected: (4 x 3 - 6) x $1.00 = +$6.00 for A and B.
    expect(settlement?.status).toBe('projected');
    expect(settlement?.players.map((player) => player.netMinor)).toEqual([600, 600, -600, -600]);
  });

  it('marks a recovered order late when the group already had scores, and keeps it through raw-only edits', async () => {
    const f = await fixture();
    const saved = await f.saveGames([f.game], null, 33110);
    const etag = saved.round.games?.configuration.etag ?? '';
    await f.save(f.second, 1, { kind: 'strokes', strokes: 4 }, 33111);
    const late = await f.save(f.anchor, 1, { kind: 'strokes', strokes: 4, sixes: [f.order(etag)] }, 33112);
    expect(late.change.after.sixes?.[0]?.order.recordedLate).toBe(true);
    const edited = await f.save(f.anchor, 1, { kind: 'strokes', strokes: 5 }, 33113);
    expect(edited.change.after.sixes).toEqual(late.change.after.sixes);
    const cleared = await f.save(f.anchor, 1, { kind: 'unplayed' }, 33114);
    expect(cleared.change.after.sixes).toEqual(late.change.after.sixes);
  });

  it('refuses a replacement order, an order on another hole or card, and a client-claimed late marker', async () => {
    const f = await fixture();
    const saved = await f.saveGames([f.game], null, 33120);
    const etag = saved.round.games?.configuration.etag ?? '';
    await expect(f.save(f.second, 1, { kind: 'strokes', strokes: 4, sixes: [f.order(etag)] }, 33121))
      .rejects.toMatchObject({ code: 'SIXES_SETUP_CHANGED' });
    const claimed = { ...f.order(etag), order: { playerIds: f.order(etag).order.playerIds, recordedLate: true as const } };
    await expect(f.save(f.anchor, 1, { kind: 'strokes', strokes: 4, sixes: [claimed] }, 33122))
      .rejects.toMatchObject({ code: 'INVALID_SIXES_ORDER' });
    await expect(f.save(f.anchor, 1, { kind: 'strokes', strokes: 4, sixes: [f.order('stale-revision')] }, 33123))
      .rejects.toMatchObject({ code: 'SIXES_SETUP_CHANGED' });
    await f.save(f.anchor, 1, { kind: 'strokes', strokes: 4, sixes: [f.order(etag)] }, 33124);
    await expect(f.save(f.anchor, 1, { kind: 'strokes', strokes: 4,
      sixes: [f.order(etag, f.ids)] }, 33125)).rejects.toMatchObject({ code: 'SIXES_ORDER_CONFLICT' });
    await expect(f.save(f.anchor, 2, { kind: 'strokes', strokes: 4,
      sixes: [f.order(etag, undefined, 2)] }, 33126)).rejects.toMatchObject({ code: 'SIXES_ORDER_CONFLICT' });
  });

  it('refuses an order on a later hole when the group’s first played hole has none', async () => {
    const f = await fixture();
    const saved = await f.saveGames([f.game], null, 33130);
    const etag = saved.round.games?.configuration.etag ?? '';
    await f.save(f.anchor, 1, { kind: 'strokes', strokes: 4 }, 33131);
    await expect(f.save(f.anchor, 2, { kind: 'strokes', strokes: 4, sixes: [f.order(etag, undefined, 2)] }, 33132))
      .rejects.toMatchObject({ code: 'SIXES_SETUP_CHANGED' });
  });
});
