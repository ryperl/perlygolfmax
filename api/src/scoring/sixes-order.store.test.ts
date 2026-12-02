import { describe, expect, it } from 'vitest';
import type { SixesGameDefinition, SixesHoleRecord } from '../../../src/domain/sixes.js';
import type { RoundScores } from '../../../src/domain/scoring.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithSixesOrderChangesSupport } from '../game-negotiation.js';
import { TablePurseStore } from '../purse/store.js';

const gameId = identifier(39800);

function sixes(playerIds: readonly string[]): SixesGameDefinition {
  return { id: gameId, name: 'Fictional Sixes', kind: 'sixes', version: 1, basis: 'gross', groupNumber: 1, playerIds,
    rotationHoles: 6, orderMode: 'tee-flip', highLowSweep: false, stakeMinor: 100 };
}

/** Runs a store call as the newest browser: Sixes itself is negotiated, so the fixture needs it too. */
function newest<T>(run: () => T): T {
  return runWithSixesOrderChangesSupport(true, run);
}

function gamesEtag(round: RoundScores): string {
  return round.games?.configuration.etag ?? 'missing';
}

function cardEtag(round: RoundScores, playerId: string): string | null {
  return round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
}

function sides(round: RoundScores, hole = 1) {
  return round.games?.results[0]?.sixes?.holes.find((entry) => entry.number === hole)?.sides;
}

/** A scored Sixes round whose P1-P4 order (reversed) was saved with hole 1. */
async function orderedSixes() {
  const f = await scoringFixture();
  const game = sixes(f.input.playerIds);
  const configured = await newest(() => f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(39801)));
  const reversed = [...f.input.playerIds].reverse();
  const receipt: SixesHoleRecord = { number: 1, gameId, gameEtag: gamesEtag(configured.round), order: { playerIds: reversed } };
  const round = (await newest(() => f.scores.write(creator, event.id, f.roundId, f.playerId, 1,
    { kind: 'strokes', strokes: 4, sixes: [receipt] }, null, identifier(39802)))).round;
  return { ...f, game, round, reversed, receipt };
}

/** The game with the given P1-P4 order, after the order chosen on the first hole. */
function reordered(f: Awaited<ReturnType<typeof orderedSixes>>, playerIds: readonly string[]): SixesGameDefinition {
  return { ...f.game, playerIds, earlierOrders: [f.reversed] };
}

describe('Sixes order changed after scoring', () => {
  it('recalculates every played hole with the new order and never rewrites the receipt', async () => {
    const f = await orderedSixes();
    const [d = '', c = '', b = '', a = ''] = f.reversed;
    expect(sides(f.round)).toEqual([[d, c], [b, a]]);
    const next = reordered(f, [d, b, c, a]);
    const changed = await runWithSixesOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [next],
      gamesEtag(f.round), identifier(39810)));
    expect(changed.change.before).toEqual([f.game]);
    expect(changed.change.after).toEqual([next]);
    expect(sides(changed.round)).toEqual([[d, b], [c, a]]);
    expect(changed.round.cards.map((card) => card.holes)).toEqual(f.round.cards.map((card) => card.holes));
  });

  it('refuses a missing, wrong or repeated order history and leaves storage unchanged', async () => {
    const f = await orderedSixes();
    const [d = '', c = '', b = '', a = ''] = f.reversed;
    const wrong = [{ ...f.game, playerIds: [d, b, c, a] }, { ...reordered(f, [d, b, c, a]), earlierOrders: [f.game.playerIds] },
      reordered(f, f.reversed)];
    for (const [index, game] of wrong.entries()) {
      const before = new Map(f.rows);
      await expect(runWithSixesOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [game],
        gamesEtag(f.round), identifier(39820 + index)))).rejects.toMatchObject({ status: 400, code: 'INVALID_SIXES_ORDER_HISTORY' });
      expect(new Map(f.rows)).toEqual(before);
    }
  });

  it('waits for the order to be chosen on the first hole, and keeps the rotation locked', async () => {
    const f = await scoringFixture();
    const game = sixes(f.input.playerIds);
    const configured = await newest(() => f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(39830)));
    await newest(() => f.write(null, 39831));
    const before = new Map(f.rows);
    await expect(runWithSixesOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...game, playerIds: [...game.playerIds].reverse(), earlierOrders: [game.playerIds] }], gamesEtag(configured.round),
      identifier(39832)))).rejects.toMatchObject({ status: 409, code: 'SIXES_ORDER_PENDING' });
    await expect(runWithSixesOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...game, rotationHoles: 3 as const }], gamesEtag(configured.round), identifier(39833))))
      .rejects.toMatchObject({ status: 409, code: 'MATCH_SETUP_LOCKED' });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('keeps the old lock for an older browser and refuses it before any write once the order changed', async () => {
    const f = await orderedSixes();
    const [d = '', c = '', b = '', a = ''] = f.reversed;
    const before = new Map(f.rows);
    await expect(runWithSixesOrderChangesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...f.game, playerIds: [d, b, c, a] }], gamesEtag(f.round), identifier(39840))))
      .rejects.toMatchObject({ status: 409, code: 'MATCH_SETUP_LOCKED' });
    await expect(runWithSixesOrderChangesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [reordered(f, [d, b, c, a])], gamesEtag(f.round), identifier(39841))))
      .rejects.toMatchObject({ status: 426, code: 'SIXES_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(before);
    const changed = (await runWithSixesOrderChangesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [reordered(f, [d, b, c, a])], gamesEtag(f.round), identifier(39842)))).round;
    const afterChange = new Map(f.rows);
    const peer = f.input.playerIds[1] ?? '';
    await expect(runWithSixesOrderChangesSupport(false, () => f.scores.write(creator, event.id, f.roundId, peer, 1,
      { kind: 'strokes', strokes: 5 }, cardEtag(changed, peer), identifier(39843))))
      .rejects.toMatchObject({ status: 426, code: 'SIXES_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    const purse = new TablePurseStore(f.table, f.workspace, f.scores);
    const plan = { eventId: event.id, currency: 'USD' as const, funding: { kind: 'fixed' as const, budgetMinor: 1000 }, pools: [{
      id: identifier(39844), name: 'Fictional prize', source: { kind: 'overall' as const },
      awardUnit: 'per-golfer' as const, tiePolicy: 'pooled' as const, prizes: [{ place: 1, amountMinor: 1000 }],
    }] };
    await expect(runWithSixesOrderChangesSupport(false, () => purse.save(creator, event.id, plan, [], null, identifier(39845),
      () => Promise.resolve()))).rejects.toMatchObject({ status: 426, code: 'SIXES_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(afterChange);
  });
});
