import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { MatchPlayGameDefinition, NassauGameDefinition, NassauHoleRecord, NassauOutcome, NassauTurnPress }
  from '../../../src/domain/nassau.js';
import { nassauMatchId } from '../../../src/domain/nassau.js';
import type { HoleScore, RoundScores } from '../../../src/domain/scoring.js';
import { isRoundScores, isScoreWriteResult } from '../../../src/contracts/scoring.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithNassauTurnPressSupport } from '../game-negotiation.js';

const gameId = identifier(41000);
const matchId = nassauMatchId(gameId, 0, 1);
const firstNine = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const turnHole = 10;

/** A singles turn-press Nassau between the first two golfers of the round's only playing group. */
function nassau(
  ids: readonly string[], rule: Partial<NassauGameDefinition> = { turnPress: 'one-down-v1' },
): NassauGameDefinition {
  return { id: gameId, name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'gross',
    groupNumber: 1, variant: 'singles', automaticPresses: false,
    sides: ids.slice(0, 2).map((id, index) => ({
      id: identifier(41010 + index), name: `Fictional side ${String(index + 1)}`, playerIds: [id],
    })),
    stakes: { currency: 'USD', frontMinor: 500, backMinor: 500, overallMinor: 1000 }, ...rule };
}

function gamesEtag(round: RoundScores): string {
  return round.games?.configuration.etag ?? 'missing';
}

function cardEtag(round: RoundScores, playerId: string): string | null {
  return round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
}

function decision(round: RoundScores, hole: number, outcome: NassauOutcome): NassauHoleRecord {
  return { number: hole, gameId, gameEtag: gamesEtag(round), outcomes: [{ matchId, outcome }], presses: [] };
}

function turnPressRecord(round: RoundScores, press: NassauTurnPress): NassauHoleRecord {
  return {
    number: press.startHole, gameId, gameEtag: gamesEtag(round), outcomes: [], presses: [], turnPresses: [press],
  };
}

function nassauResult(round: RoundScores) {
  return round.games?.results.find((result) => result.gameId === gameId)?.nassau;
}

/** Saves the game, then settles the first nine by decisions on the group-first card: side A wins hole 1 only. */
async function firstNineOneDown(game: (ids: readonly string[]) => NassauGameDefinition = nassau) {
  const f = await scoringFixture(2);
  const configured = await f.scores.saveGames(creator, event.id, f.roundId, [game(f.input.playerIds)], null,
    identifier(41001));
  let round = configured.round;
  let operation = 41100;
  for (const hole of firstNine) {
    const outcome = hole === 1 ? 'side-a' : 'halved';
    round = (await f.scores.write(creator, event.id, f.roundId, f.playerId, hole,
      { kind: 'unplayed', nassau: [decision(round, hole, outcome)] }, cardEtag(round, f.playerId),
      identifier(operation++))).round;
  }
  const nextOperation = () => identifier(operation++);
  const writeTurn = (current: RoundScores, score: HoleScore, requestId = nextOperation(),
    etag = cardEtag(current, f.playerId)) => f.scores.write(creator, event.id, f.roundId, f.playerId, turnHole, score, etag, requestId);
  return { ...f, round, nextOperation, writeTurn };
}

function offeredPress(round: RoundScores, id = identifier(41500)): NassauTurnPress {
  const option = nassauResult(round)?.turnPressOptions?.[0];
  if (!option) throw new Error('Missing fictional turn press option');
  return { ...option, id };
}

const supported = <T>(run: () => Promise<T>) => runWithNassauTurnPressSupport(true, run);

describe('Nassau turn press writes', () => {
  it('saves a turn press called by the side 1 down, doubling its second nine with an audited receipt', async () => {
    await supported(async () => {
      const f = await firstNineOneDown();
      const press = offeredPress(f.round);
      expect(press).toMatchObject({ matchId, betId: `${matchId}:back`, startHole: turnHole, pressingSide: 'b' });
      const saved = await f.writeTurn(f.round, { kind: 'unplayed', nassau: [turnPressRecord(f.round, press)] });
      expect(isScoreWriteResult(saved)).toBe(true);
      expect(saved.change.after.nassau).toEqual([turnPressRecord(f.round, press)]);
      expect(saved.change.recordedBy).toBeDefined();
      const back = nassauResult(saved.round)?.matches[0]?.bets.find((bet) => bet.id === `${matchId}:back`);
      expect(back).toMatchObject({ stakeMinor: 1000, turnPress: press });
      expect(nassauResult(saved.round)?.turnPressOptions).toEqual([]);
      expect(saved.round.nassauTurnPress).toBe(true);
      expect(isRoundScores(saved.round)).toBe(true);
    });
  });

  it('acknowledges a retry with the same request once, and keeps the receipt through raw-only saves', async () => {
    await supported(async () => {
      const f = await firstNineOneDown();
      const press = offeredPress(f.round);
      const score: HoleScore = { kind: 'unplayed', nassau: [turnPressRecord(f.round, press)] };
      const requestId = f.nextOperation();
      const saved = await f.writeTurn(f.round, score, requestId);
      const retried = await f.writeTurn(f.round, score, requestId, cardEtag(f.round, f.playerId));
      expect(retried.change).toEqual(saved.change);
      const raw = await f.writeTurn(saved.round, { kind: 'strokes', strokes: 4 });
      expect(raw.change.after.nassau).toEqual([turnPressRecord(f.round, press)]);
      const resend: HoleScore = { kind: 'strokes', strokes: 5, nassau: [turnPressRecord(f.round, press)] };
      const resent = await f.writeTurn(raw.round, resend);
      expect(resent.change.after.nassau).toEqual([turnPressRecord(f.round, press)]);
    });
  });

  it('refuses a second turn press for the match, and a changed receipt under a saved ID', async () => {
    await supported(async () => {
      const f = await firstNineOneDown();
      const press = offeredPress(f.round);
      const saved = await f.writeTurn(f.round, { kind: 'unplayed', nassau: [turnPressRecord(f.round, press)] });
      const another = { ...press, id: identifier(41501) };
      await expect(f.writeTurn(saved.round, { kind: 'unplayed', nassau: [turnPressRecord(saved.round, another)] }))
        .rejects.toMatchObject({ code: 'NASSAU_TURN_PRESS_CONFLICT' });
      const changed: NassauTurnPress = { ...press, pressingSide: 'a' };
      await expect(f.writeTurn(saved.round, { kind: 'unplayed', nassau: [turnPressRecord(saved.round, changed)] }))
        .rejects.toMatchObject({ code: 'NASSAU_TURN_PRESS_CONFLICT' });
    });
  });

  it('refuses a stale card or game revision', async () => {
    await supported(async () => {
      const f = await firstNineOneDown();
      const press = offeredPress(f.round);
      const record = turnPressRecord(f.round, press);
      await expect(f.writeTurn(f.round, { kind: 'unplayed', nassau: [{ ...record, gameEtag: 'W/"fictional-stale"' }] }))
        .rejects.toMatchObject({ code: 'MATCH_SETUP_CHANGED' });
      const scored = await f.writeTurn(f.round, { kind: 'strokes', strokes: 4 });
      await expect(f.writeTurn(scored.round, { kind: 'unplayed', nassau: [record] }, f.nextOperation(),
        cardEtag(f.round, f.playerId))).rejects.toMatchObject({ code: 'SCORECARD_CHANGED' });
    });
  });

  it('refuses a turn press once the match is no longer exactly 1 down after the first nine', async () => {
    await supported(async () => {
      const f = await firstNineOneDown();
      const press = offeredPress(f.round);
      const twoUp = (await f.scores.write(creator, event.id, f.roundId, f.playerId, 2,
        { kind: 'unplayed', nassau: [decision(f.round, 2, 'side-a')] }, cardEtag(f.round, f.playerId),
        f.nextOperation())).round;
      expect(nassauResult(twoUp)?.turnPressOptions).toEqual([]);
      await expect(f.writeTurn(twoUp, { kind: 'unplayed', nassau: [turnPressRecord(twoUp, press)] }))
        .rejects.toMatchObject({ code: 'NASSAU_TURN_PRESS_CHANGED' });
    });
  });

  it('refuses a turn press after any golfer in the match scores a second-nine hole', async () => {
    await supported(async () => {
      const f = await firstNineOneDown();
      const press = offeredPress(f.round);
      const opponent = f.input.playerIds[1] ?? '';
      const scored = (await f.scores.write(creator, event.id, f.roundId, opponent, 12, { kind: 'strokes', strokes: 4 },
        cardEtag(f.round, opponent), f.nextOperation())).round;
      await expect(f.writeTurn(scored, { kind: 'unplayed', nassau: [turnPressRecord(scored, press)] }))
        .rejects.toMatchObject({ code: 'NASSAU_TURN_PRESS_CHANGED' });
    });
  });

  it('refuses a turn press on a Nassau without the setting', async () => {
    await supported(async () => {
      const withRule = await firstNineOneDown();
      const press = offeredPress(withRule.round);
      const f = await firstNineOneDown((ids) => nassau(ids, {}));
      expect(nassauResult(f.round)?.turnPressOptions).toBeUndefined();
      await expect(f.writeTurn(f.round, { kind: 'unplayed', nassau: [turnPressRecord(f.round, press)] }))
        .rejects.toMatchObject({ code: 'MATCH_SETUP_CHANGED' });
    });
  });

  it('never saves Match Play with the turn-press setting', async () => {
    await supported(async () => {
      const f = await scoringFixture(2);
      const { stakes, ...rest } = nassau(f.input.playerIds);
      const matchPlay = { ...rest, kind: 'match-play', stakes: { ...stakes, frontMinor: 0, backMinor: 0 } };
      await expect(f.scores.saveGames(creator, event.id, f.roundId,
        [matchPlay as unknown as MatchPlayGameDefinition], null, identifier(41002)))
        .rejects.toMatchObject({ status: 400 });
    });
  });

  it('keeps the setting locked once scoring starts', async () => {
    await supported(async () => {
      const f = await firstNineOneDown();
      await expect(f.scores.saveGames(creator, event.id, f.roundId, [nassau(f.input.playerIds, {})], gamesEtag(f.round),
        identifier(41003))).rejects.toMatchObject({ code: 'MATCH_SETUP_LOCKED' });
    });
  });
});

describe('Nassau turn press with older browsers', () => {
  it('refuses any write to a round with a turn-press Nassau before it changes anything', async () => {
    const f = await supported(() => firstNineOneDown());
    await expect(runWithNassauTurnPressSupport(false, () => f.writeTurn(f.round, { kind: 'strokes', strokes: 4 })))
      .rejects.toMatchObject({ status: 426, code: 'NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED' });
    const unchanged = await supported(() => f.writeTurn(f.round, { kind: 'strokes', strokes: 4 }));
    expect(unchanged.change.before.kind).toBe('unplayed');
  });

  it('refuses an older browser saving a game with the setting', async () => {
    const f = await scoringFixture(2);
    await expect(runWithNassauTurnPressSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [nassau(f.input.playerIds)], null, identifier(41004)))).rejects.toMatchObject({ status: 426 });
  });

  it('refuses an older browser on a round that keeps receipts of a deleted turn-press Nassau', async () => {
    // Saves a turn press, then deletes the game: its receipt stays on the group-first card.
    const emptied = await supported(async () => {
      const f = await firstNineOneDown();
      const saved = await f.writeTurn(f.round, { kind: 'unplayed', nassau: [turnPressRecord(f.round, offeredPress(f.round))] });
      const deleted = await f.scores.saveGames(creator, event.id, f.roundId, [], gamesEtag(saved.round), identifier(41005));
      return { ...f, round: deleted.round };
    });
    const before = new Map(emptied.rows);
    const opponent = emptied.input.playerIds[1] ?? '';
    await expect(runWithNassauTurnPressSupport(false, () => emptied.scores.write(creator, event.id, emptied.roundId,
      opponent, 11, { kind: 'strokes', strokes: 4 }, cardEtag(emptied.round, opponent), identifier(41006))))
      .rejects.toMatchObject({ status: 426, code: 'NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED' });
    // A staged game save is refused before its first part is stored, too.
    const bytes = Buffer.from(JSON.stringify({ games: [] }));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const part = { id: identifier(41007), bytes: bytes.length, parts: 1, sha256, index: 0, content: bytes.toString('base64') };
    await expect(runWithNassauTurnPressSupport(false, () => emptied.scores.receiveGames(creator, event.id, emptied.roundId,
      { privateUpload: part }, gamesEtag(emptied.round), identifier(41008))))
      .rejects.toMatchObject({ status: 426, code: 'NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(emptied.rows)).toEqual(before);
  });

  it('leaves rounds without the turn press alone', async () => {
    const f = await firstNineOneDown((ids) => nassau(ids, {}));
    const score: HoleScore = { kind: 'strokes', strokes: 4 };
    const saved = await runWithNassauTurnPressSupport(false, () => f.writeTurn(f.round, score));
    expect(saved.change.after.kind).toBe('strokes');
  });
});
