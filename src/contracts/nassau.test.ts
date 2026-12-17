import { describe, expect, it } from 'vitest';
import type { NassauGameDefinition, NassauHoleRecord, NassauManualPress, NassauRoundContext, NassauTurnPress }
  from '../domain/nassau.js';
import { calculateNassau, calculateNassauFromHandicaps, nassauMatchId } from '../domain/nassau.js';
import { publishedCourseHandicaps } from '../domain/playing-handicaps.js';
import { isHoleScore } from './scoring.js';
import { strokeGameFixture, strokeGameId } from '../domain/stroke-games.test-support.js';
import { isMatchPlayDefinition, isNassauDefinition, isNassauHoleRecord, isNassauManualPress, isNassauResults,
  isNassauTurnPress, nassauDefinitionMatchesRound, nassauRecordsMatchGame } from './nassau.js';

function fixture() {
  const f = strokeGameFixture(18);
  const game: NassauGameDefinition = {
    id: strokeGameId(950), name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'net', groupNumber: 1,
    variant: 'singles', sides: f.snapshot.players.slice(0, 2).map((player, index) => ({
      id: strokeGameId(960 + index), name: `Fictional side ${String(index + 1)}`, playerIds: [player.playerId],
    })),
    stakes: { currency: 'USD', frontMinor: 0, backMinor: 101, overallMinor: 300 }, automaticPresses: true,
  };
  const matchId = nassauMatchId(game.id, 0, 1);
  const record: NassauHoleRecord = {
    number: 3, gameId: game.id, gameEtag: 'fictional-game-revision',
    outcomes: [{ matchId, outcome: 'side-b' }], presses: [],
  };
  const manual: NassauManualPress = {
    id: strokeGameId(980), matchId, parentBetId: `${matchId}:front`, declaredAfterHole: 2, startHole: 3,
    pressingSide: 'b', proof: 'nassau-v1:[]',
  };
  return { ...f, game, matchId, record, manual };
}

describe('Nassau runtime definition contracts', () => {
  it('accepts a positive whole sides version and binds records to that version\'s match IDs', () => {
    const f = fixture();
    expect(isNassauDefinition({ ...f.game, sidesVersion: 1 })).toBe(true);
    for (const sidesVersion of [0, -1, 1.5, '1', null]) expect(isNassauDefinition({ ...f.game, sidesVersion })).toBe(false);
    const changed = { ...f.game, sidesVersion: 1 };
    expect(nassauRecordsMatchGame([f.record], changed)).toBe(false);
    const current = { ...f.record, outcomes: [{ matchId: nassauMatchId(f.game.id, 0, 1, 1), outcome: 'side-b' as const }] };
    expect(nassauRecordsMatchGame([current], changed)).toBe(true);
  });

  it('accepts each match-play variant with exactly its explicit sides, including reversed 1v2', () => {
    const f = fixture();
    const players = f.snapshot.players;
    const side = (index: number, selected: readonly number[]) => ({ id: strokeGameId(960 + index),
      name: `Fictional side ${String(index + 1)}`, playerIds: selected.map((index) => players[index]?.playerId ?? '') });
    for (const [variant, sides] of [
      ['singles', [side(0, [0]), side(1, [1])]],
      ['three-way', [side(0, [0]), side(1, [1]), side(2, [2])]],
      ['one-v-two', [side(0, [0]), side(1, [1, 2])]],
      ['one-v-two', [side(0, [0, 1]), side(1, [2])]],
      ['two-v-two-best-ball', [side(0, [0, 1]), side(1, [2, 3])]],
      ['two-v-two-aggregate', [side(0, [0, 1]), side(1, [2, 3])]],
    ] as const) {
      const game = { ...f.game, variant, sides };
      expect(isNassauDefinition(game)).toBe(true);
      expect(nassauDefinitionMatchesRound(game, f.snapshot)).toBe(true);
    }
  });

  it('rejects stroke-play Nassau, generic Stableford fields, malformed money and duplicated membership', () => {
    const f = fixture();
    const first = f.game.sides[0];
    expect(first).toBeDefined();
    for (const value of [
      null, {}, { ...f.game, variant: 'stroke-play' }, { ...f.game, format: 'individual' }, { ...f.game, teams: [] },
      { ...f.game, handicapAllowancePercent: 95 }, { ...f.game, automaticPresses: 1 },
      { ...f.game, basis: 'stableford' }, { ...f.game, id: 'not-a-uuid' },
      { ...f.game, sides: [first, first] }, { ...f.game, name: '' },
      { ...f.game, stakes: { ...f.game.stakes, frontMinor: -1 } },
      { ...f.game, stakes: { ...f.game.stakes, frontMinor: 1.5 } },
      { ...f.game, stakes: { ...f.game.stakes, frontMinor: Number.MAX_SAFE_INTEGER + 1 } },
      { ...f.game, stakes: { ...f.game.stakes, currency: 'EUR' } },
      { ...f.game, stakes: { frontMinor: 100, backMinor: 100, currency: 'USD' } },
    ]) expect(isNassauDefinition(value)).toBe(false);
    expect(nassauDefinitionMatchesRound({ ...f.game, groupNumber: 99 }, f.snapshot)).toBe(false);
  });
});

describe('Nassau saved record contracts', () => {
  it('round-trips a genuine 9-to-1 shared-circuit Front press into semantic validation without changing its identity', () => {
    const f = fixture();
    const game = { ...f.game, basis: 'gross' as const, playOrder: 'shared-group-v1' as const, automaticPresses: false };
    const round = { ...f.snapshot, groups: f.snapshot.groups.map((group) => ({ ...group, startingHole: 5 })) };
    const cards = f.cards.map((card, index) => ({ ...card, holes: card.holes.map((hole) => ({ ...hole,
      score: hole.number >= 5 && hole.number <= 9 ? { kind: 'strokes' as const, strokes: index === 0 ? 3 : 4 }
        : { kind: 'unplayed' as const } })) }));
    const option = calculateNassau(game, round, cards).pressOptions.find((option) => option.startHole === 1);
    if (!option) throw new Error('Missing fictional wrapped press');
    const press = { ...option, id: strokeGameId(981) };
    const record = { ...f.record, number: 1, outcomes: [], presses: [press] };
    expect(press).toMatchObject({ declaredAfterHole: 9, startHole: 1 });
    expect(isNassauManualPress(press)).toBe(true);
    expect(isNassauHoleRecord(record)).toBe(true);
    expect(isHoleScore({ kind: 'unplayed', nassau: [record] })).toBe(true);
    expect(nassauRecordsMatchGame([record], game)).toBe(true);
    expect(calculateNassau(game, round, cards, [record]).stalePresses).toEqual([]);
    expect(calculateNassau(game, round, cards, [{ ...record, presses: [{ ...press, proof: 'nassau-v1:[]' }] }])
      .stalePresses).toHaveLength(1);
  });
  it('checks structural declarations separately from actual source proof eligibility', () => {
    const f = fixture();
    expect(isNassauManualPress(f.manual)).toBe(true);
    const receipt = { ...f.record, presses: [f.manual] };
    expect(isNassauHoleRecord(receipt)).toBe(true);
    expect(nassauRecordsMatchGame([receipt], f.game)).toBe(true);
    const result = calculateNassau(f.game, f.snapshot, f.cards, [receipt]);
    expect(result.stalePresses).toEqual([f.manual]);
    expect(result.settlement.status).toBe('unavailable');
  });

  it('rejects invalid starts, unknown keys, duplicate outcomes and oversized/unbound declarations', () => {
    const f = fixture();
    for (const value of [
      { ...f.manual, startHole: 2 }, { ...f.manual, declaredAfterHole: 18, startHole: 19 },
      { ...f.manual, id: 'unstable-id' }, { ...f.manual, parentBetId: '' }, { ...f.manual, pressingSide: 'c' },
      { ...f.manual, proof: '' }, { ...f.manual, proof: `nassau-v1:${'a'.repeat(8192)}` },
      { ...f.manual, stakeMinor: 1 },
    ]) expect(isNassauManualPress(value)).toBe(false);
    for (const value of [
      { ...f.record, number: 0 }, { ...f.record, gameEtag: '*' }, { ...f.record, actorId: strokeGameId(990) },
      { ...f.record, outcomes: [...f.record.outcomes, ...f.record.outcomes] },
      { ...f.record, outcomes: [{ matchId: f.matchId, outcome: 'fabricated-score' }] },
      { ...f.record, number: 1, presses: [f.manual] },
      { ...f.record, number: f.manual.declaredAfterHole, presses: [f.manual] },
      { ...f.record, presses: [f.manual, f.manual] },
    ]) expect(isNassauHoleRecord(value)).toBe(false);
  });

  it('rejects cross-game/match references, repeated holes and request IDs across transport records', () => {
    const f = fixture();
    expect(nassauRecordsMatchGame([f.record, f.record], f.game)).toBe(false);
    expect(nassauRecordsMatchGame([{ ...f.record, gameId: strokeGameId(999) }], f.game)).toBe(false);
    expect(nassauRecordsMatchGame([{ ...f.record, outcomes: [{ matchId: 'unknown', outcome: 'halved' }] }], f.game)).toBe(false);
    expect(nassauRecordsMatchGame([{ ...f.record, presses: [{ ...f.manual, matchId: 'unknown' }] }], f.game)).toBe(false);
    const next = { ...f.manual, declaredAfterHole: 3, startHole: 4 };
    expect(nassauRecordsMatchGame([{ ...f.record, presses: [f.manual] },
      { ...f.record, number: 4, presses: [next] }], f.game)).toBe(false);
  });
});

describe('Nassau authoritative result contracts', () => {
  it('recomputes public CH results without raw HI and rejects forged receipts, money and private fields', () => {
    const f = fixture();
    const round: NassauRoundContext = {
      id: f.snapshot.id, courseVersionId: f.snapshot.courseVersionId,
      teeProfile: { id: f.snapshot.teeProfile.id, holeCount: f.snapshot.teeProfile.holeCount,
        holes: f.snapshot.teeProfile.holes, strokeAllocation: f.snapshot.teeProfile.strokeAllocation },
      groups: f.snapshot.groups, players: f.snapshot.players.map(({ playerId, displayName }) => ({ playerId, displayName })),
    };
    const published = { courseHandicaps: publishedCourseHandicaps(f.snapshot) };
    const result = calculateNassauFromHandicaps(f.game, round, f.cards, [], published);
    expect(nassauDefinitionMatchesRound(f.game, round)).toBe(true);
    expect(isNassauResults(result, f.game, round, f.cards, [], published)).toBe(true);
    expect(isNassauResults(result, f.game, f.snapshot, f.cards, [], published)).toBe(true);
    expect(isNassauResults(result, f.game, round, f.cards, [], { courseHandicaps: [] })).toBe(false);
    for (const forged of [
      { ...result, status: 'unavailable' },
      { ...result, matches: [] },
      { ...result, settlement: { ...result.settlement, unallocatedMinor: 12 } },
      { ...result, settlement: { ...result.settlement, players: result.settlement.players.map((player) => ({ ...player, netMinor: 10 })) } },
      { ...result, rawHandicapObservation: 'private' },
    ]) expect(isNassauResults(forged, f.game, round, f.cards, [], published)).toBe(false);
    const knownUnavailable = { courseHandicaps: published.courseHandicaps.map((player) => ({
      ...player, courseHandicap: null, unavailableReason: 'missing-handicap-index' as const,
    })) };
    const unavailable = calculateNassauFromHandicaps(f.game, round, f.cards, [], knownUnavailable);
    expect(isNassauResults(unavailable, f.game, round, f.cards, [], knownUnavailable)).toBe(true);
    expect(isNassauResults(result, f.game, round, f.cards, [], knownUnavailable)).toBe(false);
  });

  it('keeps historically stale declarations visible in recomputed result validation', () => {
    const f = fixture();
    const records = [{ ...f.record, presses: [f.manual] }];
    const result = calculateNassau(f.game, f.snapshot, f.cards, records);
    const published = { courseHandicaps: publishedCourseHandicaps(f.snapshot) };
    expect(isNassauResults(result, f.game, f.snapshot, f.cards, records, published)).toBe(true);
    expect(isNassauResults({ ...result, stalePresses: [] }, f.game, f.snapshot, f.cards, records, published)).toBe(false);
  });
});

describe('Nassau turn-press contracts', () => {
  const f = fixture();
  const turnPress: NassauTurnPress = { id: strokeGameId(990), matchId: f.matchId, betId: `${f.matchId}:back`,
    startHole: 10, declaredAfterHole: 9, pressingSide: 'b', proof: 'nassau-turn-v1:[]' };
  const record: NassauHoleRecord = { ...f.record, number: 10, outcomes: [], turnPresses: [turnPress] };
  const turnGame: NassauGameDefinition = { ...f.game, turnPress: 'one-down-v1' };

  it('decodes the known turn-press setting on a Nassau', () => {
    expect(isNassauDefinition(turnGame)).toBe(true);
    expect(isNassauDefinition(f.game)).toBe(true);
  });

  it('fails closed on an unknown rule, and on Match Play', () => {
    expect(isNassauDefinition({ ...f.game, turnPress: 'one-down-v2' })).toBe(false);
    expect(isNassauDefinition({ ...f.game, turnPress: null })).toBe(false);
    const matchPlay = { ...f.game, kind: 'match-play', stakes: { ...f.game.stakes, frontMinor: 0, backMinor: 0 } };
    expect(isMatchPlayDefinition(matchPlay)).toBe(true);
    expect(isMatchPlayDefinition({ ...matchPlay, turnPress: 'one-down-v1' })).toBe(false);
  });

  it('decodes a turn-press receipt on its second-nine hole', () => {
    expect(isNassauTurnPress(turnPress)).toBe(true);
    expect(isNassauHoleRecord(record)).toBe(true);
    expect(isNassauHoleRecord(f.record)).toBe(true);
    expect(isHoleScore({ kind: 'unplayed', nassau: [record] })).toBe(true);
  });

  it('rejects malformed receipts', () => {
    const malformed: readonly unknown[] = [
      { ...turnPress, betId: `${f.matchId}:front` },
      { ...turnPress, proof: 'nassau-v1:[]' },
      { ...turnPress, pressingSide: 'c' },
      { ...turnPress, startHole: 9 },
      { ...turnPress, extra: true },
    ];
    for (const press of malformed) expect(isNassauHoleRecord({ ...record, turnPresses: [press] })).toBe(false);
    expect(isNassauHoleRecord({ ...record, turnPresses: [] })).toBe(false);
    // Two receipts for one match: a match presses at the turn once.
    const twice = [turnPress, { ...turnPress, id: strokeGameId(991) }];
    expect(isNassauHoleRecord({ ...record, turnPresses: twice })).toBe(false);
  });

  it('accepts a turn press only for a Nassau with the setting and one of its current matches', () => {
    expect(nassauRecordsMatchGame([record], turnGame)).toBe(true);
    expect(nassauRecordsMatchGame([record], f.game)).toBe(false);
    const otherMatch = { ...turnPress, matchId: 'fictional-match', betId: 'fictional-match:back' };
    expect(nassauRecordsMatchGame([{ ...record, turnPresses: [otherMatch] }], turnGame)).toBe(false);
  });
});
