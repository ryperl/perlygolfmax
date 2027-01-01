import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import { isRoundScores } from '../../../src/contracts/scoring.js';
import { wolfDeclineClientUpdateCode } from '../../../src/contracts/wolf-decline-negotiation.js';
import type { HoleScore, RoundScores } from '../../../src/domain/scoring.js';
import type { WolfGameDefinition, WolfHoleChoice } from '../../../src/domain/wolf.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithWolfDeclineSupport, withGameNegotiation } from '../game-negotiation.js';
import { createPublicHandler } from '../public-access/handlers.js';
import { publicFixture } from '../public-access/test-support.js';
import { TableQuickRoundStore } from '../quick-round/store.js';

const refused = { status: 426, code: wolfDeclineClientUpdateCode };

/** Every marker a browser sent before a partner could decline. */
const olderQuery = 'murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1&churchyNames=1'
  + '&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2'
  + '&ballDrop=2&sixes=2&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1'
  + '&sixesOrderChanges=1&rotationOrderChanges=1&nassauTurnPress=1&nassauDots=1&hoganMurphy=1';

function cardEtag(round: RoundScores, playerId: string): string | null {
  return round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
}

/** A foursome's Wolf game; the group-first golfer is Wolf on hole 1. */
async function fixture(version: 1 | 2 = 2) {
  const f = await publicFixture();
  const playerIds = f.input.playerIds.slice(0, 4);
  const game: WolfGameDefinition = { id: identifier(44000), name: 'Fictional Wolf', kind: 'wolf', version, basis: 'gross',
    groupNumber: 1, playerIds, allowPig: false, ...(version === 2 ? { stakeMinor: 100 } : {}) };
  const setup = await runWithWolfDeclineSupport(true, () =>
    f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(44001)));
  const gameEtag = setup.round.games?.configuration.etag ?? 'missing';
  /** Hole 1 for the group-first golfer, with the second golfer picked as partner or declining. */
  function holeOne(mode: 'partner' | 'declined', partnerId = playerIds[1] ?? ''): HoleScore {
    const choice: WolfHoleChoice = { gameId: game.id, gameEtag, mode, partnerId };
    return { kind: 'strokes', strokes: 4, wolf: [{ number: 1, choice }] };
  }
  const write = (playerId: string, hole: number, score: HoleScore, etag: string | null, operation: number, supported = true) =>
    runWithWolfDeclineSupport(supported, () =>
      f.scores.write(f.actor, event.id, f.roundId, playerId, hole, score, etag, identifier(operation)));
  const api = { publicEvents: f.publicEvents, workspace: f.workspace, scores: f.scores, purse: f.purse,
    limiter: { check: vi.fn().mockResolvedValue(undefined) } };
  async function read(query: string) {
    const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/scores?${query}`,
      params: { id: event.id, roundId: f.roundId } });
    return withGameNegotiation(createPublicHandler(() => api, 'scores'))(request,
      new InvocationContext({ invocationId: 'fictional-wolf-decline', logHandler: () => undefined }));
  }
  return { ...f, playerIds, holeOne, write, read };
}

describe('a Wolf partner who declines, saved through the API', () => {
  it('scores the decliner alone against the other three', async () => {
    const f = await fixture();
    let round = (await f.write(f.playerId, 1, f.holeOne('declined'), null, 44010)).round;
    for (const [index, playerId] of f.playerIds.slice(1).entries()) {
      const strokes = index === 0 ? 3 : 5;
      round = (await f.write(playerId, 1, { kind: 'strokes', strokes }, cardEtag(round, playerId), 44011 + index)).round;
    }
    expect(round.wolfPartnerDecline).toBe(true);
    // The browser decoder recomputes every result and accepts the round.
    expect(isRoundScores(round)).toBe(true);
    const hole = round.games?.results[0]?.wolf?.holes.find((entry) => entry.number === 1);
    expect(hole).toMatchObject({ mode: 'declined', wolfSide: [f.playerIds[1]], winner: 'wolf', stake: 2 });
    expect(hole?.transfers.map((entry) => entry.dots)).toEqual([0, 2, 0, 0]);
  });

  it('adds a decline late to a hole scored without a declaration, and marks it late', async () => {
    const f = await fixture();
    const scored = await f.write(f.playerId, 1, { kind: 'strokes', strokes: 4 }, null, 44020);
    const { round } = await f.write(f.playerId, 1, f.holeOne('declined'), cardEtag(scored.round, f.playerId), 44021);
    const card = round.cards.find((entry) => entry.playerId === f.playerId);
    expect(card?.holes.find((hole) => hole.number === 1)?.score.wolf?.[0]).toMatchObject({ recordedLate: true });
  });

  it('refuses the Wolf as decliner, a change to a saved partner, and a decline in legacy Wolf', async () => {
    const f = await fixture();
    await expect(f.write(f.playerId, 1, f.holeOne('declined', f.playerId), null, 44030)).rejects.toMatchObject({ status: 409 });
    const saved = await f.write(f.playerId, 1, f.holeOne('partner'), null, 44031);
    await expect(f.write(f.playerId, 1, f.holeOne('declined'), cardEtag(saved.round, f.playerId), 44032))
      .rejects.toMatchObject({ status: 409, code: 'WOLF_CHOICE_LOCKED' });
    const legacy = await fixture(1);
    await expect(legacy.write(legacy.playerId, 1, legacy.holeOne('declined'), null, 44033)).rejects.toMatchObject({ status: 409 });
  });

  it('refuses an older browser before any write, and leaves it alone without a decline', async () => {
    const f = await fixture();
    f.submit.mockClear();
    await expect(f.write(f.playerId, 1, f.holeOne('declined'), null, 44040, false)).rejects.toMatchObject(refused);
    await expect(runWithWolfDeclineSupport(false, () => f.scores.receiveGameScore(f.actor, event.id, f.roundId, f.playerId, 1,
      { score: f.holeOne('declined') }, null, identifier(44041)))).rejects.toMatchObject(refused);
    expect(f.submit).not.toHaveBeenCalled();

    const peer = f.playerIds[1] ?? '';
    const plain = await f.write(peer, 2, { kind: 'strokes', strokes: 4 }, null, 44042, false);
    await f.write(f.playerId, 1, f.holeOne('declined'), cardEtag(plain.round, f.playerId), 44043);
    f.submit.mockClear();
    await expect(f.write(peer, 3, { kind: 'strokes', strokes: 4 }, cardEtag(plain.round, peer), 44044, false))
      .rejects.toMatchObject(refused);
    await expect(runWithWolfDeclineSupport(false, () => f.scores.receiveGames(creator, event.id, f.roundId,
      { games: [] }, plain.round.games?.configuration.etag ?? null, identifier(44045)))).rejects.toMatchObject(refused);
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('refuses an older browser correcting the round or refreshing a Handicap Index', async () => {
    const f = await fixture();
    await f.write(f.playerId, 1, f.holeOne('declined'), null, 44050);
    const model = await f.workspace.correctionModel(creator, event.id, f.roundId);
    const body = { reason: 'Fictional correction',
      expected: { eventEtag: model.eventEtag, roundEtag: model.roundEtag, gamesEtag: model.gamesEtag ?? null,
        inputRevision: model.inputRevision ?? null },
      correction: { teeProfileId: model.teeProfileId, groups: model.groups,
        players: model.players.map((player) => ({ playerId: player.playerId, handicapIndexValue: '8.4' })) } };
    f.submit.mockClear();
    await expect(runWithWolfDeclineSupport(false, () =>
      f.workspace.correctRound(creator, event.id, f.roundId, identifier(44051), body))).rejects.toMatchObject(refused);
    await expect(runWithWolfDeclineSupport(false, () => f.workspace.refreshPlayerIndex(creator, event.id, f.playerId,
      identifier(44052), model.eventEtag, identifier(44053)))).rejects.toMatchObject(refused);
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('refuses an older browser editing the event setup, also after the Wolf game is deleted', async () => {
    const f = await fixture();
    const edited = { ...f.input, location: 'Fictional new location' };
    const setupEtag = async () => (await f.workspace.get(creator, event.id)).etag;
    const save = async (supported: boolean) => {
      const etag = await setupEtag();
      return runWithWolfDeclineSupport(supported, () => f.workspace.save(creator, event.id, edited, etag));
    };
    const quickRounds = new TableQuickRoundStore(f.table, f.workspace);
    async function expectEveryWriteRefused() {
      const etag = await setupEtag();
      f.submit.mockClear();
      await expect(save(false)).rejects.toMatchObject(refused);
      await expect(runWithWolfDeclineSupport(false, () => f.workspace.receive(creator, event.id, edited, etag)))
        .rejects.toMatchObject(refused);
      f.row('event').quickRound = true;
      f.row('event').quickRoundReady = true;
      await expect(runWithWolfDeclineSupport(false, () =>
        quickRounds.receive(event.id, etag, identifier(44071), edited))).rejects.toMatchObject(refused);
      delete f.row('event').quickRound;
      delete f.row('event').quickRoundReady;
      expect(f.submit).not.toHaveBeenCalled();
    }
    await f.write(f.playerId, 2, { kind: 'strokes', strokes: 4 }, null, 44070);
    // A scored round without a decline stays open to the older browser.
    await expect(save(false)).resolves.toMatchObject({ location: edited.location });
    const scores = await f.scores.get(creator, event.id, f.roundId);
    await f.write(f.playerId, 1, f.holeOne('declined'), cardEtag(scores, f.playerId), 44072);
    await expectEveryWriteRefused();
    await runWithWolfDeclineSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [],
      scores.games?.configuration.etag ?? null, identifier(44073)));
    await expectEveryWriteRefused();
    await expect(save(true)).resolves.toMatchObject({ location: edited.location });
  });

  it.each(['', '&format=lean'])('refuses an older read of the round over HTTP (%s)', async (format) => {
    const f = await fixture();
    expect(await f.read(`${olderQuery}${format}`)).toMatchObject({ status: 200 });
    await f.write(f.playerId, 1, f.holeOne('declined'), null, 44060);
    expect(await f.read(`${olderQuery}${format}`)).toMatchObject({ status: 426, jsonBody: { code: wolfDeclineClientUpdateCode } });
    expect(await f.read(`${olderQuery}&wolfDecline=1${format}`)).toMatchObject({ status: 200 });
  });
});
