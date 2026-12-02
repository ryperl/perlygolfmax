import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition, DotsHoleRecord } from '../../../src/domain/dots.js';
import type { NassauGameDefinition } from '../../../src/domain/nassau.js';
import type { RoundScores } from '../../../src/domain/scoring.js';
import { scoringFixture } from '../../test/scoring-fixtures.js';
import { publicFixture } from '../public-access/test-support.js';
import { testerFixture } from '../test-access/test-support.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event } from '../../test/fixtures.js';
import { runWithGameSettingsSupport } from '../game-negotiation.js';
import { TablePurseStore } from '../purse/store.js';

/** Individual Dots with Other and Dime: neither needs a qualifying score, so any saved hole can claim them. */
type IndividualDots = Extract<DotsGameDefinition, { readonly mode: 'individual' }>;

function dots(ids: readonly string[], kinds: readonly ('other' | 'dime' | 'super-dime')[] = ['other', 'dime']): IndividualDots {
  return { id: identifier(38000), name: 'Fictional Dots', kind: 'dots', version: 1, groupNumber: 1,
    playerIds: ids.slice(0, 4), mode: 'individual', stakeMinor: 100, specials: kinds.map((kind) => ({ kind, units: 1 })) };
}

function claims(round: RoundScores, playerId: string, counts: DotsHoleRecord['players'][number]['counts']): DotsHoleRecord {
  return { number: 1, gameId: identifier(38000), gameEtag: round.games?.configuration.etag ?? 'missing', contests: [],
    players: [{ playerId, counts, calls: [] }] };
}

function cardEtag(round: RoundScores, playerId: string): string | null {
  return round.cards.find((card) => card.playerId === playerId)?.etag ?? null;
}

function points(round: RoundScores, playerId: string): number | null | undefined {
  return round.games?.results[0]?.players.find((player) => player.playerId === playerId)?.totalPoints;
}

/** A scored round where the group-first golfer claimed one Other and one Dime dot on hole 1. */
async function scoredDots() {
  const f = await scoringFixture();
  const game = dots(f.input.playerIds);
  const configured = await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(38001));
  const record = claims(configured.round, f.playerId, { other: 1, dime: 1 });
  const scored = await f.scores.write(creator, event.id, f.roundId, f.playerId, 1,
    { kind: 'strokes', strokes: 4, dots: [record] }, null, identifier(38002));
  return { ...f, game, record, scored };
}

describe('Dots specials switched off after scoring', () => {
  it('recalculates every played hole without the special, keeps the card, and counts it again when switched back on', async () => {
    const f = await scoredDots();
    expect(points(f.scored.round, f.playerId)).toBe(2);
    const receipts = [...f.rows.entries()].filter(([key]) => key.includes('score-change'));
    const otherOnly = dots(f.input.playerIds, ['other']);
    const switchedOff = await runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [otherOnly], f.scored.round.games?.configuration.etag ?? null, identifier(38003)));
    expect(points(switchedOff.round, f.playerId)).toBe(1);
    // The saved claim and the original score receipt are never rewritten.
    expect(switchedOff.round.cards.find((card) => card.playerId === f.playerId)?.holes[0]?.score.dots).toEqual([f.record]);
    expect([...f.rows.entries()].filter(([key]) => key.includes('score-change'))).toEqual(receipts);
    const switchedOn = await runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [f.game], switchedOff.round.games?.configuration.etag ?? null, identifier(38004)));
    expect(points(switchedOn.round, f.playerId)).toBe(2);
  });

  it('lets later writes keep or clear a switched-off claim, but never add one', async () => {
    const f = await scoredDots();
    const otherOnly = dots(f.input.playerIds, ['other']);
    const switchedOff = await runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [otherOnly], f.scored.round.games?.configuration.etag ?? null, identifier(38010)));
    const kept = await runWithGameSettingsSupport(true, () => f.scores.write(creator, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 5, dots: [claims(switchedOff.round, f.playerId, { other: 2, dime: 1 })] },
      cardEtag(switchedOff.round, f.playerId), identifier(38011)));
    expect(points(kept.round, f.playerId)).toBe(2);
    const beforeAdded = new Map(f.rows);
    await expect(runWithGameSettingsSupport(true, () => f.scores.write(creator, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 5, dots: [claims(switchedOff.round, f.playerId, { other: 2, dime: 2 })] },
      cardEtag(kept.round, f.playerId), identifier(38012)))).rejects.toMatchObject({ code: 'DOTS_SETUP_CHANGED' });
    expect(new Map(f.rows)).toEqual(beforeAdded);
    const cleared = await runWithGameSettingsSupport(true, () => f.scores.write(creator, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 5, dots: [claims(switchedOff.round, f.playerId, { other: 2 })] },
      cardEtag(kept.round, f.playerId), identifier(38013)));
    expect(cleared.change.after.dots?.[0]?.players[0]?.counts).toEqual({ other: 2 });
  });

  it('refuses an older browser before any score, game or purse change once a claim is switched off', async () => {
    const f = await scoredDots();
    const otherOnly = dots(f.input.playerIds, ['other']);
    // The first change is refused too: the older browser would keep counting the saved Dime.
    const beforeFirst = new Map(f.rows);
    await expect(runWithGameSettingsSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [otherOnly], f.scored.round.games?.configuration.etag ?? null, identifier(38020))))
      .rejects.toMatchObject({ status: 426, code: 'GAME_SETTINGS_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(beforeFirst);
    const switchedOff = await runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [otherOnly], f.scored.round.games?.configuration.etag ?? null, identifier(38021)));
    const before = new Map(f.rows);
    const peer = f.input.playerIds[1] ?? '';
    await expect(runWithGameSettingsSupport(false, () => f.scores.write(creator, event.id, f.roundId, peer, 1,
      { kind: 'strokes', strokes: 4 }, cardEtag(switchedOff.round, peer), identifier(38022))))
      .rejects.toMatchObject({ status: 426, code: 'GAME_SETTINGS_CLIENT_UPDATE_REQUIRED' });
    await expect(runWithGameSettingsSupport(false, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...otherOnly, stakeMinor: 50 }], switchedOff.round.games?.configuration.etag ?? null, identifier(38023))))
      .rejects.toMatchObject({ status: 426, code: 'GAME_SETTINGS_CLIENT_UPDATE_REQUIRED' });
    const purse = new TablePurseStore(f.table, f.workspace, f.scores);
    const plan = { eventId: event.id, currency: 'USD' as const, funding: { kind: 'fixed' as const, budgetMinor: 1000 }, pools: [{
      id: identifier(38024), name: 'Fictional prize', source: { kind: 'overall' as const },
      awardUnit: 'per-golfer' as const, tiePolicy: 'pooled' as const, prizes: [{ place: 1, amountMinor: 1000 }],
    }] };
    await expect(runWithGameSettingsSupport(false, () => purse.save(creator, event.id, plan, [], null, identifier(38025),
      () => Promise.resolve()))).rejects.toMatchObject({ status: 426, code: 'GAME_SETTINGS_CLIENT_UPDATE_REQUIRED' });
    expect(new Map(f.rows)).toEqual(before);
    // A newer browser scores on as usual.
    const saved = await runWithGameSettingsSupport(true, () => f.scores.write(creator, event.id, f.roundId, peer, 1,
      { kind: 'strokes', strokes: 4 }, cardEtag(switchedOff.round, peer), identifier(38022)));
    expect(saved.change.after).toMatchObject({ kind: 'strokes', strokes: 4 });
  });

  it('leaves legacy testers alone, since their projections never include Dots claims', async () => {
    const f = await testerFixture();
    const anchor = f.input.playerIds[0] ?? '';
    const game = dots(f.input.playerIds);
    const configured = await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(38050));
    const scored = await f.scores.write(creator, event.id, f.roundId, anchor, 1,
      { kind: 'strokes', strokes: 4, dots: [claims(configured.round, anchor, { dime: 1 })] }, null, identifier(38051));
    const switchedOff = await runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [dots(f.input.playerIds, ['other'])], scored.round.games?.configuration.etag ?? null, identifier(38052)));
    const tester = await runWithGameSettingsSupport(false, () => f.scores.write(f.actor, event.id, f.roundId, f.playerId, 2,
      { kind: 'strokes', strokes: 4 }, cardEtag(switchedOff.round, f.playerId), identifier(38053)));
    expect(tester.change.after).toEqual({ kind: 'strokes', strokes: 4 });
    expect(switchedOff.round.games?.configuration.games).toHaveLength(1);
  });

  it('refuses to switch a special back on while its saved claim would conflict with a newer one', async () => {
    const f = await scoredDots();
    // Dime is switched off and Super Dime added on the same hole; Dime and Super Dime cannot both count.
    const superDime = dots(f.input.playerIds, ['other', 'super-dime']);
    const switched = await runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [superDime], f.scored.round.games?.configuration.etag ?? null, identifier(38060)));
    const both = await runWithGameSettingsSupport(true, () => f.scores.write(creator, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 4, dots: [claims(switched.round, f.playerId, { other: 1, dime: 1, 'super-dime': 1 })] },
      cardEtag(switched.round, f.playerId), identifier(38061)));
    expect(points(both.round, f.playerId)).toBe(2);
    const before = new Map(f.rows);
    await expect(runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [dots(f.input.playerIds, ['other', 'dime', 'super-dime'])], switched.round.games?.configuration.etag ?? null,
      identifier(38062)))).rejects.toMatchObject({ status: 409, code: 'SPECIAL_CLAIMS_CONFLICT' });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('keeps golfers and mode locked after scoring', async () => {
    const f = await scoredDots();
    const before = new Map(f.rows);
    await expect(runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...f.game, playerIds: [...f.game.playerIds].reverse(), specials: [{ kind: 'other' as const, units: 2 }] }],
      f.scored.round.games?.configuration.etag ?? null, identifier(38030)))).rejects.toMatchObject({ code: 'MATCH_SETUP_LOCKED' });
    expect(new Map(f.rows)).toEqual(before);
  });

  it('keeps settings with the organizer in an organizer-run event once scoring starts', async () => {
    const f = await publicFixture();
    const game = dots(f.input.playerIds);
    const configured = await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(38040));
    await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1, { kind: 'strokes', strokes: 4 }, null, identifier(38041));
    const before = new Map(f.rows);
    await expect(runWithGameSettingsSupport(true, () => f.scores.saveGames(f.actor, event.id, f.roundId,
      [dots(f.input.playerIds, ['other'])], configured.round.games?.configuration.etag ?? null, identifier(38042))))
      .rejects.toMatchObject({ code: 'MATCH_SETUP_LOCKED' });
    expect(new Map(f.rows)).toEqual(before);
  });
});

describe('handicap rules changed after scoring', () => {
  function nassau(ids: readonly string[]): NassauGameDefinition {
    return { id: identifier(38100), name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'gross',
      groupNumber: 1, variant: 'singles', automaticPresses: false,
      sides: ids.slice(0, 2).map((id, index) => ({ id: identifier(38110 + index), name: `Fictional side ${String(index + 1)}`, playerIds: [id] })),
      stakes: { currency: 'USD', frontMinor: 100, backMinor: 100, overallMinor: 200 } };
  }

  it('lets a Nassau without manual presses change its score basis and handicap rule', async () => {
    const f = await scoringFixture();
    const game = nassau(f.input.playerIds);
    const configured = await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(38101));
    await f.write();
    const net = await runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...game, basis: 'net', handicapRule: 'group-low-v1' }], configured.round.games?.configuration.etag ?? null, identifier(38102)));
    expect(net.round.games?.configuration.games[0]).toMatchObject({ basis: 'net', handicapRule: 'group-low-v1' });
    expect(net.change.before).toEqual([game]);
  });

  it('still locks the handicap rule of a game that is not a money game', async () => {
    const f = await scoringFixture();
    const stableford = { id: identifier(38200), name: 'Fictional field game', basis: 'net' as const, preset: 'standard' as const,
      handicapAllowancePercent: 95, points: { rows: [{ scoreToPar: 0, points: 2 }], betterScorePoints: 3, worseScorePoints: 0 },
      handicapRule: 'full-course-v1' as const };
    const configured = await f.scores.saveGames(creator, event.id, f.roundId, [stableford], null, identifier(38201));
    await f.write();
    const before = new Map(f.rows);
    await expect(runWithGameSettingsSupport(true, () => f.scores.saveGames(creator, event.id, f.roundId,
      [{ ...stableford, handicapRule: 'group-low-v1' as const }], configured.round.games?.configuration.etag ?? null,
      identifier(38202)))).rejects.toMatchObject({ code: 'GAME_HANDICAP_SETUP_LOCKED' });
    expect(new Map(f.rows)).toEqual(before);
  });
});
