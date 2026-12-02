import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition, DotsHoleRecord } from '../../../src/domain/dots.js';
import type { ChurchieGameDefinitionV3, ChurchieSpecialsV3 } from '../../../src/domain/churchie.js';
import { defaultChurchieSpecialSelections } from '../../../src/domain/churchie.js';
import type { RoundGameDefinition } from '../../../src/domain/games.js';
import type { HoleScore, RoundScores } from '../../../src/domain/scoring.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithRotationOrderChangesSupport } from '../game-negotiation.js';
import { TablePurseStore } from '../purse/store.js';

const gameId = identifier(40000);

type RotatingDots = Extract<DotsGameDefinition, { readonly mode: 'rotating' }>;

function rotatingDots(playerIds: readonly string[]): RotatingDots {
  return { id: gameId, name: 'Fictional 3s Dots', kind: 'dots', version: 2, mode: 'rotating', rotationHoles: 3,
    groupNumber: 1, playerIds, specials: [{ kind: 'sandy', units: 1 }], stakeMinor: 100 };
}

function churchie(playerIds: readonly string[], orderMode: 'tee' | 'approach'): ChurchieGameDefinitionV3 {
  return { id: gameId, name: 'Churchie', kind: 'churchy', version: 3, basis: 'net', groupNumber: 1, playerIds,
    currency: 'USD', amountPerDotMinor: 50, orderMode, specials: defaultChurchieSpecialSelections };
}

function gamesEtag(round: RoundScores): string {
  return round.games?.configuration.etag ?? 'missing';
}

function cardEtag(round: RoundScores, playerId: string): string | null {
  return round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
}

/** Runs a store call as the newest browser. */
function newest<T>(run: () => T): T {
  return runWithRotationOrderChangesSupport(true, run);
}

/** A scored round with one game whose P1-P4 order (reversed golfers) was chosen with hole 1, when it has a receipt. */
async function ordered(game: (ids: readonly string[]) => RoundGameDefinition, receipt: (round: RoundScores, order: readonly string[]) => HoleScore) {
  const f = await scoringFixture();
  const definition = game(f.input.playerIds);
  const configured = await newest(() => f.scores.saveGames(creator, event.id, f.roundId, [definition], null, identifier(40001)));
  const reversed = [...f.input.playerIds].reverse();
  const round = (await newest(() => f.scores.write(creator, event.id, f.roundId, f.playerId, 1,
    receipt(configured.round, reversed), null, identifier(40002)))).round;
  return { ...f, definition, round, reversed };
}

function dotsReceipt(round: RoundScores, order: readonly string[]): HoleScore {
  const record: DotsHoleRecord = { number: 1, gameId, gameEtag: gamesEtag(round), players: [], contests: [],
    rotation: { playerIds: order } };
  return { kind: 'strokes', strokes: 4, dots: [record] };
}

function churchieReceipt(round: RoundScores, order: readonly string[]): HoleScore {
  const record: ChurchieSpecialsV3 = { version: 3, gameId, gameEtag: gamesEtag(round), number: 1, players: [], contests: [],
    rotation: { playerIds: order } };
  return { kind: 'strokes', strokes: 4, churchy: record };
}

function dotsSides(round: RoundScores) {
  return round.games?.results[0]?.dots?.rotation?.contexts[0]?.sides;
}

describe('rotating Dots order changed after scoring', () => {
  it('pairs every played hole with the new order and never rewrites the receipt', async () => {
    const f = await ordered(rotatingDots, dotsReceipt);
    const [d = '', c = '', b = '', a = ''] = f.reversed;
    expect(dotsSides(f.round)).toEqual([[d, c], [b, a]]);
    const next = { ...rotatingDots([d, b, c, a]), earlierOrders: [f.reversed] };
    const changed = await newest(() => f.scores.saveGames(creator, event.id, f.roundId, [next], gamesEtag(f.round),
      identifier(40010)));
    expect(changed.change.after).toEqual([next]);
    expect(dotsSides(changed.round)).toEqual([[d, b], [c, a]]);
    expect(changed.round.cards.map((card) => card.holes)).toEqual(f.round.cards.map((card) => card.holes));
  });

  it('refuses a missing or wrong history, and waits for the order chosen on the first hole', async () => {
    const f = await ordered(rotatingDots, dotsReceipt);
    const [d = '', c = '', b = '', a = ''] = f.reversed;
    const before = new Map(f.rows);
    for (const [index, wrong] of [rotatingDots([d, b, c, a]), { ...rotatingDots(f.reversed), earlierOrders: [f.reversed] }].entries()) {
      await expect(newest(() => f.scores.saveGames(creator, event.id, f.roundId, [wrong], gamesEtag(f.round),
        identifier(40020 + index)))).rejects.toMatchObject({ status: 400, code: 'INVALID_DOTS_ORDER_HISTORY' });
    }
    expect(new Map(f.rows)).toEqual(before);
    const g = await scoringFixture();
    const game = rotatingDots(g.input.playerIds);
    const configured = await newest(() => g.scores.saveGames(creator, event.id, g.roundId, [game], null, identifier(40023)));
    await newest(() => g.write(null, 40024));
    const unordered = new Map(g.rows);
    await expect(newest(() => g.scores.saveGames(creator, event.id, g.roundId,
      [{ ...game, playerIds: [...game.playerIds].reverse(), earlierOrders: [game.playerIds] }], gamesEtag(configured.round),
      identifier(40025)))).rejects.toMatchObject({ status: 409, code: 'DOTS_ORDER_PENDING' });
    expect(new Map(g.rows)).toEqual(unordered);
  });

  it('keeps the old lock for an older browser and refuses it before any write once the order changed', async () => {
    const f = await ordered(rotatingDots, dotsReceipt);
    const [d = '', c = '', b = '', a = ''] = f.reversed;
    const next = { ...rotatingDots([d, b, c, a]), earlierOrders: [f.reversed] };
    const before = new Map(f.rows);
    await expect(runWithRotationOrderChangesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [rotatingDots([d, b, c, a])], gamesEtag(f.round), identifier(40030)))).rejects.toMatchObject({ status: 409, code: 'MATCH_SETUP_LOCKED' });
    await expect(runWithRotationOrderChangesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId, [next],
      gamesEtag(f.round), identifier(40031)))).rejects.toMatchObject({ status: 426, code: 'ROTATION_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(before);
    const changed = (await newest(() => f.scores.saveGames(creator, event.id, f.roundId, [next], gamesEtag(f.round),
      identifier(40032)))).round;
    const afterChange = new Map(f.rows);
    const peer = f.input.playerIds[1] ?? '';
    await expect(runWithRotationOrderChangesSupport(false, () => f.scores.write(creator, event.id, f.roundId, peer, 1,
      { kind: 'strokes', strokes: 5 }, cardEtag(changed, peer), identifier(40033))))
      .rejects.toMatchObject({ status: 426, code: 'ROTATION_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    const purse = new TablePurseStore(f.table, f.workspace, f.scores);
    const plan = { eventId: event.id, currency: 'USD' as const, funding: { kind: 'fixed' as const, budgetMinor: 1000 }, pools: [{
      id: identifier(40034), name: 'Fictional prize', source: { kind: 'overall' as const },
      awardUnit: 'per-golfer' as const, tiePolicy: 'pooled' as const, prizes: [{ place: 1, amountMinor: 1000 }],
    }] };
    await expect(runWithRotationOrderChangesSupport(false, () => purse.save(creator, event.id, plan, [], null, identifier(40035),
      () => Promise.resolve()))).rejects.toMatchObject({ status: 426, code: 'ROTATION_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(afterChange);
  });
});

describe('Churchie version 3 order changed after scoring', () => {
  it('changes an approach order chosen on the first hole, keeping the receipt', async () => {
    const f = await ordered((ids) => churchie(ids, 'approach'), churchieReceipt);
    const [d = '', c = '', b = '', a = ''] = f.reversed;
    const next = { ...churchie([d, b, c, a], 'approach'), earlierOrders: [f.reversed] };
    const changed = await newest(() => f.scores.saveGames(creator, event.id, f.roundId, [next], gamesEtag(f.round),
      identifier(40040)));
    expect(changed.round.games?.configuration.games).toEqual([next]);
    expect(changed.round.cards.map((card) => card.holes)).toEqual(f.round.cards.map((card) => card.holes));
  });

  it('changes a tee order from its saved player order, but keeps the mode and foursome locked', async () => {
    const f = await scoringFixture();
    const game = churchie(f.input.playerIds, 'tee');
    const configured = await newest(() => f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(40050)));
    await newest(() => f.write(null, 40051));
    const before = new Map(f.rows);
    await expect(newest(() => f.scores.saveGames(creator, event.id, f.roundId, [{ ...game, orderMode: 'approach' as const }],
      gamesEtag(configured.round), identifier(40052)))).rejects.toMatchObject({ status: 409, code: 'CHURCHY_SETUP_LOCKED' });
    await expect(newest(() => f.scores.saveGames(creator, event.id, f.roundId, [{ ...game, playerIds: [...game.playerIds].reverse() }],
      gamesEtag(configured.round), identifier(40053)))).rejects.toMatchObject({ status: 400, code: 'INVALID_CHURCHY_ORDER_HISTORY' });
    await expect(runWithRotationOrderChangesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...game, playerIds: [...game.playerIds].reverse() }], gamesEtag(configured.round), identifier(40054))))
      .rejects.toMatchObject({ status: 409, code: 'CHURCHY_SETUP_LOCKED' });
    expect(new Map(f.rows)).toEqual(before);
    const reversed = { ...game, playerIds: [...game.playerIds].reverse(), earlierOrders: [game.playerIds] };
    const changed = await newest(() => f.scores.saveGames(creator, event.id, f.roundId, [reversed], gamesEtag(configured.round),
      identifier(40055)));
    expect(changed.round.games?.configuration.games).toEqual([reversed]);
  });
});
