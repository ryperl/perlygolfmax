import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import type { DotsGameDefinition } from '../../../src/domain/dots.js';
import type { RoundGameDefinition, StablefordGameDefinition } from '../../../src/domain/games.js';
import type { PursePlan } from '../../../src/domain/purse.js';
import type { HoleScore } from '../../../src/domain/scoring.js';
import type { SixesGameDefinition } from '../../../src/domain/sixes.js';
import { stablefordPoints } from '../../../src/domain/stableford.js';
import { isRecord } from '../../../src/contracts/events.js';
import { gameRemovalClientUpdateCode } from '../../../src/contracts/game-removal-negotiation.js';
import { isGameWriteResult, isRoundScores } from '../../../src/contracts/scoring.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithGameRemovalSupport, withGameNegotiation } from '../game-negotiation.js';
import { publicFixture } from '../public-access/test-support.js';
import { TablePurseStore } from '../purse/store.js';
import { gameChangeKey } from './games.js';
import { createScoringHandler } from './handlers.js';

/** The rules query today's live site sends, before games could be deleted. */
const olderBrowserQuery = 'murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1'
  + '&churchyNames=1&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2'
  + '&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1';
const newerBrowserQuery = `${olderBrowserQuery}&gameRemoval=1`;

function stableford(number: number): StablefordGameDefinition {
  return { id: identifier(number), name: `Fictional Stableford ${String(number)}`, preset: 'standard', basis: 'gross',
    handicapAllowancePercent: 95, points: stablefordPoints('standard') };
}

/** A fictional foursome with a saved Stableford game, 3s, and a Dots game linked to the 3s. */
async function fixture() {
  const f = await scoringFixture(4);
  const ids = f.input.playerIds;
  const [anchor = '', second = '', third = '', fourth = ''] = ids;
  const points = stableford(34000);
  const sixes: SixesGameDefinition = { id: identifier(34001), name: 'Fictional 3s', kind: 'sixes', version: 1,
    basis: 'gross', groupNumber: 1, playerIds: ids, rotationHoles: 3, orderMode: 'tee-flip', highLowSweep: true,
    stakeMinor: 100 };
  const linkedDots: DotsGameDefinition = { id: identifier(34002), name: 'Fictional linked Dots', kind: 'dots',
    version: 1, groupNumber: 1, playerIds: ids, mode: 'linked', linkedGameId: sixes.id,
    specials: [{ kind: 'sandy', units: 1 }] };
  const asNewerBrowser = <T>(run: () => T) => runWithGameRemovalSupport(true, run);
  const asOlderBrowser = <T>(run: () => T) => runWithGameRemovalSupport(false, run);
  const saveGames = (games: readonly RoundGameDefinition[], etag: string | null, operation: number) =>
    asNewerBrowser(() => f.scores.saveGames(creator, event.id, f.roundId, games, etag, identifier(operation)));
  const current = () => asNewerBrowser(() => f.scores.get(creator, event.id, f.roundId));
  async function gamesEtag(): Promise<string | null> {
    return (await current()).games?.configuration.etag ?? null;
  }
  async function save(playerId: string, hole: number, score: HoleScore, operation: number) {
    const etag = (await current()).cards.find((card) => card.playerId === playerId)?.etag ?? null;
    return asNewerBrowser(() => f.scores.write(creator, event.id, f.roundId, playerId, hole, score, etag,
      identifier(operation)));
  }
  /** Saves all three games, then hole 1 with the 3s order receipt on the group-first card. */
  async function scoredWithOrder() {
    await saveGames([points, sixes, linkedDots], null, 34010);
    const etag = await gamesEtag() ?? '';
    const order = { number: 1, gameId: sixes.id, gameEtag: etag, order: { playerIds: [fourth, third, second, anchor] } };
    await save(anchor, 1, { kind: 'strokes', strokes: 3, sixes: [order] }, 34011);
    await save(second, 1, { kind: 'strokes', strokes: 4 }, 34012);
  }
  const context = new InvocationContext({ invocationId: 'fictional-game-removal', logHandler: () => undefined });
  const api = { verify: vi.fn().mockResolvedValue(creator), limiter: { check: vi.fn().mockResolvedValue(undefined) },
    scores: f.scores };
  /** Reads round scores through the real route wrapper, as a browser that does or does not ask for game removal. */
  async function read(newer: boolean) {
    const request = new HttpRequest({ method: 'GET',
      url: `https://fictional.example.test/api/scores?${newer ? newerBrowserQuery : olderBrowserQuery}`,
      params: { id: event.id, roundId: f.roundId } });
    return withGameNegotiation(createScoringHandler(() => api, 'scores'))(request, context);
  }
  return { ...f, ids, anchor, second, points, sixes, linkedDots, asNewerBrowser, asOlderBrowser, saveGames,
    current, gamesEtag, save, scoredWithOrder, read };
}

function cardRows(rows: ReadonlyMap<string, unknown>): readonly [string, unknown][] {
  return [...rows.entries()].filter(([key]) => key.includes('|score-card:'));
}

describe('deleting a saved game from a round', () => {
  it('deletes a game before scoring and records the before and after games in the audit', async () => {
    const f = await fixture();
    await f.saveGames([f.points, stableford(34003)], null, 34020);
    const deleted = await f.saveGames([f.points], await f.gamesEtag(), 34021);
    expect(deleted.round.games?.configuration.games).toEqual([f.points]);
    expect(deleted.change.before.map((game) => game.id)).toEqual([f.points.id, identifier(34003)]);
    expect(deleted.change.after).toEqual([f.points]);
    expect(f.rows.has(`${event.id}|${gameChangeKey(f.roundId, identifier(34021))}`)).toBe(true);
    expect(isRoundScores(deleted.round)).toBe(true);
  });

  it('deletes a scored game with its linked Dots, keeping its records on the cards untouched and ignored', async () => {
    const f = await fixture();
    await f.scoredWithOrder();
    const cards = cardRows(f.rows);
    const deleted = await f.saveGames([f.points], await f.gamesEtag(), 34030);
    expect(deleted.round.games?.configuration.games).toEqual([f.points]);
    expect(deleted.round.games?.results.map((result) => result.gameId)).toEqual([f.points.id]);
    expect(deleted.round.internalSettlements ?? []).toEqual([]);
    expect(cardRows(f.rows)).toEqual(cards);
    expect(isRoundScores(deleted.round)).toBe(true);
    // A later raw-only save keeps the deleted game's order receipt rather than rewriting it.
    const edited = await f.save(f.anchor, 1, { kind: 'strokes', strokes: 5 }, 34031);
    expect(edited.change.after.sixes?.[0]?.gameId).toBe(f.sixes.id);
    expect(isRoundScores(edited.round)).toBe(true);
  });

  it('refuses to delete a base game while its linked Dots stays, leaving storage unchanged', async () => {
    const f = await fixture();
    await f.scoredWithOrder();
    const before = new Map(f.rows);
    await expect(f.saveGames([f.points, f.linkedDots], await f.gamesEtag(), 34040))
      .rejects.toMatchObject({ status: 400, code: 'INVALID_DOTS_LINK' });
    expect(new Map(f.rows)).toEqual(before);
    const dotsOnly = await f.saveGames([f.points, f.sixes], await f.gamesEtag(), 34041);
    expect(dotsOnly.round.games?.configuration.games).toEqual([f.points, f.sixes]);
  });

  it('deletes a Churchie game but never converts it to another kind under the same ID', async () => {
    const f = await fixture();
    const churchie: RoundGameDefinition = { id: identifier(34060), name: 'Churchie', kind: 'churchy', version: 3,
      orderMode: 'tee', specials: [], basis: 'net', groupNumber: 1, playerIds: f.ids, amountPerDotMinor: 0, currency: 'USD' };
    await f.saveGames([f.points, churchie], null, 34061);
    const etag = await f.gamesEtag();
    const before = new Map(f.rows);
    await expect(f.saveGames([f.points, { ...stableford(34060) }], etag, 34062))
      .rejects.toMatchObject({ status: 400, code: 'CHURCHY_REQUIRES_NEW_GAME' });
    expect(new Map(f.rows)).toEqual(before);
    const deleted = await f.saveGames([f.points], etag, 34063);
    expect(deleted.round.games?.configuration.games).toEqual([f.points]);
  });

  it('still locks the rules of a scored game that is kept', async () => {
    const f = await fixture();
    await f.scoredWithOrder();
    const changed = { ...f.sixes, rotationHoles: 6 as const };
    await expect(f.saveGames([changed], await f.gamesEtag(), 34050)).rejects.toMatchObject({ code: 'MATCH_SETUP_LOCKED' });
  });
});

describe('deleting every game', () => {
  it('saves an empty list with a revision and audit, then builds a new game on that revision', async () => {
    const f = await fixture();
    await f.saveGames([f.points], null, 34200);
    await f.save(f.anchor, 1, { kind: 'strokes', strokes: 4 }, 34201);
    const emptied = await f.saveGames([], await f.gamesEtag(), 34202);
    expect(emptied.round.games?.configuration.games).toEqual([]);
    expect(emptied.round.games?.configuration.etag).toEqual(expect.any(String));
    expect(emptied.change.before).toEqual([f.points]);
    expect(emptied.change.after).toEqual([]);
    expect(isGameWriteResult(emptied)).toBe(true);
    const read = await f.current();
    expect(isRoundScores(read)).toBe(true);
    // Saving an empty list again has nothing to delete, so it is refused before writing; a retry still replays.
    const rows = new Map(f.rows);
    await expect(f.saveGames([], read.games?.configuration.etag ?? null, 34205))
      .rejects.toMatchObject({ status: 400, code: 'INVALID_GAME_SETUP' });
    expect(new Map(f.rows)).toEqual(rows);
    expect((await f.saveGames([], emptied.change.expectedEtag, 34202)).change).toEqual(emptied.change);
    const rebuilt = await f.saveGames([stableford(34203)], read.games?.configuration.etag ?? null, 34204);
    expect(rebuilt.change.before).toEqual([]);
    expect(isGameWriteResult(rebuilt)).toBe(true);
  });

  it('deletes a base game whose linked Dots is the only other game', async () => {
    const f = await fixture();
    await f.saveGames([f.sixes, f.linkedDots], null, 34210);
    const emptied = await f.saveGames([], await f.gamesEtag(), 34211);
    expect(emptied.round.games?.configuration.games).toEqual([]);
  });

  it('refuses an empty list when nothing was saved, and older browsers on an emptied round before writing', async () => {
    const f = await fixture();
    await expect(f.saveGames([], null, 34220)).rejects.toMatchObject({ status: 400, code: 'INVALID_GAME_SETUP' });
    await f.saveGames([f.points], null, 34221);
    await f.saveGames([], await f.gamesEtag(), 34222);
    const older = await f.read(false);
    expect(older.status).toBe(426);
    expect((await f.read(true)).status).toBe(200);
    const round = await f.current();
    const before = new Map(f.rows);
    await expect(f.asOlderBrowser(() => f.scores.write(creator, event.id, f.roundId, f.second, 1,
      { kind: 'strokes', strokes: 6 }, null, identifier(34223)))).rejects.toMatchObject({ status: 426 });
    await expect(f.asOlderBrowser(() => f.scores.saveGames(creator, event.id, f.roundId, [f.points],
      round.games?.configuration.etag ?? null, identifier(34224)))).rejects.toMatchObject({ status: 426 });
    const purse = new TablePurseStore(f.table, f.workspace, f.scores);
    await expect(f.asOlderBrowser(() => purse.receive(creator, event.id, null, identifier(34225), {})))
      .rejects.toMatchObject({ status: 426, code: gameRemovalClientUpdateCode });
    expect(new Map(f.rows)).toEqual(before);
  });
});

describe('older browsers and deleted games', () => {
  it('reads a round whose deleted game left no records exactly as before', async () => {
    const f = await fixture();
    await f.saveGames([f.points, stableford(34003)], null, 34060);
    await f.saveGames([f.points], await f.gamesEtag(), 34061);
    expect((await f.read(false)).status).toBe(200);
  });

  it('tells an older browser to refresh (426) for a round keeping a deleted game’s records', async () => {
    const f = await fixture();
    await f.scoredWithOrder();
    expect((await f.read(false)).status).toBe(200);
    await f.saveGames([f.points], await f.gamesEtag(), 34070);
    const older = await f.read(false);
    expect(older.status).toBe(426);
    expect('jsonBody' in older && older.jsonBody).toEqual({ code: gameRemovalClientUpdateCode });
    const newer = await f.read(true);
    expect(newer.status).toBe(200);
    expect(isRecord('jsonBody' in newer ? newer.jsonBody : undefined)).toBe(true);
  });

  it('refuses an older browser’s first deletion before writing anything', async () => {
    const f = await fixture();
    await f.scoredWithOrder();
    const etag = await f.gamesEtag();
    const before = new Map(f.rows);
    await expect(f.asOlderBrowser(() => f.scores.saveGames(creator, event.id, f.roundId, [f.points], etag,
      identifier(34075)))).rejects.toMatchObject({ status: 426, code: gameRemovalClientUpdateCode });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('refuses older browsers’ score, game, KP and purse writes before changing anything', async () => {
    const f = await fixture();
    await f.scoredWithOrder();
    await f.saveGames([f.points], await f.gamesEtag(), 34080);
    const round = await f.current();
    const etag = round.games?.configuration.etag ?? null;
    const cardEtag = round.cards.find((card) => card.playerId === f.second)?.etag ?? null;
    const before = new Map(f.rows);
    f.submit.mockClear();
    await expect(f.asOlderBrowser(() => f.scores.write(creator, event.id, f.roundId, f.second, 1,
      { kind: 'strokes', strokes: 6 }, cardEtag, identifier(34081)))).rejects.toMatchObject({ status: 426, code: gameRemovalClientUpdateCode });
    await expect(f.asOlderBrowser(() => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...f.points, name: 'Renamed' }], etag, identifier(34082)))).rejects.toMatchObject({ status: 426, code: gameRemovalClientUpdateCode });
    await expect(f.asOlderBrowser(() => f.scores.receiveGames(creator, event.id, f.roundId,
      { games: [f.points] }, etag, identifier(34083)))).rejects.toMatchObject({ status: 426, code: gameRemovalClientUpdateCode });
    await expect(f.asOlderBrowser(() => f.scores.receiveKp(creator, event.id, f.roundId, {}, null,
      identifier(34084)))).rejects.toMatchObject({ status: 426, code: gameRemovalClientUpdateCode });
    const purse = new TablePurseStore(f.table, f.workspace, f.scores);
    await expect(f.asOlderBrowser(() => purse.receive(creator, event.id, null, identifier(34085), {})))
      .rejects.toMatchObject({ status: 426, code: gameRemovalClientUpdateCode });
    expect(f.submit).not.toHaveBeenCalled();
    expect(new Map(f.rows)).toEqual(before);
  });
});

describe('links to a deleted game', () => {
  it('unbinds the round from the overall Stableford competition, but still refuses converting the bound game', async () => {
    const f = await fixture();
    await f.saveGames([f.points, stableford(34003)], null, 34090);
    const workspace = await f.asNewerBrowser(() => f.workspace.get(creator, event.id));
    const binding = { roundId: f.roundId, gameId: f.points.id };
    await f.asNewerBrowser(() => f.workspace.save(creator, event.id, { ...f.input,
      overallCompetition: { kind: 'stableford', credit: 'individual', roundGames: [binding] } }, workspace.etag));
    const etag = await f.gamesEtag();
    const converted = { id: f.points.id, name: 'Fictional Skins', kind: 'skins' as const, version: 1 as const,
      basis: 'gross' as const, carryovers: false };
    await expect(f.saveGames([converted, stableford(34003)], etag, 34091))
      .rejects.toMatchObject({ code: 'INVALID_OVERALL_GAME' });
    await f.saveGames([stableford(34003)], etag, 34092);
    const after = await f.asNewerBrowser(() => f.workspace.get(creator, event.id));
    expect(after.overallCompetition).toEqual({ kind: 'stableford', credit: 'individual', roundGames: [] });
    // Unrelated setup saves still work; the round now counts as not configured.
    await f.asNewerBrowser(() => f.workspace.save(creator, event.id, { ...f.input, name: 'Renamed' }, after.etag));
  });

  it('keeps a purse prize from a deleted game saved and readable, marked missing until the organizer repairs it', async () => {
    const f = await fixture();
    await f.saveGames([f.points, stableford(34003)], null, 34100);
    const purse = new TablePurseStore(f.table, f.workspace, f.scores);
    const charge = vi.fn().mockResolvedValue(undefined);
    const plan: PursePlan = { eventId: event.id, currency: 'USD', funding: { kind: 'fixed', budgetMinor: 9000 },
      pools: [{ id: identifier(34101), name: 'Fictional round prize', awardUnit: 'per-golfer', tiePolicy: 'pooled',
        source: { kind: 'round-game', roundId: f.roundId, gameId: f.points.id }, prizes: [{ place: 1, amountMinor: 9000 }] }] };
    await f.asNewerBrowser(() => purse.save(creator, event.id, plan, [], null, identifier(34102), charge));
    await f.saveGames([stableford(34003)], await f.gamesEtag(), 34103);
    const view = await f.asNewerBrowser(() => purse.get(creator, event.id, charge));
    expect(view.configuration.plan).toEqual(plan);
    const pool = view.view?.calculation.pools[0];
    expect(pool?.status).toBe('unavailable');
    expect(pool?.issues.map((issue) => issue.code)).toContain('missing-game');
  });
});

describe('who may delete a game', () => {
  it('lets a public visitor delete their own internal game before scoring, never a protected or scored one', async () => {
    const f = await publicFixture();
    const protectedGame = stableford(34110);
    const dots: DotsGameDefinition = { id: identifier(34111), name: 'Fictional public Dots', kind: 'dots', version: 1,
      mode: 'individual', stakeMinor: null, groupNumber: 1, playerIds: f.input.playerIds.slice(0, 4),
      specials: [{ kind: 'sandy', units: 1 }] };
    const asNewer = <T>(run: () => T) => runWithGameRemovalSupport(true, run);
    const base = await asNewer(() => f.scores.saveGames(creator, event.id, f.roundId, [protectedGame], null, identifier(34112)));
    const added = await asNewer(() => f.scores.saveGames(f.actor, event.id, f.roundId, [protectedGame, dots],
      base.round.games?.configuration.etag ?? null, identifier(34113)));
    const etag = added.round.games?.configuration.etag ?? null;
    const before = new Map(f.rows);
    await expect(asNewer(() => f.scores.saveGames(f.actor, event.id, f.roundId, [dots], etag, identifier(34114))))
      .rejects.toMatchObject({ status: 403, code: 'SCORES_OWNER_REQUIRED' });
    expect(new Map(f.rows)).toEqual(before);
    await asNewer(() => f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1, { kind: 'strokes', strokes: 4 },
      null, identifier(34115)));
    await expect(asNewer(() => f.scores.saveGames(f.actor, event.id, f.roundId, [protectedGame], etag, identifier(34116))))
      .rejects.toMatchObject({ code: 'MATCH_SETUP_LOCKED' });
    const fresh = await publicFixture();
    const freshBase = await asNewer(() => fresh.scores.saveGames(creator, event.id, fresh.roundId, [protectedGame],
      null, identifier(34112)));
    const freshAdded = await asNewer(() => fresh.scores.saveGames(fresh.actor, event.id, fresh.roundId,
      [protectedGame, dots], freshBase.round.games?.configuration.etag ?? null, identifier(34113)));
    const removed = await asNewer(() => fresh.scores.saveGames(fresh.actor, event.id, fresh.roundId, [protectedGame],
      freshAdded.round.games?.configuration.etag ?? null, identifier(34117)));
    expect(removed.round.games?.configuration.games).toEqual([protectedGame]);
    expect(removed.change.recordedBy).toEqual(fresh.actor);
  });
});
