import { describe, expect, it } from 'vitest';
import { isRoundGameDefinition } from './games.js';
import { isHoleScore, isRoundScores } from './scoring.js';
import { isSixesDefinition, isSixesHoleRecord, isSixesResult } from './sixes.js';
import { containsSixesGame, containsSixesLinkedDots } from './sixes-negotiation.js';
import { matchGamesFixture } from '../domain/match-games.test-support.js';
import { strokeGameId } from '../domain/stroke-games.test-support.js';
import type { HoleScore, Scorecard } from '../domain/scoring.js';
import type { SixesGameDefinition, SixesHoleRecord } from '../domain/sixes.js';
import { sameGameDefinitions } from '../domain/games.js';

/** A published 18-hole round with one Sixes game and its saved order on hole 1. */
function fixture() {
  const f = matchGamesFixture();
  const game: SixesGameDefinition = { id: strokeGameId(1700), name: 'Fictional 3s', kind: 'sixes', version: 1,
    basis: 'net', handicapRule: 'group-low-v1', groupNumber: 1, playerIds: f.ids, rotationHoles: 3,
    orderMode: 'approach', highLowSweep: true, stakeMinor: 100 };
  const record: SixesHoleRecord = { number: 1, gameId: game.id, gameEtag: 'fictional-game-revision',
    order: { playerIds: [...f.ids].reverse() } };
  const anchor = f.ids[0];
  /** Places the record on one golfer's card at hole 1. */
  function cardsWith(playerId: string | undefined, entry: SixesHoleRecord = record): readonly Scorecard[] {
    return f.cards.map((card) => card.playerId !== playerId ? card : { ...card, holes: card.holes.map((hole) =>
      hole.number === entry.number ? { ...hole, score: { ...hole.score, sixes: [entry] } as HoleScore } : hole) });
  }
  // The API always marks its explicit handicap rules, which a net SO game needs.
  const publish = (cards: readonly Scorecard[]) => ({ ...f.round(cards, [game]), gameHandicapRules: 1 as const });
  const round = publish(cardsWith(anchor));
  return { ...f, game, record, anchor, cardsWith, publish, round };
}

describe('Sixes definition contract', () => {
  it('accepts Sixes and 3s, gross without a rule and net with full CH or SO', () => {
    const { game } = fixture();
    expect(isSixesDefinition(game)).toBe(true);
    expect(isRoundGameDefinition(game)).toBe(true);
    expect(isSixesDefinition({ ...game, rotationHoles: 6, orderMode: 'tee-flip', highLowSweep: false })).toBe(true);
    expect(isSixesDefinition({ ...game, handicapRule: 'full-course-v1' })).toBe(true);
    const { handicapRule, ...gross } = { ...game, basis: 'gross' as const };
    void handicapRule;
    expect(isSixesDefinition({ ...gross, stakeMinor: null })).toBe(true);
  });

  it('rejects wrong golfer counts, other rotations, unknown order modes, bad stakes and unknown fields', () => {
    const { game, ids } = fixture();
    for (const invalid of [
      { ...game, playerIds: ids.slice(0, 3) }, { ...game, playerIds: [...ids, strokeGameId(9)] },
      { ...game, playerIds: [ids[0], ids[0], ids[1], ids[2]] }, { ...game, rotationHoles: 4 },
      { ...game, orderMode: 'tee' }, { ...game, highLowSweep: 'yes' }, { ...game, stakeMinor: -1 },
      { ...game, stakeMinor: 0.5 }, { ...game, version: 2 }, { ...game, extra: true }, { ...game, basis: 'gross' },
      { ...game, basis: 'net', handicapRule: undefined },
    ]) expect(isSixesDefinition(invalid)).toBe(false);
  });

  it('round-trips through setup comparison unchanged', () => {
    const { game } = fixture();
    const copy: unknown = JSON.parse(JSON.stringify(game));
    expect(isRoundGameDefinition(copy)).toBe(true);
    if (isRoundGameDefinition(copy)) expect(sameGameDefinitions([copy], [game])).toBe(true);
  });
});

describe('Sixes order receipt contract', () => {
  it('accepts four distinct golfers, with the late marker only as true', () => {
    const { record } = fixture();
    expect(isSixesHoleRecord(record)).toBe(true);
    expect(isSixesHoleRecord({ ...record, order: { ...record.order, recordedLate: true } })).toBe(true);
    expect(isSixesHoleRecord({ ...record, order: { ...record.order, recordedLate: false } })).toBe(false);
    expect(isSixesHoleRecord({ ...record, order: { playerIds: record.order.playerIds.slice(0, 3) } })).toBe(false);
    expect(isSixesHoleRecord({ ...record, order: { playerIds: ['', '', '', ''] } })).toBe(false);
    expect(isSixesHoleRecord({ ...record, extra: 1 })).toBe(false);
    expect(isHoleScore({ kind: 'strokes', strokes: 4, sixes: [record] })).toBe(true);
    expect(isHoleScore({ kind: 'strokes', strokes: 4, sixes: [record, record] })).toBe(false);
  });

  it('a published round accepts the receipt only on the group-first golfer’s card', () => {
    const f = fixture();
    expect(isRoundScores(f.round)).toBe(true);
    expect(isRoundScores(f.publish(f.cardsWith(f.ids[1])))).toBe(false);
  });

  it('ignores a receipt left by a deleted game, on any card', () => {
    const f = fixture();
    const orphan = { ...f.record, gameId: strokeGameId(1799) };
    expect(isRoundScores(f.publish(f.cardsWith(f.anchor, orphan)))).toBe(true);
    expect(isRoundScores(f.publish(f.cardsWith(f.ids[1], orphan)))).toBe(true);
  });
});

describe('Sixes result contract', () => {
  it('accepts the server result only when it equals a recalculation from the published round', () => {
    const f = fixture();
    const result = f.round.games?.results[0];
    expect(isSixesResult(result, f.game, f.round)).toBe(true);
    if (!result?.sixes) throw new Error('Expected a Sixes result.');
    const first = result.players[0];
    if (!first) throw new Error('Expected golfers.');
    expect(isSixesResult({ ...result, players: [{ ...first, totalPoints: 99 }, ...result.players.slice(1)] }, f.game, f.round))
      .toBe(false);
    expect(isSixesResult({ ...result, sixes: { ...result.sixes, firstHole: 2 } }, f.game, f.round)).toBe(false);
    // There is nothing to recalculate from without the round, so the browser does not trust it.
    expect(isSixesResult(result, f.game)).toBe(false);
  });
});

describe('Sixes negotiation scan', () => {
  it('finds Sixes definitions, results and order receipts anywhere in a response', () => {
    const f = fixture();
    expect(containsSixesGame({ round: { games: { configuration: { games: [f.game] } } } })).toBe(true);
    expect(containsSixesGame({ change: { after: { kind: 'strokes', strokes: 4, sixes: [f.record] } } })).toBe(true);
  });

  it('ignores other games, empty receipt lists and the bare word', () => {
    expect(containsSixesGame({ games: [{ kind: 'nines' }, { kind: 'dots', rotationHoles: 6 }], label: 'sixes' })).toBe(false);
    expect(containsSixesGame({ score: { kind: 'strokes', strokes: 4, sixes: [] } })).toBe(false);
    expect(containsSixesGame({ supportedGameKinds: ['nines', 'sixes'] })).toBe(false);
  });

  it('finds Dots linked to a Sixes game, but not Dots linked to Wolf or Nines', () => {
    const f = fixture();
    const linked = (linkedGameId: string) => ({ kind: 'dots', mode: 'linked', linkedGameId });
    expect(containsSixesLinkedDots({ games: [f.game, linked(f.game.id)] })).toBe(true);
    expect(containsSixesLinkedDots({ games: [f.game, linked('fictional-wolf-id')] })).toBe(false);
    expect(containsSixesLinkedDots({ games: [{ kind: 'nines', id: 'fictional-nines-id' }, linked('fictional-nines-id')] }))
      .toBe(false);
    expect(containsSixesLinkedDots({ games: [f.game] })).toBe(false);
  });
});
