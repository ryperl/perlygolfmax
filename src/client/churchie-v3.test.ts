import { describe, expect, it, vi } from 'vitest';
import { churchieV3Fixture } from '../domain/churchie-v3.test-support.js';
import { fictionalChange } from './scoring.test-support.js';
import { createScoresClient } from './scoring.js';
import { leanRoundScores, leanScoreWriteResult } from '../contracts/lean-round-scores.js';
import { strokeGameId } from '../domain/stroke-games.test-support.js';

describe('Churchie v3 declaration client transport', () => {
  it('negotiates custom names across reads, game saves, score saves and history while accepting an unchanged old API', async () => {
    const f = churchieV3Fixture(9);
    const base = f.round();
    if (!base.games) throw new Error('Missing fictional games.');
    const game = { ...f.game, name: 'Fictional evening challenge' };
    const round = { ...base, churchyCustomNames: true as const, games: { ...base.games,
      configuration: { ...base.games.configuration, games: [game] } } };
    const change = { ...fictionalChange, eventId: round.eventId, roundId: round.roundId,
      playerId: f.ids[0] ?? '', after: round.cards[0]?.holes[0]?.score ?? { kind: 'unplayed' as const } };
    const send = vi.fn<typeof fetch>();
    const client = createScoresClient('https://fictional.example.test/api', () => Promise.resolve('fictional-token'), send, 'None');
    const signal = new AbortController().signal;
    for (const wire of [round, leanRoundScores(round, false, false, false, false, false, true), base]) {
      send.mockResolvedValueOnce(new Response(JSON.stringify(wire)));
      expect(await client.load(round.eventId, round.roundId, signal)).toEqual(wire === base ? base : round);
    }
    const gameChange = { id: strokeGameId(992), eventId: round.eventId, roundId: round.roundId,
      expectedEtag: base.games.configuration.etag, before: [f.game], after: [game],
      recordedAt: fictionalChange.recordedAt, recordedBy: fictionalChange.recordedBy };
    send.mockResolvedValueOnce(new Response(JSON.stringify({ round, change: gameChange })));
    expect(await client.saveGames(round.eventId, round.roundId, [game], gameChange.expectedEtag, gameChange.id, signal))
      .toEqual({ round, change: gameChange });
    send.mockResolvedValueOnce(new Response(JSON.stringify(leanScoreWriteResult({ round, change }, false, false, false, false, false, true))));
    expect(await client.save(round.eventId, round.roundId, change.playerId, change.holeNumber,
      change.after, change.expectedEtag, change.id, signal)).toEqual({ round, change });
    send.mockResolvedValueOnce(new Response(JSON.stringify({ changes: [change] })));
    expect(await client.history(round.eventId, round.roundId, change.playerId, signal)).toEqual({ changes: [change] });
    for (const [url] of send.mock.calls) {
      expect(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url).toContain('churchyNames=1');
    }
  });

  it('negotiates Paree alongside Murphy and retains a pending canonical target through full/lean reads and retry acknowledgements', async () => {
    const f = churchieV3Fixture(9);
    const churchie = { ...f.declaration(1, f.ids), players: [{ playerId: f.ids[1] ?? '', counts: {},
      calls: [{ id: strokeGameId(986), kind: 'paree' as const, result: 'pending' as const, pareeTarget: 'par' as const }] }] };
    const score = { kind: 'strokes' as const, strokes: 4, churchy: churchie };
    const round = { ...f.round(f.cards.map((card, index) => index ? card : { ...card,
      holes: card.holes.map((hole) => hole.number === 1 ? { ...hole, score } : hole) })),
    churchyMurphyTargets: true as const, churchyPareeTargets: true as const };
    const result = { round, change: { ...fictionalChange, eventId: round.eventId, roundId: round.roundId,
      playerId: f.ids[0] ?? '', after: score } };
    const send = vi.fn<typeof fetch>();
    const client = createScoresClient('https://fictional.example.test/api', () => Promise.resolve('fictional-token'), send, 'None');
    const signal = new AbortController().signal;
    for (const wire of [round, leanRoundScores(round, true, true)]) {
      send.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(wire))));
      expect(await client.load(round.eventId, round.roundId, signal)).toEqual(round);
    }
    send.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(leanScoreWriteResult(result, true, true)))));
    for (let attempt = 0; attempt < 2; attempt++) expect(await client.save(round.eventId, round.roundId,
      result.change.playerId, 1, score, result.change.expectedEtag, result.change.id, signal)).toEqual(result);
    expect(send.mock.calls[2]).toEqual(send.mock.calls[3]);
    for (const [url] of send.mock.calls) {
      expect(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url).toContain('murphy=score-v1&paree=score-v1');
    }
  });

  it('negotiates target-aware full/lean reads and preserves the canonical target and request identity in acknowledgements', async () => {
    const f = churchieV3Fixture(9);
    const churchie = { ...f.declaration(1, f.ids), players: [{ playerId: f.ids[0] ?? '',
      counts: { sandy: 1, pully: 1 }, calls: [{ id: strokeGameId(985), kind: 'murphy' as const,
        result: 'pending' as const, murphyTarget: 'birdie' as const, murphyPresses: 2 as const }] }] };
    const score = { kind: 'strokes' as const, strokes: 4, churchy: churchie };
    const round = { ...f.round(f.cards.map((card, index) => index ? card : { ...card,
      holes: card.holes.map((hole) => hole.number === 1 ? { ...hole, score } : hole) })),
    churchyMurphyTargets: true as const };
    const result = { round, change: { ...fictionalChange, eventId: round.eventId, roundId: round.roundId,
      playerId: f.ids[0] ?? '', after: score } };
    const send = vi.fn<typeof fetch>();
    const client = createScoresClient('https://fictional.example.test/api', () => Promise.resolve('fictional-token'), send, 'None');
    const signal = new AbortController().signal;
    for (const wire of [round, leanRoundScores(round, true)]) {
      send.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(wire))));
      expect(await client.load(round.eventId, round.roundId, signal)).toEqual(round);
    }
    send.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(leanScoreWriteResult(result, true)))));
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await client.save(round.eventId, round.roundId, result.change.playerId, 1, score,
        result.change.expectedEtag, result.change.id, signal)).toEqual(result);
    }
    expect(send.mock.calls[2]).toEqual(send.mock.calls[3]);
    for (const [url] of send.mock.calls) {
      expect(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url).toContain('murphy=score-v1');
    }
  });

  it('uses the dedicated 12 KiB game route and validates coherent acknowledgements and retry identity', async () => {
    const f = churchieV3Fixture(9, 7);
    const churchie = { ...f.declaration(7, f.ids), players: [{ playerId: f.ids[0] ?? '', counts: { other: 2 },
      calls: Array.from({ length: 60 }, (_, index) => ({ id: strokeGameId(950 + index), kind: 'murphy' as const, result: 'pending' as const })) }] };
    const score = { kind: 'strokes' as const, strokes: 4, churchy: churchie };
    const round = f.round(f.cards.map((card, index) => index ? card : { ...card,
      holes: card.holes.map((hole) => hole.number === 7 ? { ...hole, score } : hole) }));
    const result = { round, change: { ...fictionalChange, eventId: round.eventId, roundId: round.roundId,
      playerId: f.ids[0] ?? '', holeNumber: 7, after: score } };
    const send = vi.fn<typeof fetch>().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(leanScoreWriteResult(result)))));
    const client = createScoresClient('https://fictional.example.test/api', () => Promise.resolve('fictional-token'), send, 'None');
    const signal = new AbortController().signal;
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await client.save(round.eventId, round.roundId, result.change.playerId, 7,
        score, result.change.expectedEtag, result.change.id, signal)).toEqual(result);
    }
    expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
    expect(send.mock.calls[0]?.[0]).toContain('/holes/7/games?format=lean');
    const body = send.mock.calls[0]?.[1]?.body;
    expect(typeof body === 'string' ? body.length : 0).toBeGreaterThan(4096);
  });

  it('accepts server-authored late recovery without rewriting requested rank, rejects changed raw or derived data', async () => {
    const f = churchieV3Fixture(9);
    const request = { kind: 'strokes' as const, strokes: 4, churchy: f.declaration(1, f.ids) };
    const score = { ...request, churchy: { ...request.churchy, rotation: { playerIds: f.ids, recordedLate: true as const } } };
    const round = f.round(f.cards.map((card, index) => index ? card : { ...card,
      holes: card.holes.map((hole) => hole.number === 1 ? { ...hole, score } : hole) }));
    const result = { round, change: { ...fictionalChange, eventId: round.eventId, roundId: round.roundId,
      playerId: f.ids[0] ?? '', after: score } };
    const send = vi.fn<typeof fetch>().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(leanScoreWriteResult(result)))));
    const client = createScoresClient('https://fictional.example.test/api', () => Promise.resolve('fictional-token'), send);
    const signal = new AbortController().signal;
    expect(await client.save(round.eventId, round.roundId, result.change.playerId, 1, request,
      result.change.expectedEtag, result.change.id, signal)).toEqual(result);
    const wire = leanScoreWriteResult(result);
    const games = wire.round.round.games;
    const bad = { ...wire, round: { ...wire.round, round: { ...wire.round.round,
      games: games && { ...games, results: games.results.map((entry) => ({ ...entry,
        churchy: entry.churchy && { ...entry.churchy, holes: entry.churchy.holes.map((hole) => ({ ...hole, stake: 3 })) },
      })) },
    } } };
    send.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(bad))));
    await expect(client.save(round.eventId, round.roundId, result.change.playerId, 1, request,
      result.change.expectedEtag, result.change.id, signal)).rejects.toThrow('uncertain');
  });
});
