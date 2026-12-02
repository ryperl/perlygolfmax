import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { WolfGameDefinition, WolfHoleRecord } from '../../../src/domain/wolf.js';
import type { RoundScores } from '../../../src/domain/scoring.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { publicFixture } from '../public-access/test-support.js';
import { testerFixture } from '../test-access/test-support.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithWolfOrderChangesSupport } from '../game-negotiation.js';
import { TablePurseStore } from '../purse/store.js';

const gameId = identifier(39400);

/** Earned Wolf rotating the four golfers in the order given. */
function earnedWolf(playerIds: readonly string[]): WolfGameDefinition {
  return { id: gameId, name: 'Fictional Wolf', kind: 'wolf', version: 2, stakeMinor: 100, basis: 'gross',
    groupNumber: 1, playerIds, allowPig: false };
}

/** The same game with its first two Wolves swapped and the order in use until now kept as history. */
function swapped(game: WolfGameDefinition, history = true): WolfGameDefinition {
  const [first, second, ...rest] = game.playerIds;
  return { ...game, playerIds: [second ?? '', first ?? '', ...rest], ...(history ? { earlierOrders: [game.playerIds] } : {}) };
}

function gamesEtag(round: RoundScores): string {
  return round.games?.configuration.etag ?? 'missing';
}

function cardEtag(round: RoundScores, playerId: string): string | null {
  return round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
}

function blind(round: RoundScores, number: number, orderVersion?: number): WolfHoleRecord {
  return { number, choice: { gameId, gameEtag: gamesEtag(round), mode: 'blind',
    ...(orderVersion === undefined ? {} : { orderVersion }) } };
}

function wolfHoles(round: RoundScores) {
  return round.games?.results[0]?.wolf?.holes ?? [];
}

/** A scored round where the group-first golfer recorded Blind Wolf on holes 1 to 3. */
async function declaredWolf() {
  const f = await scoringFixture();
  const game = earnedWolf(f.input.playerIds);
  let round = (await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(39401))).round;
  for (const hole of [1, 2, 3]) {
    round = (await f.scores.write(creator, event.id, f.roundId, f.playerId, hole,
      { kind: 'strokes', strokes: 4, wolf: [blind(round, hole)] }, cardEtag(round, f.playerId), identifier(39401 + hole))).round;
  }
  return { ...f, game, round };
}

async function changeOrder(f: Awaited<ReturnType<typeof declaredWolf>>, operation: number) {
  return runWithWolfOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [swapped(f.game)],
    gamesEtag(f.round), identifier(operation)));
}

describe('earned Wolf order changed after scoring', () => {
  it('keeps choices whose Wolf is unchanged and holds the others for review, never rewriting cards', async () => {
    const f = await declaredWolf();
    const cardsBefore = f.round.cards;
    const changed = await changeOrder(f, 39410);
    expect(changed.change.before).toEqual([f.game]);
    expect(changed.change.after).toEqual([swapped(f.game)]);
    const holes = wolfHoles(changed.round).filter((hole) => hole.number <= 3);
    expect(holes.map((hole) => [hole.wolfId, hole.earlierOrderChoice ?? false])).toEqual([
      [f.input.playerIds[1], true], [f.input.playerIds[0], true], [f.input.playerIds[2], false],
    ]);
    expect(holes[2]?.mode).toBe('blind');
    expect(changed.round.cards.map((card) => card.holes)).toEqual(cardsBefore.map((card) => card.holes));
  });

  it('lets a held hole be declared again under the new order, but keeps counted choices locked', async () => {
    const f = await declaredWolf();
    const changed = (await changeOrder(f, 39420)).round;
    const redeclared = await runWithWolfOrderChangesSupport(true, () => f.scores.write(creator, event.id, f.roundId,
      f.playerId, 1, { kind: 'strokes', strokes: 4, wolf: [blind(changed, 1, 1)] }, cardEtag(changed, f.playerId),
      identifier(39421)));
    expect(redeclared.change.before.wolf?.[0]?.choice.orderVersion).toBeUndefined();
    expect(redeclared.change.after.wolf?.[0]).toMatchObject({ choice: { mode: 'blind', orderVersion: 1 }, recordedLate: true });
    expect(wolfHoles(redeclared.round)[0]).toMatchObject({ wolfId: f.input.playerIds[1], mode: 'blind' });
    const before = new Map(f.rows);
    const partner: WolfHoleRecord = { number: 3, choice: { gameId, gameEtag: gamesEtag(changed), mode: 'partner',
      partnerId: f.input.playerIds[3] ?? '', orderVersion: 1 } };
    await expect(runWithWolfOrderChangesSupport(true, () => f.scores.write(creator, event.id, f.roundId, f.playerId, 3,
      { kind: 'strokes', strokes: 4, wolf: [partner] }, cardEtag(redeclared.round, f.playerId), identifier(39422))))
      .rejects.toMatchObject({ status: 409, code: 'WOLF_CHOICE_LOCKED' });
    // A new choice must say it was made under the current order.
    await expect(runWithWolfOrderChangesSupport(true, () => f.scores.write(creator, event.id, f.roundId, f.playerId, 4,
      { kind: 'strokes', strokes: 4, wolf: [blind(changed, 4)] }, cardEtag(redeclared.round, f.playerId), identifier(39423))))
      .rejects.toMatchObject({ status: 409, code: 'MATCH_SETUP_CHANGED' });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('refuses a missing or wrong order history and leaves storage unchanged', async () => {
    const f = await declaredWolf();
    const reversedHistory = { ...swapped(f.game), earlierOrders: [[...f.game.playerIds].reverse()] };
    for (const [index, wrong] of [swapped(f.game, false), reversedHistory,
      { ...f.game, earlierOrders: [f.game.playerIds] }].entries()) {
      const before = new Map(f.rows);
      await expect(runWithWolfOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [wrong],
        gamesEtag(f.round), identifier(39430 + index)))).rejects.toMatchObject({ status: 400, code: 'INVALID_WOLF_ORDER_HISTORY' });
      expect(new Map(f.rows)).toEqual(before);
    }
  });

  it('waits for a first-tee order to be chosen before it can change', async () => {
    const f = await scoringFixture();
    const firstTee = { ...earnedWolf(f.input.playerIds), orderMode: 'first-tee-v1' as const };
    const configured = await f.scores.saveGames(creator, event.id, f.roundId, [firstTee], null, identifier(39440));
    await f.write(null, 39442);
    const before = new Map(f.rows);
    await expect(runWithWolfOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...swapped(firstTee, false), earlierOrders: [f.input.playerIds] }], gamesEtag(configured.round),
      identifier(39443)))).rejects.toMatchObject({ status: 409, code: 'WOLF_ORDER_PENDING' });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('keeps legacy Wolf fully locked', async () => {
    const f = await scoringFixture();
    const legacy: WolfGameDefinition = { id: identifier(39441), name: 'Fictional legacy Wolf', kind: 'wolf', version: 1,
      basis: 'gross', groupNumber: 1, playerIds: f.input.playerIds, allowPig: false };
    const configured = await f.scores.saveGames(creator, event.id, f.roundId, [legacy], null, identifier(39445));
    await f.write(null, 39446);
    const before = new Map(f.rows);
    await expect(runWithWolfOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...legacy, playerIds: [...legacy.playerIds].reverse() }], gamesEtag(configured.round),
      identifier(39444)))).rejects.toMatchObject({ status: 409, code: 'MATCH_SETUP_LOCKED' });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('keeps the old lock for an older browser and refuses it before any write once the order changed', async () => {
    const f = await declaredWolf();
    const before = new Map(f.rows);
    await expect(runWithWolfOrderChangesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [swapped(f.game, false)], gamesEtag(f.round), identifier(39450)))).rejects.toMatchObject({ status: 409, code: 'MATCH_SETUP_LOCKED' });
    await expect(runWithWolfOrderChangesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [swapped(f.game)], gamesEtag(f.round), identifier(39451))))
      .rejects.toMatchObject({ status: 426, code: 'WOLF_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(before);
    const changed = (await changeOrder(f, 39452)).round;
    const afterChange = new Map(f.rows);
    const peer = f.input.playerIds[1] ?? '';
    await expect(runWithWolfOrderChangesSupport(false, () => f.scores.write(creator, event.id, f.roundId, peer, 1,
      { kind: 'strokes', strokes: 5 }, cardEtag(changed, peer), identifier(39453))))
      .rejects.toMatchObject({ status: 426, code: 'WOLF_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    await expect(runWithWolfOrderChangesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...swapped(f.game), stakeMinor: 50 }], gamesEtag(changed), identifier(39454))))
      .rejects.toMatchObject({ status: 426, code: 'WOLF_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    const purse = new TablePurseStore(f.table, f.workspace, f.scores);
    const plan = { eventId: event.id, currency: 'USD' as const, funding: { kind: 'fixed' as const, budgetMinor: 1000 }, pools: [{
      id: identifier(39455), name: 'Fictional prize', source: { kind: 'overall' as const },
      awardUnit: 'per-golfer' as const, tiePolicy: 'pooled' as const, prizes: [{ place: 1, amountMinor: 1000 }],
    }] };
    await expect(runWithWolfOrderChangesSupport(false, () => purse.save(creator, event.id, plan, [], null, identifier(39456),
      () => Promise.resolve()))).rejects.toMatchObject({ status: 426, code: 'WOLF_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(afterChange);
  });

  it('refuses an older browser whose round only keeps such choices from a deleted Wolf game', async () => {
    const f = await declaredWolf();
    const changed = (await changeOrder(f, 39460)).round;
    const redeclared = (await runWithWolfOrderChangesSupport(true, () => f.scores.write(creator, event.id, f.roundId,
      f.playerId, 1, { kind: 'strokes', strokes: 4, wolf: [blind(changed, 1, 1)] }, cardEtag(changed, f.playerId),
      identifier(39461)))).round;
    const emptied = await runWithWolfOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [],
      gamesEtag(redeclared), identifier(39462)));
    const before = new Map(f.rows);
    const peer = f.input.playerIds[1] ?? '';
    await expect(runWithWolfOrderChangesSupport(false, () => f.scores.write(creator, event.id, f.roundId, peer, 2,
      { kind: 'strokes', strokes: 5 }, cardEtag(emptied.round, peer), identifier(39463))))
      .rejects.toMatchObject({ status: 426, code: 'WOLF_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    // A staged game save is refused before its first part is stored, too.
    const bytes = Buffer.from(JSON.stringify({ games: [] }));
    const upload = { id: identifier(39464), bytes: bytes.length, parts: 1, sha256: createHash('sha256').update(bytes).digest('hex') };
    await expect(runWithWolfOrderChangesSupport(false, () => f.scores.receiveGames(creator, event.id, f.roundId,
      { privateUpload: { ...upload, index: 0, content: bytes.toString('base64') } }, gamesEtag(emptied.round), identifier(39465))))
      .rejects.toMatchObject({ status: 426, code: 'WOLF_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('leaves legacy testers scoring raw strokes after the order changes, since they never see Wolf', async () => {
    const f = await testerFixture();
    const game = earnedWolf(f.input.playerIds.slice(0, 4));
    await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(39480));
    const anchor = f.input.playerIds[0] ?? '';
    const scored = await f.scores.write(creator, event.id, f.roundId, anchor, 1, { kind: 'strokes', strokes: 4 }, null,
      identifier(39481));
    const changed = await runWithWolfOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [swapped(game)],
      gamesEtag(scored.round), identifier(39482)));
    const tester = await runWithWolfOrderChangesSupport(false, () => f.scores.write(f.actor, event.id, f.roundId, f.playerId, 2,
      { kind: 'strokes', strokes: 4 }, cardEtag(changed.round, f.playerId), identifier(39483)));
    expect(tester.change.after).toEqual({ kind: 'strokes', strokes: 4 });
  });

  it('keeps the order with the organizer in an organizer-run event once scoring starts', async () => {
    const f = await publicFixture();
    const game = earnedWolf(f.input.playerIds.slice(0, 4));
    const configured = await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(39470));
    await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1, { kind: 'strokes', strokes: 4 }, null, identifier(39471));
    const before = new Map(f.rows);
    await expect(runWithWolfOrderChangesSupport(true, () => f.scores.saveGames(f.actor, event.id, f.roundId, [swapped(game)],
      gamesEtag(configured.round), identifier(39472)))).rejects.toMatchObject({ status: 409 });
    expect(new Map(f.rows)).toEqual(before);
  });
});
