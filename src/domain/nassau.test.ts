import { containsRepricedNassauPress } from '../contracts/nassau-stakes-negotiation.js';
import { describe, expect, it } from 'vitest';
import type { NassauGameDefinition, NassauHandicapInputs, NassauHoleRecord, NassauManualPress, NassauRoundContext,
  NassauTurnPress, NassauVariant } from './nassau.js';
import { calculateNassau, calculateNassauFromHandicaps, expectedNassauSidesVersion, hasCurrentNassauPress,
  isSupersededNassauMatch, nassauConfigurationIssues, nassauManualBetId, nassauMatchId, nassauMatchIds,
  revalidateNassauManualPress, validateNassauManualPress, validateNassauTurnPress,
  withNassauSidesVersion } from './nassau.js';
import type { HoleScore, Scorecard } from './scoring.js';
import { publishedCourseHandicaps } from './playing-handicaps.js';
import { strokeGameCards, strokeGameFixture, strokeGameId } from './stroke-games.test-support.js';

function fixture(variant: NassauVariant = 'singles') {
  const base = strokeGameFixture(18);
  const ids = base.snapshot.players.map((player) => player.playerId);
  const selections = variant === 'three-way' ? [[0], [1], [2]] : variant === 'one-v-two' ? [[0], [1, 2]]
    : variant === 'singles' ? [[0], [1]] : [[0, 1], [2, 3]];
  const game: NassauGameDefinition = {
    id: strokeGameId(950), name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'gross', groupNumber: 1, variant,
    sides: selections.map((selected, index) => ({ id: strokeGameId(960 + index), name: `Fictional side ${String(index + 1)}`,
      playerIds: selected.map((index) => ids[index] ?? '') })),
    stakes: { currency: 'USD', frontMinor: 100, backMinor: 200, overallMinor: 300 }, automaticPresses: false,
  };
  return { ...base, game, matchId: nassauMatchId(game.id, 0, 1) };
}

function played(cards: readonly Scorecard[], through: number, strokes: (player: number, hole: number) => number = () => 4): readonly Scorecard[] {
  return cards.map((card, index) => ({ ...card, holes: card.holes.map((hole) => ({ number: hole.number,
    score: hole.number <= through ? { kind: 'strokes', strokes: strokes(index, hole.number) } : { kind: 'unplayed' } })) }));
}

function record(gameId: string, matchId: string, number: number, outcome: 'side-a' | 'side-b' | 'halved'): NassauHoleRecord {
  return { number, gameId, gameEtag: 'fictional-game-revision', outcomes: [{ matchId, outcome }], presses: [] };
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing fictional test receipt');
  return value;
}

function declaration(f: ReturnType<typeof fixture>, cards: readonly Scorecard[], records: readonly NassauHoleRecord[] = [],
  parentBetId = `${f.matchId}:front`, id = strokeGameId(980)): NassauManualPress {
  const option = required(calculateNassau(f.game, f.snapshot, cards, records).pressOptions.find((entry) => entry.parentBetId === parentBetId));
  return { id, ...option };
}

function pressRecord(gameId: string, press: NassauManualPress): NassauHoleRecord {
  return { number: press.startHole, gameId, gameEtag: 'fictional-old-shared-revision', outcomes: [], presses: [press] };
}

describe('pure Nassau match play', () => {
  it('retains a guaranteed clinched front-nine win when later numeric comparisons are unavailable', () => {
    const f = fixture();
    const cards = strokeGameCards(played(f.cards, 5, (player) => player === 0 ? 3 : 4), 6,
      [{ kind: 'picked-up' }, { kind: 'did-not-finish' }]);
    const result = calculateNassau(f.game, f.snapshot, cards);
    expect(result.matches[0]?.bets.find((bet) => bet.segment === 'front')).toMatchObject({
      status: 'won', winner: 'a', currentPosition: 5, remainingHoles: 4,
    });
    expect(result.matches[0]?.bets.find((bet) => bet.segment === 'overall')?.status).toBe('unavailable');
  });
  it('settles independent front/back/overall bets, pushes ties, and never rewrites raw cards', () => {
    const f = fixture();
    const cards = played(f.cards, 18, (player, hole) => player === (hole <= 9 ? 0 : 1) ? 3 : 4);
    const before = JSON.stringify(cards);
    const result = calculateNassau(f.game, f.snapshot, cards);
    expect(result.status).toBe('complete');
    expect(result.matches[0]?.bets.map((bet) => [bet.segment, bet.status, bet.winner]))
      .toEqual([['front', 'won', 'a'], ['back', 'won', 'b'], ['overall', 'push', null]]);
    expect(result.settlement.players.map((player) => player.netMinor)).toEqual([-100, 100]);
    expect(result.settlement.unallocatedMinor).toBe(0);
    expect(result.pressOptions).toEqual([]);
    expect(JSON.stringify(cards)).toBe(before);
  });

  it('distinguishes no resolved bets from known-zero pushes and explicit zero stakes', () => {
    const f = fixture();
    const pending = calculateNassau(f.game, f.snapshot, played(f.cards, 0));
    expect(pending.settlement).toMatchObject({ status: 'pending', resolvedBetCount: 0, unallocatedMinor: null });
    expect(pending.settlement.players[0]?.netMinor).toBeNull();
    const push = calculateNassau(f.game, f.snapshot, f.cards);
    expect(push.settlement).toMatchObject({ status: 'complete', resolvedBetCount: 3, unallocatedMinor: 0 });
    expect(push.settlement.players.map((player) => player.netMinor)).toEqual([0, 0]);
    const zero = calculateNassau({ ...f.game, stakes: { currency: 'USD', frontMinor: 0, backMinor: 0, overallMinor: 0 } },
      f.snapshot, played(f.cards, 18, (player) => player === 0 ? 3 : 4));
    expect(zero.matches[0]?.bets.every((bet) => bet.status === 'won')).toBe(true);
    expect(zero.settlement.players.map((player) => player.netMinor)).toEqual([0, 0]);
  });

  it('requires 18 captured holes and the selected saved group, not the entire round roster', () => {
    const f = fixture();
    expect(nassauConfigurationIssues(f.game, f.snapshot)).toEqual([]);
    expect(calculateNassau({ ...f.game, groupNumber: 2 }, f.snapshot, f.cards).status).toBe('unavailable');
    const nine = { ...f.snapshot, teeProfile: { ...f.snapshot.teeProfile, holeCount: 9 as const,
      holes: f.snapshot.teeProfile.holes.slice(0, 9) } };
    expect(calculateNassau(f.game, nine, f.cards).issues).toContainEqual({ code: 'invalid-layout' });
    const duplicate = { ...f.game, sides: f.game.sides.map((side) => ({ ...side, playerIds: [required(f.game.sides[0]?.playerIds[0])] })) };
    expect(calculateNassau(duplicate, f.snapshot, f.cards).status).toBe('unavailable');
  });

  it('creates three separate pairwise matches with their own net baseline and personal SI', () => {
    const f = fixture('three-way');
    const third = required(f.snapshot.players[2]);
    const tee = { ...f.snapshot.teeProfile, id: 700,
      holes: f.snapshot.teeProfile.holes.map((hole) => ({ ...hole, allocation: hole.number === 1 ? 11 : hole.number === 11 ? 1 : hole.allocation })) };
    const round = { ...f.snapshot, playerTees: [{ playerId: third.playerId, profile: tee }] };
    const published: NassauHandicapInputs = { courseHandicaps: f.snapshot.players.map((player, index) =>
      ({ playerId: player.playerId, courseHandicap: index * 10 })) };
    const result = calculateNassau({ ...f.game, basis: 'net' }, round, f.cards, [], published);
    expect(result.matches).toHaveLength(3);
    expect(result.matches.map((match) => match.bets.length)).toEqual([3, 3, 3]);
    expect(result.matches.map((match) => match.holes[0]?.outcome)).toEqual(['side-b', 'side-b', 'halved']);
  });

  it('shares exact captured CH math including plus handicaps and yields identical public/private proofs', () => {
    const f = fixture();
    const round = { ...f.snapshot, inputRevision: 'fictional-capture-1', players: f.snapshot.players.map((player, index) => ({
      ...player, handicapIndex: { ...player.handicapIndex, value: index === 0 ? '+2' : '0' },
    })) };
    const cards = played(f.cards, 2, (player) => player === 0 ? 3 : 5);
    const game = { ...f.game, basis: 'net' as const };
    const privateResult = calculateNassau(game, round, cards);
    expect(privateResult.matches[0]?.holes[0]).toMatchObject({ sideAScore: 3, sideBScore: 4, outcome: 'side-a' });
    const publicRound: NassauRoundContext = {
      id: round.id, inputRevision: round.inputRevision, courseVersionId: round.courseVersionId,
      teeProfile: { id: round.teeProfile.id, holeCount: round.teeProfile.holeCount,
        holes: round.teeProfile.holes, strokeAllocation: round.teeProfile.strokeAllocation },
      groups: round.groups, players: round.players.map(({ playerId, displayName }) => ({ playerId, displayName })),
    };
    const publicResult = calculateNassauFromHandicaps(game, publicRound, cards, [], { courseHandicaps: publishedCourseHandicaps(round) });
    expect(publicResult).toEqual(privateResult);
    expect(privateResult.pressOptions[0]?.proof).not.toContain('recordedBy');
  });

  it('recomputes personal-tee net results and press proofs from minimal context without course/tee metadata or HI', () => {
    const f = fixture();
    const golfer = required(f.snapshot.players[1]);
    const tee = { ...f.snapshot.teeProfile, id: 777,
      holes: f.snapshot.teeProfile.holes.map((hole) => ({ ...hole, allocation: 19 - hole.number })) };
    const round = { ...f.snapshot, players: f.snapshot.players.map((player, index) => ({
      ...player, handicapIndex: { ...player.handicapIndex, value: index === 1 ? '10' : '0' },
    })), playerTees: [{ playerId: golfer.playerId, profile: tee }] };
    const context: NassauRoundContext = {
      id: round.id, courseVersionId: round.courseVersionId,
      teeProfile: { id: round.teeProfile.id, holeCount: round.teeProfile.holeCount,
        holes: round.teeProfile.holes, strokeAllocation: round.teeProfile.strokeAllocation },
      playerTees: [{ playerId: golfer.playerId, profile: {
        id: tee.id, holeCount: tee.holeCount, holes: tee.holes, strokeAllocation: tee.strokeAllocation,
      } }],
      groups: round.groups, players: round.players.map(({ playerId, displayName }) => ({ playerId, displayName })),
    };
    const game = { ...f.game, basis: 'net' as const };
    const cards = played(f.cards, 2, (player) => player === 0 ? 3 : 4);
    const published = { courseHandicaps: publishedCourseHandicaps(round) };
    const result = calculateNassauFromHandicaps(game, context, cards, [], published);
    expect(result).toEqual(calculateNassau(game, round, cards));
    expect(result.matches[0]?.holes[0]).toMatchObject({ sideAScore: 3, sideBScore: 4, outcome: 'side-a' });
    const press = { ...required(result.pressOptions[0]), id: strokeGameId(983) };
    const records = [pressRecord(game.id, press)];
    expect(calculateNassauFromHandicaps(game, context, cards, records, published))
      .toEqual(calculateNassau(game, round, cards, records));
    expect(calculateNassauFromHandicaps(game, context, cards, [], { courseHandicaps: [] })
      .matches[0]?.holes[0]?.status).toBe('unavailable');
  });

  it('never falls back from supplied missing/unavailable/duplicate CH to private indices or zero', () => {
    const f = fixture();
    const game = { ...f.game, basis: 'net' as const };
    const first = required(f.snapshot.players[0]);
    for (const courseHandicaps of [
      [],
      [{ playerId: first.playerId, courseHandicap: null }],
      [...publishedCourseHandicaps(f.snapshot), { playerId: first.playerId, courseHandicap: 0 }],
      publishedCourseHandicaps(f.snapshot).map((player) => ({ ...player, unavailableReason: 'missing-handicap-index' as const })),
    ]) expect(calculateNassau(game, f.snapshot, f.cards, [], { courseHandicaps }).status).toBe('unavailable');
    const noAllocation = { ...f.snapshot, teeProfile: { ...f.snapshot.teeProfile, strokeAllocation: false } };
    expect(calculateNassau(game, noAllocation, f.cards).matches[0]?.holes[0]?.status).toBe('unavailable');
    const invalidSI = { ...f.snapshot, teeProfile: { ...f.snapshot.teeProfile,
      holes: f.snapshot.teeProfile.holes.map((hole) => ({ ...hole, allocation: 1 })) } };
    expect(calculateNassau(game, invalidSI, f.cards).status).toBe('unavailable');
  });

  it('waits for all best-ball dispositions, excludes pickups/X7/DNF, and never awards an automatic win', () => {
    const f = fixture('two-v-two-best-ball');
    const cases: readonly { readonly scores: readonly HoleScore[]; readonly status: string; readonly outcome: string | null }[] = [
      { scores: [{ kind: 'strokes', strokes: 3 }, { kind: 'unplayed' }, { kind: 'strokes', strokes: 4 }, { kind: 'strokes', strokes: 4 }], status: 'pending', outcome: null },
      { scores: [{ kind: 'strokes', strokes: 3 }, { kind: 'picked-up', reportedStrokes: 7 }, { kind: 'strokes', strokes: 4 }, { kind: 'did-not-finish' }], status: 'complete', outcome: 'side-a' },
      { scores: [{ kind: 'picked-up' }, { kind: 'did-not-finish' }, { kind: 'strokes', strokes: 4 }, { kind: 'strokes', strokes: 4 }], status: 'unavailable', outcome: null },
      { scores: [{ kind: 'strokes', strokes: 3 }, { kind: 'strokes', strokes: 0 }, { kind: 'strokes', strokes: 4 }, { kind: 'strokes', strokes: 4 }], status: 'unavailable', outcome: null },
    ];
    for (const entry of cases) expect(calculateNassau(f.game, f.snapshot, strokeGameCards(f.cards, 1, entry.scores)).matches[0]?.holes[0])
      .toMatchObject({ status: entry.status, outcome: entry.outcome });
  });

  it('supports 1v2 best-ball and selectable 2v2 aggregate using direct strokes, not relative par', () => {
    const f = fixture('one-v-two');
    const cards = played(f.cards, 18, (player) => [4, 3, 8, 4][player] ?? 4);
    expect(calculateNassau(f.game, f.snapshot, cards).matches[0]?.holes[0]).toMatchObject({ sideAScore: 4, sideBScore: 3 });
    const pair = fixture('two-v-two-aggregate');
    const pairCards = played(pair.cards, 18, (player) => [3, 8, 5, 5][player] ?? 4);
    expect(calculateNassau(pair.game, pair.snapshot, pairCards).matches[0]?.holes[0]).toMatchObject({ sideAScore: 11, sideBScore: 10, outcome: 'side-b' });
    expect(calculateNassau({ ...pair.game, variant: 'two-v-two-best-ball' }, pair.snapshot, pairCards).matches[0]?.holes[0]?.outcome).toBe('side-a');
    const pickup = strokeGameCards(pairCards, 1, [{ kind: 'strokes', strokes: 3 }, { kind: 'picked-up', reportedStrokes: 7 }]);
    expect(calculateNassau(pair.game, pair.snapshot, pickup).matches[0]?.holes[0]?.status).toBe('unavailable');
    const overflow = played(pair.cards, 18, () => Number.MAX_SAFE_INTEGER);
    expect(calculateNassau(pair.game, pair.snapshot, overflow).settlement.players[0]?.netMinor).toBeNull();
    const unsafeRelative = { courseHandicaps: pair.snapshot.players.map((player, index) => ({
      playerId: player.playerId, courseHandicap: index === 0 ? -Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER,
    })) };
    expect(calculateNassau({ ...pair.game, basis: 'net', variant: 'two-v-two-best-ball' },
      pair.snapshot, pair.cards, [], unsafeRelative).matches[0]?.holes[0]?.status).toBe('unavailable');
  });

  it('accepts explicit conceded/halved match outcomes without numeric scores or net inputs', () => {
    const f = fixture();
    const game = { ...f.game, basis: 'net' as const };
    const cards = played(f.cards, 0);
    const records = [record(game.id, f.matchId, 1, 'side-b'), record(game.id, f.matchId, 2, 'halved')];
    const result = calculateNassau(game, f.snapshot, cards, records, { courseHandicaps: [] });
    expect(result.matches[0]?.holes.slice(0, 3).map((hole) => [hole.status, hole.outcome]))
      .toEqual([['complete', 'side-b'], ['complete', 'halved'], ['pending', null]]);
    expect(cards[0]?.holes[0]?.score.kind).toBe('unplayed');
    expect(result.matches[0]?.holes[0]).toMatchObject({ source: 'override', sideAScore: null, sideBScore: null });
  });

  it('allocates one side-total stake in exact equal shares with one conserved remainder per bet', () => {
    const f = fixture('one-v-two');
    const game = { ...f.game, stakes: { currency: 'USD' as const, frontMinor: 101, backMinor: 101, overallMinor: 101 } };
    const result = calculateNassau(game, f.snapshot, played(f.cards, 18, (player) => player === 0 ? 3 : 4));
    expect(result.matches[0]?.bets[0]?.settlement.players.map((player) => player.netMinor)).toEqual([100, -50, -50]);
    expect(result.settlement.players.map((player) => player.netMinor)).toEqual([300, -150, -150]);
    expect(result.settlement.unallocatedMinor).toBe(3);
    expect(result.settlement.players.reduce((sum, player) => sum + (player.netMinor ?? 0), 0)).toBe(0);
    const reverse = calculateNassau(game, f.snapshot, played(f.cards, 18, (player) => player === 0 ? 5 : 4));
    expect(reverse.matches[0]?.bets[0]?.settlement.players.map((player) => player.netMinor)).toEqual([-100, 50, 50]);
  });

  it('uses the LCM for 2v2 stakes and reports aggregate money overflow as unavailable', () => {
    const f = fixture('two-v-two-best-ball');
    const cards = played(f.cards, 18, (player) => player < 2 ? 3 : 4);
    const game = { ...f.game, stakes: { currency: 'USD' as const, frontMinor: 3, backMinor: 3, overallMinor: 3 } };
    const result = calculateNassau(game, f.snapshot, cards);
    expect(result.matches[0]?.bets[0]?.settlement.players.map((player) => player.netMinor)).toEqual([1, 1, -1, -1]);
    expect(result.settlement.unallocatedMinor).toBe(3);
    const singles = fixture();
    const overflow = calculateNassau({ ...singles.game, stakes: { currency: 'USD', frontMinor: Number.MAX_SAFE_INTEGER,
      backMinor: Number.MAX_SAFE_INTEGER, overallMinor: Number.MAX_SAFE_INTEGER } },
    singles.snapshot, played(singles.cards, 18, (player) => player === 0 ? 3 : 4));
    expect(overflow.issues).toContainEqual({ code: 'arithmetic-range' });
    expect(overflow.settlement.players[0]?.netMinor).toBeNull();
  });
});

describe('Nassau presses and historical proofs', () => {
  it('presses each bet once at its first two-down position, with independently pressable children', () => {
    const base = fixture();
    const f = { ...base, game: { ...base.game, automaticPresses: true } };
    const cards = played(f.cards, 6, (player) => player === 0 ? 3 : 4);
    const result = calculateNassau(f.game, f.snapshot, cards);
    const front = result.matches[0]?.bets.filter((bet) => bet.segment === 'front') ?? [];
    expect(front.map((bet) => [bet.origin, bet.startHole, bet.endHole]))
      .toEqual([['primary', 1, 9], ['automatic', 3, 9], ['automatic', 5, 9], ['automatic', 7, 9]]);
    expect(front.every((bet) => bet.stakeMinor === 100)).toBe(true);
    expect(front[1]?.parentBetId).toBe(front[0]?.id);
    expect(front[0]?.status).toBe('won');
    expect(result.settlement.status).toBe('partial');
  });

  it('does not rearm on recovery and does not traverse a pending gap; back nine is independent', () => {
    const base = fixture();
    const f = { ...base, game: { ...base.game, automaticPresses: true } };
    const recovery = played(f.cards, 6, (player, hole) => player === (hole === 3 || hole === 4 ? 1 : 0) ? 3 : 4);
    const result = calculateNassau(f.game, f.snapshot, recovery);
    const primary = `${f.matchId}:front`;
    expect(result.matches[0]?.bets.filter((bet) => bet.parentBetId === primary)).toHaveLength(1);
    const gap = strokeGameCards(played(f.cards, 18, (player) => player === 0 ? 3 : 4), 2, [{ kind: 'unplayed' }]);
    const gaps = calculateNassau(f.game, f.snapshot, gap);
    expect(gaps.matches[0]?.bets.filter((bet) => bet.origin === 'automatic' && bet.segment !== 'back')).toEqual([]);
    expect(gaps.matches[0]?.bets.some((bet) => bet.origin === 'automatic' && bet.segment === 'back' && bet.startHole === 12)).toBe(true);
  });

  it('allows a next-hole press even after a mathematical clinch but never beyond the parent end', () => {
    const base = fixture();
    const f = { ...base, game: { ...base.game, automaticPresses: true } };
    const cards = played(f.cards, 8, (player, hole) => hole <= 6 ? 4 : player === 0 ? 3 : 4);
    const result = calculateNassau(f.game, f.snapshot, cards);
    expect(result.matches[0]?.bets.find((bet) => bet.id === `${f.matchId}:front`)?.status).toBe('won');
    expect(result.matches[0]?.bets.find((bet) => bet.parentBetId === `${f.matchId}:front`)).toMatchObject({ startHole: 9, endHole: 9 });
    expect(result.pressOptions.some((option) => option.parentBetId === `${f.matchId}:front` && option.startHole === 9)).toBe(true);
    const completed = calculateNassau(f.game, f.snapshot, played(f.cards, 18, (player, hole) => hole <= 6 ? 4 : player === 0 ? 3 : 4));
    expect(completed.pressOptions).toEqual([]);
    expect(completed.matches.flatMap((match) => match.bets).every((bet) => bet.startHole <= bet.endHole && bet.endHole <= 18)).toBe(true);
  });

  it('validates manual source proofs and keeps historical presses valid after more saved scores or peer-etag changes', () => {
    const f = fixture();
    const cards = played(f.cards, 2, (player) => player === 0 ? 3 : 4);
    const press = declaration(f, cards);
    expect(validateNassauManualPress(f.game, f.snapshot, cards, [], press)).toEqual({ valid: true });
    expect(validateNassauManualPress(f.game, f.snapshot, cards, [], { ...press, pressingSide: 'a' }).valid).toBe(false);
    const records = [pressRecord(f.game.id, press)];
    expect(validateNassauManualPress(f.game, f.snapshot, cards, records, press)).toEqual({ valid: false, reason: 'duplicate-id' });
    const later = played(f.cards, 18, (player) => player === 0 ? 3 : 4);
    const result = calculateNassau(f.game, f.snapshot, later, records);
    expect(result.matches[0]?.bets.find((bet) => bet.id === nassauManualBetId(f.game.id, press.id))).toMatchObject({
      origin: 'manual', startHole: 3, endHole: 9, status: 'won', stakeMinor: 100,
    });
    expect(revalidateNassauManualPress(f.game, f.snapshot, later, records, press)).toEqual({ valid: true });
    expect(calculateNassau(f.game, f.snapshot, later, records.map((entry) => ({ ...entry, gameEtag: 'fictional-new-peer-revision' })))).toEqual(result);
    expect(validateNassauManualPress(f.game, f.snapshot, later, [], press).valid).toBe(false);
  });

  it('supports manual presses on manual presses, independent of stored declaration order', () => {
    const f = fixture();
    const firstCards = played(f.cards, 2, (player) => player === 0 ? 3 : 4);
    const first = declaration(f, firstCards);
    const firstRecord = pressRecord(f.game.id, first);
    const laterCards = played(f.cards, 4, (player) => player === 0 ? 3 : 4);
    const second = declaration(f, laterCards, [firstRecord], nassauManualBetId(f.game.id, first.id), strokeGameId(981));
    const result = calculateNassau(f.game, f.snapshot, laterCards, [pressRecord(f.game.id, second), firstRecord]);
    expect(result.stalePresses).toEqual([]);
    expect(result.matches[0]?.bets.filter((bet) => bet.origin === 'manual').map((bet) => bet.startHole)).toEqual([3, 5]);
  });

  it('stores a staged press on its starting hole while proving only the acknowledged preceding prefix', () => {
    const f = fixture();
    const acknowledged = played(f.cards, 3, (player) => player === 0 ? 3 : 4);
    const press = declaration(f, acknowledged);
    expect(press).toMatchObject({ declaredAfterHole: 3, startHole: 4 });
    expect(validateNassauManualPress(f.game, f.snapshot, acknowledged, [], press)).toEqual({ valid: true });
    const saved = played(f.cards, 4, (player, hole) => player === (hole === 4 ? 1 : 0) ? 3 : 4);
    const records = [pressRecord(f.game.id, press)];
    expect(records[0]?.number).toBe(4);
    const result = calculateNassau(f.game, f.snapshot, saved, records);
    expect(result.stalePresses).toEqual([]);
    expect(result.matches[0]?.bets.find((bet) => bet.manualPress?.id === press.id))
      .toMatchObject({ startHole: 4, currentPosition: -1, status: 'pending' });
    expect(revalidateNassauManualPress(f.game, f.snapshot, saved, records, press)).toEqual({ valid: true });
    const previousHoleRecords = records.map((entry) => ({ ...entry, number: press.declaredAfterHole }));
    expect(calculateNassau(f.game, f.snapshot, saved, previousHoleRecords).stalePresses).toEqual([press]);
    expect(revalidateNassauManualPress(f.game, f.snapshot, saved, previousHoleRecords, press).valid).toBe(false);
  });

  it('retains stale manual money as unavailable after corrections change proof, revision, or automatic ancestry', () => {
    const f = fixture();
    const cards = played(f.cards, 2, (player) => player === 0 ? 3 : 4);
    const press = declaration(f, cards);
    const records = [pressRecord(f.game.id, press)];
    const correction = strokeGameCards(cards, 1, [{ kind: 'strokes', strokes: 5 }]);
    for (const result of [
      calculateNassau(f.game, f.snapshot, correction, records),
      calculateNassau(f.game, { ...f.snapshot, inputRevision: 'fictional-corrected-inputs' }, cards, records),
    ]) {
      expect(result.stalePresses).toEqual([press]);
      expect(result.matches[0]?.bets.find((bet) => bet.origin === 'manual')).toMatchObject({ status: 'stale', settlement: { status: 'unavailable' } });
      expect(result.settlement.status).toBe('unavailable');
      expect(result.settlement.players.every((player) => player.netMinor === null)).toBe(true);
    }
    const auto = { ...f, game: { ...f.game, automaticPresses: true } };
    const four = played(f.cards, 4, (player) => player === 0 ? 3 : 4);
    const autoPress = declaration(auto, four, [], `${f.matchId}:front:auto:3`);
    const changed = strokeGameCards(four, 1, [{ kind: 'strokes', strokes: 4 }]);
    expect(calculateNassau(auto.game, f.snapshot, changed, [pressRecord(f.game.id, autoPress)]).stalePresses).toEqual([autoPress]);
  });

  it('keeps a manual press valid when the stakes change after scoring, repricing it at the new stake', () => {
    const f = fixture();
    const cards = played(f.cards, 2, (player) => player === 0 ? 3 : 4);
    const press = declaration(f, cards);
    const records = [pressRecord(f.game.id, press)];
    const repriced = { ...f.game, stakes: { ...f.game.stakes, frontMinor: 50 } };
    const result = calculateNassau(repriced, f.snapshot, cards, records);
    expect(result.stalePresses).toEqual([]);
    expect(result.matches[0]?.bets.find((bet) => bet.manualPress?.id === press.id))
      .toMatchObject({ origin: 'manual', stakeMinor: 50 });
    expect(validateNassauManualPress(repriced, f.snapshot, cards, [], press).valid).toBe(true);
    // Older browsers compare proofs in full, so a repriced press must be negotiated with them.
    expect(containsRepricedNassauPress({ games: [f.game], records })).toBe(false);
    expect(containsRepricedNassauPress({ games: [repriced], records })).toBe(true);
    expect(containsRepricedNassauPress({ records })).toBe(false);
    // A game-save replay carries the original setup in its change receipt beside the repriced round.
    const replay = { round: { games: [repriced], records }, change: { before: [], after: [f.game] } };
    expect(containsRepricedNassauPress(replay)).toBe(true);
  });

  it('creates automatic children from manual presses and binds manual declarations to the parent segment', () => {
    const base = fixture();
    const f = { ...base, game: { ...base.game, automaticPresses: true } };
    const first = played(f.cards, 2, (player) => player === 0 ? 3 : 4);
    const press = declaration(f, first);
    const result = calculateNassau(f.game, f.snapshot, played(f.cards, 6, (player) => player === 0 ? 3 : 4), [pressRecord(f.game.id, press)]);
    const child = result.matches[0]?.bets.find((bet) => bet.parentBetId === nassauManualBetId(f.game.id, press.id));
    expect(child).toMatchObject({ origin: 'automatic', startHole: 5, endHole: 9, stakeMinor: 100 });
    const backCards = played(f.cards, 11, (player, hole) => hole < 10 ? 4 : player === 0 ? 3 : 4);
    const backPress = declaration(f, backCards, [], `${f.matchId}:back`, strokeGameId(982));
    const back = calculateNassau(f.game, f.snapshot, backCards, [pressRecord(f.game.id, backPress)]);
    expect(back.matches[0]?.bets.find((bet) => bet.manualPress?.id === backPress.id))
      .toMatchObject({ segment: 'back', startHole: 12, endHole: 18, stakeMinor: 200 });
  });

  it('fails closed visibly for unknown, cyclic, duplicate, or malformed declaration references', () => {
    const f = fixture();
    const cards = played(f.cards, 2, (player) => player === 0 ? 3 : 4);
    const good = declaration(f, cards);
    const cycle = { ...good, parentBetId: nassauManualBetId(f.game.id, good.id) };
    const unknown = { ...good, matchId: 'unknown-match' };
    const badStart = { ...good, startHole: 2 };
    for (const press of [cycle, unknown, badStart]) {
      const result = calculateNassau(f.game, f.snapshot, cards, [pressRecord(f.game.id, press)]);
      expect(result.stalePresses).toEqual([press]);
      expect(result.settlement.status).toBe('unavailable');
    }
    const duplicate = { ...pressRecord(f.game.id, good), presses: [good, good] };
    const result = calculateNassau(f.game, f.snapshot, cards, [duplicate]);
    expect(result.stalePresses).toHaveLength(2);
    expect(result.settlement.status).toBe('unavailable');
    const invalid = calculateNassau(f.game, f.snapshot, cards, [record(f.game.id, 'unknown-match', 1, 'halved')]);
    expect(invalid.issues).toContainEqual({ code: 'unknown-match', number: 1 });
    expect(invalid.pressOptions).toEqual([]);
  });

  it('keeps match IDs unchanged until the sides change, then gives each sides version its own IDs', () => {
    const f = fixture('three-way');
    expect(nassauMatchIds(f.game)).toEqual([0, 1, 2].map((index) =>
      nassauMatchId(f.game.id, [0, 0, 1][index] ?? 0, [1, 2, 2][index] ?? 0)));
    expect(nassauMatchId(f.game.id, 0, 1)).toBe(`${f.game.id}:match:0:1`);
    expect(nassauMatchId(f.game.id, 0, 1, 2)).toBe(`${f.game.id}:match:0:1:sides:2`);
    const changed = { ...f.game, sidesVersion: 2 };
    expect(isSupersededNassauMatch(changed, nassauMatchId(f.game.id, 0, 1))).toBe(true);
    expect(isSupersededNassauMatch(changed, nassauMatchId(f.game.id, 0, 1, 1))).toBe(true);
    expect(isSupersededNassauMatch(changed, nassauMatchId(f.game.id, 0, 1, 2))).toBe(false);
    expect(isSupersededNassauMatch(changed, nassauMatchId(f.game.id, 0, 1, 3))).toBe(false);
    expect(isSupersededNassauMatch(changed, nassauMatchId(strokeGameId(951), 0, 1))).toBe(false);
    expect(isSupersededNassauMatch(f.game, nassauMatchId(f.game.id, 0, 1))).toBe(false);
    // Only side pairs this format ever played count; invented IDs never existed.
    const singles = { ...fixture().game, sidesVersion: 1 };
    expect(isSupersededNassauMatch(singles, nassauMatchId(singles.id, 0, 1))).toBe(true);
    expect(isSupersededNassauMatch(singles, nassauMatchId(singles.id, 1, 0))).toBe(false);
    expect(isSupersededNassauMatch(singles, nassauMatchId(singles.id, 9, 10))).toBe(false);
  });

  it('raises the sides version only when golfers move after scoring starts', () => {
    const f = fixture('two-v-two-best-ball');
    const [red, blue] = [required(f.game.sides[0]), required(f.game.sides[1])];
    const newPartners = { ...f.game, sides: [
      { ...red, playerIds: [required(red.playerIds[0]), required(blue.playerIds[0])] },
      { ...blue, playerIds: [required(red.playerIds[1]), required(blue.playerIds[1])] },
    ] };
    const renamed = { ...f.game, sides: [{ ...red, name: 'Fictional renamed side' }, blue] };
    expect(expectedNassauSidesVersion(f.game, newPartners, false)).toBeUndefined();
    expect(expectedNassauSidesVersion(f.game, renamed, true)).toBeUndefined();
    expect(expectedNassauSidesVersion(f.game, newPartners, true)).toBe(1);
    expect(expectedNassauSidesVersion({ ...f.game, sidesVersion: 1 }, newPartners, true)).toBe(2);
    expect(withNassauSidesVersion({ ...f.game, sidesVersion: 1 }, renamed, true)).toEqual({ ...renamed, sidesVersion: 1 });
    expect(withNassauSidesVersion(f.game, { ...renamed, sidesVersion: 4 }, true)).toEqual(renamed);
  });

  it('flags a concession saved for earlier sides for review and scores that hole from strokes instead', () => {
    const f = fixture();
    const cards = played(f.cards, 2, (player) => player === 0 ? 4 : 3);
    const records = [record(f.game.id, f.matchId, 1, 'side-a')];
    const swapped = { ...f.game, sides: [...f.game.sides].reverse(), sidesVersion: 1 };
    const result = calculateNassau(swapped, f.snapshot, cards, records);
    // The second golfer is side A now and won both holes on strokes; the old concession is not reused.
    expect(result.matches[0]?.id).toBe(nassauMatchId(f.game.id, 0, 1, 1));
    expect(result.matches[0]?.holes.slice(0, 2).map((hole) => [hole.source, hole.outcome]))
      .toEqual([['scores', 'side-a'], ['scores', 'side-a']]);
    expect(result.issues).toEqual([{ code: 'superseded-outcome', number: 1 }]);
    expect(result.status).toBe('in-progress');
    expect(result.pressOptions.length).toBeGreaterThan(0);
    // The same record under the original sides is still counted as the concession it was.
    expect(calculateNassau(f.game, f.snapshot, cards, records).matches[0]?.holes[0]?.source).toBe('override');
  });

  it('keeps a press saved for earlier sides for review without making the game unavailable', () => {
    const f = fixture();
    const cards = played(f.cards, 2, (player) => player === 0 ? 3 : 4);
    const press = declaration(f, cards);
    const records = [pressRecord(f.game.id, press)];
    const swapped = { ...f.game, sides: [...f.game.sides].reverse(), sidesVersion: 1 };
    const result = calculateNassau(swapped, f.snapshot, played(f.cards, 18, (player) => player === 0 ? 3 : 4), records);
    expect(result.stalePresses).toEqual([press]);
    expect(result.issues).toEqual([{ code: 'superseded-press', pressId: press.id }]);
    expect(result.matches[0]?.bets.some((bet) => bet.manualPress !== null)).toBe(false);
    expect(result.status).toBe('complete');
    expect(result.settlement.status).toBe('complete');
    expect(hasCurrentNassauPress(f.game, records)).toBe(true);
    expect(hasCurrentNassauPress(swapped, records)).toBe(false);
    // A new press on the new sides is allowed and counted alongside the one kept for review.
    const fresh = { id: strokeGameId(990), ...required(calculateNassau(swapped, f.snapshot, played(f.cards, 2,
      (player) => player === 1 ? 3 : 4), records).pressOptions[0]) };
    expect(fresh.matchId).toBe(nassauMatchId(f.game.id, 0, 1, 1));
    expect(validateNassauManualPress(swapped, f.snapshot, played(f.cards, 2, (player) => player === 1 ? 3 : 4), records, fresh))
      .toEqual({ valid: true });
  });

  it('still fails closed for an unknown match ID alongside records kept for earlier sides', () => {
    const f = fixture();
    const changed = { ...f.game, sidesVersion: 1 };
    for (const unknown of ['unknown-match', nassauMatchId(f.game.id, 1, 0)]) {
      const records: NassauHoleRecord[] = [{ number: 1, gameId: f.game.id, gameEtag: 'fictional-game-revision',
        outcomes: [{ matchId: f.matchId, outcome: 'halved' }, { matchId: unknown, outcome: 'halved' }], presses: [] }];
      const result = calculateNassau(changed, f.snapshot, f.cards, records);
      expect(result.issues).toContainEqual({ code: 'unknown-match', number: 1 });
      expect(result.status).toBe('unavailable');
    }
  });
});

/** A Nassau with the turn-press rule, its group teeing off on `startingHole`. Stakes are $1 / $2 / $3. */
function turnPressFixture(variant: NassauVariant = 'singles', startingHole = 1) {
  const f = fixture(variant);
  const game: NassauGameDefinition = { ...f.game, turnPress: 'one-down-v1' };
  const snapshot = { ...f.snapshot, groups: f.snapshot.groups.map((group) => ({ ...group, startingHole })) };
  return { ...f, game, snapshot };
}

/** Every golfer scores 4, except the listed winners, who make 3 on their holes. */
function holesWonBy(cards: readonly Scorecard[], through: number, wins: Readonly<Record<number, readonly number[]>>) {
  return played(cards, through, (player, hole) => wins[player]?.includes(hole) ? 3 : 4);
}

/** A playing sequence over all 18 holes: the second golfer (side B) loses hole 1 and halves the rest. */
const oneDownAtTheTurn = { 0: [1] };

/** The cards of a group that started on 10 and has played only 10–18 so far. */
function backNineOnly(cards: readonly Scorecard[]): readonly Scorecard[] {
  return cards.map((card) => ({ ...card, holes: card.holes.map((hole) =>
    hole.number < 10 ? { ...hole, score: { kind: 'unplayed' as const } } : hole) }));
}

function turnPressRecord(gameId: string, press: NassauTurnPress, number = press.startHole): NassauHoleRecord {
  return { number, gameId, gameEtag: 'fictional-game-revision', outcomes: [], presses: [], turnPresses: [press] };
}

function turnDeclaration(f: ReturnType<typeof turnPressFixture>, cards: readonly Scorecard[], matchId = f.matchId,
  id = strokeGameId(985)): NassauTurnPress {
  const options = calculateNassau(f.game, f.snapshot, cards).turnPressOptions ?? [];
  return { id, ...required(options.find((option) => option.matchId === matchId)) };
}

function betOf(result: ReturnType<typeof calculateNassau>, id: string) {
  return result.matches.flatMap((match) => match.bets).find((bet) => bet.id === id);
}

describe('Nassau turn press', () => {
  it('lets the side exactly 1 down press the second nine at the turn, doubling only that bet', () => {
    const f = turnPressFixture();
    const turn = holesWonBy(f.cards, 9, oneDownAtTheTurn);
    const press = turnDeclaration(f, turn);
    expect(press).toMatchObject({ matchId: f.matchId, betId: `${f.matchId}:back`, pressingSide: 'b',
      declaredAfterHole: 9, startHole: 10 });
    expect(press.proof.startsWith('nassau-turn-v1:')).toBe(true);
    expect(validateNassauTurnPress(f.game, f.snapshot, turn, [], press)).toEqual({ valid: true });

    const records = [turnPressRecord(f.game.id, press)];
    const result = calculateNassau(f.game, f.snapshot, holesWonBy(f.cards, 18, oneDownAtTheTurn), records);
    expect(result.matches[0]?.bets.map((bet) => [bet.segment, bet.stakeMinor]))
      .toEqual([['front', 100], ['back', 400], ['overall', 300]]);
    expect(betOf(result, `${f.matchId}:back`)?.turnPress).toEqual(press);
    expect(betOf(result, `${f.matchId}:front`)).not.toHaveProperty('turnPress');
    expect(result.staleTurnPresses).toEqual([]);
    expect(result.turnPressOptions).toEqual([]);
    expect(result.status).toBe('complete');
  });

  it('offers no turn press when the match is all square, 2 down, or the first nine is unfinished', () => {
    const f = turnPressFixture();
    const allSquare = holesWonBy(f.cards, 9, {});
    const twoDown = holesWonBy(f.cards, 9, { 0: [1, 2] });
    const unfinished = holesWonBy(f.cards, 8, oneDownAtTheTurn);
    for (const cards of [allSquare, twoDown, unfinished]) {
      expect(calculateNassau(f.game, f.snapshot, cards).turnPressOptions).toEqual([]);
    }
  });

  it('refuses a turn press called by the side 1 up, twice for one match, or with a reused ID', () => {
    const f = turnPressFixture();
    const turn = holesWonBy(f.cards, 9, oneDownAtTheTurn);
    const press = turnDeclaration(f, turn);
    const byLeader = { ...press, pressingSide: 'a' as const };
    expect(validateNassauTurnPress(f.game, f.snapshot, turn, [], byLeader))
      .toEqual({ valid: false, reason: 'ineligible-or-stale' });
    const records = [turnPressRecord(f.game.id, press)];
    expect(validateNassauTurnPress(f.game, f.snapshot, turn, records, press))
      .toEqual({ valid: false, reason: 'duplicate-id' });
    expect(validateNassauTurnPress(f.game, f.snapshot, turn, records, { ...press, id: strokeGameId(986) }))
      .toEqual({ valid: false, reason: 'already-pressed' });
  });

  it('closes once the second nine starts, but keeps counting a turn press saved in time', () => {
    const f = turnPressFixture();
    const press = turnDeclaration(f, holesWonBy(f.cards, 9, oneDownAtTheTurn));
    const started = holesWonBy(f.cards, 10, oneDownAtTheTurn);
    expect(calculateNassau(f.game, f.snapshot, started).turnPressOptions).toEqual([]);
    expect(validateNassauTurnPress(f.game, f.snapshot, started, [], press).valid).toBe(false);
    const saved = calculateNassau(f.game, f.snapshot, started, [turnPressRecord(f.game.id, press)]);
    expect(betOf(saved, `${f.matchId}:back`)?.stakeMinor).toBe(400);
  });

  it('closes as soon as any golfer in the match has scored any second-nine hole, even out of order', () => {
    const f = turnPressFixture();
    const turn = holesWonBy(f.cards, 9, oneDownAtTheTurn);
    const press = turnDeclaration(f, turn);
    const oneGolferOnTen = strokeGameCards(turn, 10, [{ kind: 'strokes', strokes: 4 }]);
    const pickupOnFourteen = strokeGameCards(turn, 14, [{ kind: 'unplayed' }, { kind: 'picked-up' }]);
    const concededTwelve = [record(f.game.id, f.matchId, 12, 'side-a')];
    for (const [cards, records] of [[oneGolferOnTen, []], [pickupOnFourteen, []], [turn, concededTwelve]] as const) {
      expect(calculateNassau(f.game, f.snapshot, cards, records).turnPressOptions).toEqual([]);
      expect(validateNassauTurnPress(f.game, f.snapshot, cards, records, press).valid).toBe(false);
    }
  });

  it('doubles every second-nine press, automatic or manual, because presses copy their parent stake', () => {
    const base = turnPressFixture();
    const f = { ...base, game: { ...base.game, automaticPresses: true } };
    const press = turnDeclaration(f, holesWonBy(f.cards, 9, oneDownAtTheTurn));
    const records = [turnPressRecord(f.game.id, press)];
    // Side B then wins 10 and 11, going 2 up on the doubled second nine.
    const cards = holesWonBy(f.cards, 12, { 0: [1], 1: [10, 11] });
    const result = calculateNassau(f.game, f.snapshot, cards, records);
    const back = result.matches[0]?.bets.filter((bet) => bet.segment === 'back') ?? [];
    expect(back.map((bet) => [bet.origin, bet.startHole, bet.stakeMinor]))
      .toEqual([['primary', 10, 400], ['automatic', 12, 400]]);
    const manualOption = required(result.pressOptions.find((option) => option.parentBetId === `${f.matchId}:back`));
    const manual = { id: strokeGameId(987), ...manualOption };
    const withManual = calculateNassau(f.game, f.snapshot, cards, [...records, pressRecord(f.game.id, manual)]);
    expect(betOf(withManual, nassauManualBetId(f.game.id, manual.id))?.stakeMinor).toBe(400);
    expect(betOf(withManual, `${f.matchId}:front`)?.stakeMinor).toBe(100);
    expect(betOf(withManual, `${f.matchId}:overall`)?.stakeMinor).toBe(300);
  });

  it('keeps the second nine at twice the stake after a stake edit, without making the receipt stale', () => {
    const f = turnPressFixture();
    const press = turnDeclaration(f, holesWonBy(f.cards, 9, oneDownAtTheTurn));
    const repriced = { ...f.game, stakes: { ...f.game.stakes, frontMinor: 150, backMinor: 250 } };
    const result = calculateNassau(repriced, f.snapshot, holesWonBy(f.cards, 18, oneDownAtTheTurn),
      [turnPressRecord(f.game.id, press)]);
    expect(betOf(result, `${f.matchId}:back`)?.stakeMinor).toBe(500);
    expect(result.staleTurnPresses).toEqual([]);
    expect(result.issues).toEqual([]);
  });

  it('follows a back-nine start: 10–18 is the first nine, and the press doubles 1–9', () => {
    const f = turnPressFixture('singles', 10);
    const printedFrontPlayed = holesWonBy(f.cards, 9, oneDownAtTheTurn);
    expect(calculateNassau(f.game, f.snapshot, printedFrontPlayed).turnPressOptions).toEqual([]);
    const press = turnDeclaration(f, backNineOnly(holesWonBy(f.cards, 18, { 0: [10] })));
    expect(press).toMatchObject({ declaredAfterHole: 18, startHole: 1, pressingSide: 'b' });
    const result = calculateNassau(f.game, f.snapshot, holesWonBy(f.cards, 18, { 0: [10] }), [turnPressRecord(f.game.id, press)]);
    expect(result.matches[0]?.bets.map((bet) => [bet.segment, bet.startHole, bet.endHole, bet.stakeMinor]))
      .toEqual([['front', 10, 18, 100], ['back', 1, 9, 400], ['overall', 10, 9, 300]]);
  });

  it('leaves games without the rule on printed nines, with no turn press and their original result shape', () => {
    const f = turnPressFixture('singles', 10);
    const { turnPress: _rule, ...legacy } = f.game;
    void _rule;
    const cards = holesWonBy(f.cards, 18, { 0: [10] });
    const result = calculateNassau(legacy, f.snapshot, cards);
    expect(result).not.toHaveProperty('turnPressOptions');
    expect(result).not.toHaveProperty('staleTurnPresses');
    expect(result.matches[0]?.bets.map((bet) => [bet.segment, bet.startHole, bet.endHole]))
      .toEqual([['front', 1, 9], ['back', 10, 18], ['overall', 1, 18]]);
    // A turn-press receipt on such a game is never counted.
    const press = turnDeclaration(f, backNineOnly(cards));
    const withReceipt = calculateNassau(legacy, f.snapshot, cards, [turnPressRecord(f.game.id, press)]);
    expect(betOf(withReceipt, `${f.matchId}:back`)?.stakeMinor).toBe(200);
    expect(withReceipt.staleTurnPresses).toEqual([press]);
    expect(withReceipt.issues).toContainEqual({ code: 'stale-turn-press', pressId: press.id });
  });

  it('keeps a turn press that no longer fits a corrected first nine for review, without counting it', () => {
    const f = turnPressFixture();
    const press = turnDeclaration(f, holesWonBy(f.cards, 9, oneDownAtTheTurn));
    const corrected = holesWonBy(f.cards, 18, {});
    const result = calculateNassau(f.game, f.snapshot, corrected, [turnPressRecord(f.game.id, press)]);
    expect(result.staleTurnPresses).toEqual([press]);
    expect(result.issues).toEqual([{ code: 'stale-turn-press', pressId: press.id }]);
    expect(betOf(result, `${f.matchId}:back`)?.stakeMinor).toBe(200);
    expect(betOf(result, `${f.matchId}:back`)).not.toHaveProperty('turnPress');
    expect(result.status).toBe('unavailable');
    expect(result.settlement.players.every((player) => player.netMinor === null)).toBe(true);
  });

  it('fails closed for a receipt on the wrong hole or two receipts for one match', () => {
    const f = turnPressFixture();
    const press = turnDeclaration(f, holesWonBy(f.cards, 9, oneDownAtTheTurn));
    const cards = holesWonBy(f.cards, 18, oneDownAtTheTurn);
    const wrongHole = calculateNassau(f.game, f.snapshot, cards, [turnPressRecord(f.game.id, press, 9)]);
    expect(wrongHole.staleTurnPresses).toEqual([press]);
    const second = { ...press, id: strokeGameId(988) };
    const twice = { ...turnPressRecord(f.game.id, press), turnPresses: [press, second] };
    const result = calculateNassau(f.game, f.snapshot, cards, [twice]);
    expect(result.staleTurnPresses).toEqual([press, second]);
    expect(betOf(result, `${f.matchId}:back`)?.stakeMinor).toBe(200);
  });

  it('lets each pairwise match decide alone', () => {
    const f = turnPressFixture('three-way');
    // The first golfer wins hole 1 against both others; the other two stay all square.
    const turn = holesWonBy(f.cards, 9, oneDownAtTheTurn);
    const options = calculateNassau(f.game, f.snapshot, turn).turnPressOptions ?? [];
    const pressed = nassauMatchId(f.game.id, 0, 1);
    expect(options.map((option) => option.matchId)).toEqual([pressed, nassauMatchId(f.game.id, 0, 2)]);
    const press = turnDeclaration(f, turn, pressed);
    const result = calculateNassau(f.game, f.snapshot, holesWonBy(f.cards, 18, oneDownAtTheTurn),
      [turnPressRecord(f.game.id, press)]);
    expect(result.matches.map((match) => betOf(result, `${match.id}:back`)?.stakeMinor)).toEqual([400, 200, 200]);
  });

  it('reports a doubled stake too large to count as unavailable', () => {
    const base = turnPressFixture();
    const f = { ...base, game: { ...base.game, stakes: { ...base.game.stakes, backMinor: Number.MAX_SAFE_INTEGER } } };
    const press = turnDeclaration(f, holesWonBy(f.cards, 9, oneDownAtTheTurn));
    const result = calculateNassau(f.game, f.snapshot, holesWonBy(f.cards, 18, oneDownAtTheTurn),
      [turnPressRecord(f.game.id, press)]);
    expect(betOf(result, `${f.matchId}:back`)).toMatchObject({ stakeMinor: null, status: 'unavailable' });
    expect(result.status).toBe('unavailable');
  });

  it('keeps a turn press saved for earlier sides for review, and counts it toward the handicap lock', () => {
    const f = turnPressFixture();
    const press = turnDeclaration(f, holesWonBy(f.cards, 9, oneDownAtTheTurn));
    const records = [turnPressRecord(f.game.id, press)];
    expect(hasCurrentNassauPress(f.game, records)).toBe(true);
    const swapped = { ...f.game, sides: [...f.game.sides].reverse(), sidesVersion: 1 };
    const result = calculateNassau(swapped, f.snapshot, holesWonBy(f.cards, 18, oneDownAtTheTurn), records);
    expect(result.issues).toEqual([{ code: 'superseded-turn-press', pressId: press.id }]);
    expect(result.staleTurnPresses).toEqual([press]);
    expect(result.status).toBe('complete');
    expect(hasCurrentNassauPress(swapped, records)).toBe(false);
  });

  it('never gives Match Play a turn press', () => {
    const f = turnPressFixture();
    const matchPlay = { ...f.game, kind: 'match-play' as const,
      stakes: { ...f.game.stakes, frontMinor: 0, backMinor: 0 } };
    expect(nassauConfigurationIssues(matchPlay, f.snapshot)).toContainEqual({ code: 'invalid-definition' });
  });
});
