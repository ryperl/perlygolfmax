import { describe, expect, it } from 'vitest';
import type { NassauGameDefinition, NassauHoleRecord } from '../../../src/domain/nassau.js';
import { nassauMatchId } from '../../../src/domain/nassau.js';
import type { RoundScores } from '../../../src/domain/scoring.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { publicFixture } from '../public-access/test-support.js';
import { testerFixture } from '../test-access/test-support.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithGameSidesSupport } from '../game-negotiation.js';
import { TablePurseStore } from '../purse/store.js';

const gameId = identifier(39000);

/** Singles Nassau between the first two golfers of the round's only playing group. */
function nassau(ids: readonly string[]): NassauGameDefinition {
  return { id: gameId, name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'gross',
    groupNumber: 1, variant: 'singles', automaticPresses: false,
    sides: ids.slice(0, 2).map((id, index) => ({ id: identifier(39010 + index), name: `Fictional side ${String(index + 1)}`,
      playerIds: [id] })),
    stakes: { currency: 'USD', frontMinor: 100, backMinor: 100, overallMinor: 200 } };
}

/** The same game with its golfers swapped between the two sides. */
function swapped(game: NassauGameDefinition, sidesVersion?: number): NassauGameDefinition {
  const sides = game.sides.map((side, index) => ({ ...side, playerIds: game.sides[1 - index]?.playerIds ?? [] }));
  return { ...game, sides, ...(sidesVersion === undefined ? {} : { sidesVersion }) };
}

function gamesEtag(round: RoundScores): string | null {
  return round.games?.configuration.etag ?? null;
}

function cardEtag(round: RoundScores, playerId: string): string | null {
  return round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
}

function savedRecords(round: RoundScores, playerId: string, hole: number): readonly NassauHoleRecord[] | undefined {
  return round.cards.find((card) => card.playerId === playerId)?.holes.find((entry) => entry.number === hole)?.score.nassau;
}

function concession(round: RoundScores, hole: number, matchId: string): NassauHoleRecord {
  return { number: hole, gameId, gameEtag: gamesEtag(round) ?? 'missing', outcomes: [{ matchId, outcome: 'side-a' }], presses: [] };
}

/**
 * A scored round where the group-first golfer was conceded holes 1 and 2, putting them two up, and the
 * second golfer then pressed the front nine from hole 3.
 */
async function pressedNassau() {
  const f = await scoringFixture();
  const game = nassau(f.input.playerIds);
  const configured = await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(39001));
  const originalMatch = nassauMatchId(gameId, 0, 1);
  let round = configured.round;
  for (const hole of [1, 2]) {
    round = (await f.scores.write(creator, event.id, f.roundId, f.playerId, hole,
      { kind: 'strokes', strokes: 4, nassau: [concession(round, hole, originalMatch)] }, cardEtag(round, f.playerId),
      identifier(39001 + hole))).round;
  }
  const option = round.games?.results[0]?.nassau?.pressOptions.find((entry) => entry.parentBetId === `${originalMatch}:front`);
  if (!option) throw new Error('Missing fictional press option');
  const press: NassauHoleRecord = { number: option.startHole, gameId, gameEtag: gamesEtag(round) ?? 'missing', outcomes: [],
    presses: [{ ...option, id: identifier(39020) }] };
  round = (await f.scores.write(creator, event.id, f.roundId, f.playerId, option.startHole,
    { kind: 'strokes', strokes: 4, nassau: [press] }, cardEtag(round, f.playerId), identifier(39021))).round;
  return { ...f, game, round, originalMatch, press };
}

describe('Nassau and Match Play sides changed after scoring', () => {
  it('recalculates with the new sides and keeps decisions and presses for the earlier sides for review', async () => {
    const f = await pressedNassau();
    const cardsBefore = f.round.cards;
    const changed = await runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [swapped(f.game, 1)], gamesEtag(f.round), identifier(39030)));
    expect(changed.change.before).toEqual([f.game]);
    expect(changed.change.after).toEqual([swapped(f.game, 1)]);
    const result = changed.round.games?.results[0]?.nassau;
    expect(result?.matches.map((match) => match.id)).toEqual([nassauMatchId(gameId, 0, 1, 1)]);
    expect(result?.issues).toEqual([
      { code: 'superseded-outcome', number: 1 }, { code: 'superseded-outcome', number: 2 },
      { code: 'superseded-press', pressId: identifier(39020) },
    ]);
    expect(result?.stalePresses.map((press) => press.id)).toEqual([identifier(39020)]);
    expect(result?.status).not.toBe('unavailable');
    // Hole 1 is scored from the saved strokes, not from the concession made to the earlier side A.
    expect(result?.matches[0]?.holes[0]).toMatchObject({ source: 'scores', status: 'pending' });
    // Raw cards and their declarations are never rewritten.
    expect(changed.round.cards.map((card) => card.holes)).toEqual(cardsBefore.map((card) => card.holes));
  });

  it('lets new decisions be saved for the new sides beside the ones kept for review', async () => {
    const f = await pressedNassau();
    const changed = await runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [swapped(f.game, 1)], gamesEtag(f.round), identifier(39040)));
    const newMatch = nassauMatchId(gameId, 0, 1, 1);
    const halved: NassauHoleRecord = { ...concession(changed.round, 1, newMatch), outcomes: [{ matchId: newMatch, outcome: 'halved' }] };
    const saved = await runWithGameSidesSupport(true, () => f.scores.write(creator, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 4, nassau: [halved] }, cardEtag(changed.round, f.playerId), identifier(39041)));
    expect(savedRecords(saved.round, f.playerId, 1)?.[0]?.outcomes).toEqual([
      { matchId: f.originalMatch, outcome: 'side-a' }, { matchId: newMatch, outcome: 'halved' },
    ]);
    expect(saved.round.games?.results[0]?.nassau?.matches[0]?.holes[0]).toMatchObject({ source: 'override', outcome: 'halved' });
    // A decision may not name the earlier sides' match any more.
    const before = new Map(f.rows);
    await expect(runWithGameSidesSupport(true, () => f.scores.write(creator, event.id, f.roundId, f.playerId, 2,
      { kind: 'strokes', strokes: 4, nassau: [concession(saved.round, 2, f.originalMatch)] }, cardEtag(saved.round, f.playerId),
      identifier(39042)))).rejects.toMatchObject({ code: 'MATCH_SETUP_CHANGED' });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('frees the handicap rule once the only manual press belongs to the earlier sides', async () => {
    const f = await pressedNassau();
    const net = { ...f.game, basis: 'net' as const, handicapRule: 'full-course-v1' as const };
    const before = new Map(f.rows);
    await expect(runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [net],
      gamesEtag(f.round), identifier(39050)))).rejects.toMatchObject({ status: 409, code: 'NASSAU_PRESS_HANDICAP_LOCKED' });
    expect(new Map(f.rows)).toEqual(before);
    const changed = await runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [swapped(net, 1)], gamesEtag(f.round), identifier(39051)));
    expect(changed.round.games?.configuration.games[0]).toMatchObject({ basis: 'net', handicapRule: 'full-course-v1', sidesVersion: 1 });
  });

  it('requires the sides version to go up by one exactly when the sides change, leaving storage unchanged otherwise', async () => {
    const f = await pressedNassau();
    const renamed = { ...f.game, sides: f.game.sides.map((side) => ({ ...side, name: `${side.name} renamed` })) };
    for (const [index, wrong] of [swapped(f.game), swapped(f.game, 2), { ...renamed, sidesVersion: 1 }].entries()) {
      const before = new Map(f.rows);
      await expect(runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [wrong],
        gamesEtag(f.round), identifier(39060 + index)))).rejects.toMatchObject({ status: 400, code: 'INVALID_MATCH_SIDES_VERSION' });
      expect(new Map(f.rows)).toEqual(before);
    }
    const kept = await runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [renamed],
      gamesEtag(f.round), identifier(39065)));
    expect(kept.round.games?.configuration.games[0]).not.toHaveProperty('sidesVersion');
    expect(kept.round.games?.results[0]?.nassau?.issues).toEqual([]);
  });

  it('keeps the format and playing group locked, and never accepts golfers from outside the group', async () => {
    const f = await pressedNassau();
    const before = new Map(f.rows);
    await expect(runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...swapped(f.game, 1), automaticPresses: true }], gamesEtag(f.round), identifier(39070))))
      .rejects.toMatchObject({ code: 'MATCH_SETUP_LOCKED' });
    const outsider = { ...f.game, sidesVersion: 1,
      sides: f.game.sides.map((side, index) => index === 1 ? { ...side, playerIds: [identifier(39099)] } : side) };
    await expect(runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [outsider],
      gamesEtag(f.round), identifier(39071)))).rejects.toMatchObject({ status: 400, code: 'INVALID_NASSAU_GROUP' });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('keeps the old lock for an older browser and refuses it before any write once the sides changed', async () => {
    const f = await pressedNassau();
    const before = new Map(f.rows);
    await expect(runWithGameSidesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId, [swapped(f.game)],
      gamesEtag(f.round), identifier(39080)))).rejects.toMatchObject({ status: 409, code: 'MATCH_SETUP_LOCKED' });
    await expect(runWithGameSidesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId, [swapped(f.game, 1)],
      gamesEtag(f.round), identifier(39081)))).rejects.toMatchObject({ status: 426, code: 'GAME_SIDES_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(before);
    const changed = await runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [swapped(f.game, 1)], gamesEtag(f.round), identifier(39082)));
    const afterChange = new Map(f.rows);
    const peer = f.input.playerIds[1] ?? '';
    await expect(runWithGameSidesSupport(false, () => f.scores.write(creator, event.id, f.roundId, peer, 1,
      { kind: 'strokes', strokes: 5 }, cardEtag(changed.round, peer), identifier(39083))))
      .rejects.toMatchObject({ status: 426, code: 'GAME_SIDES_CLIENT_UPDATE_REQUIRED' });
    await expect(runWithGameSidesSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...swapped(f.game, 1), stakes: { ...f.game.stakes, overallMinor: 50 } }], gamesEtag(changed.round), identifier(39084))))
      .rejects.toMatchObject({ status: 426, code: 'GAME_SIDES_CLIENT_UPDATE_REQUIRED' });
    const purse = new TablePurseStore(f.table, f.workspace, f.scores);
    const plan = { eventId: event.id, currency: 'USD' as const, funding: { kind: 'fixed' as const, budgetMinor: 1000 }, pools: [{
      id: identifier(39085), name: 'Fictional prize', source: { kind: 'overall' as const },
      awardUnit: 'per-golfer' as const, tiePolicy: 'pooled' as const, prizes: [{ place: 1, amountMinor: 1000 }],
    }] };
    await expect(runWithGameSidesSupport(false, () => purse.save(creator, event.id, plan, [], null, identifier(39086),
      () => Promise.resolve()))).rejects.toMatchObject({ status: 426, code: 'GAME_SIDES_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(afterChange);
    // A newer browser scores on as usual.
    const saved = await runWithGameSidesSupport(true, () => f.scores.write(creator, event.id, f.roundId, peer, 1,
      { kind: 'strokes', strokes: 5 }, cardEtag(changed.round, peer), identifier(39083)));
    expect(saved.change.after).toEqual({ kind: 'strokes', strokes: 5 });
  });

  it('keeps sides with the organizer in an organizer-run event once scoring starts', async () => {
    const f = await publicFixture();
    const game = nassau(f.input.playerIds);
    const configured = await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(39090));
    await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1, { kind: 'strokes', strokes: 4 }, null, identifier(39091));
    const before = new Map(f.rows);
    await expect(runWithGameSidesSupport(true, () => f.scores.saveGames(f.actor, event.id, f.roundId, [swapped(game, 1)],
      gamesEtag(configured.round), identifier(39092)))).rejects.toMatchObject({ status: 403 });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('leaves legacy testers scoring raw strokes after the sides change, since they never see Nassau', async () => {
    const f = await testerFixture();
    const game = nassau(f.input.playerIds);
    const configured = await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(39095));
    const anchor = f.input.playerIds[0] ?? '';
    const scored = await f.scores.write(creator, event.id, f.roundId, anchor, 1, { kind: 'strokes', strokes: 4 }, null,
      identifier(39096));
    const changed = await runWithGameSidesSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId, [swapped(game, 1)],
      gamesEtag(scored.round), identifier(39097)));
    expect(changed.round.games?.configuration.games).toHaveLength(1);
    const tester = await runWithGameSidesSupport(false, () => f.scores.write(f.actor, event.id, f.roundId, f.playerId, 2,
      { kind: 'strokes', strokes: 4 }, cardEtag(changed.round, f.playerId), identifier(39098)));
    expect(tester.change.after).toEqual({ kind: 'strokes', strokes: 4 });
    expect(gamesEtag(configured.round)).not.toBe(gamesEtag(changed.round));
  });
});
