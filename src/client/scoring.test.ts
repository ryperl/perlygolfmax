import { describe, expect, it, vi } from 'vitest';
import { isRecord } from '../contracts/events';
import { createScoresClient } from './scoring';
import { fictionalChange, fictionalRoundScores, gameResult, scoreResult, withGameResults } from './scoring.test-support';
import { fictionalId } from './catalog.test-support';
import { EventChangedError, SessionExpiredError } from './events';
import { maximumExactHoleStrokes } from '../domain/scoring';
import type { RoundGameDefinition, TeamGameDefinition } from '../domain/games';
import { maximumGameConfigurationBytes } from '../domain/games';
import { stablefordPoints } from '../domain/stableford';
import { leanRoundScores, leanScoreWriteResult } from '../contracts/lean-round-scores';
import { leanScoresFixture } from '../contracts/lean-round-scores.test-support';
import { createHash } from 'node:crypto';
import { privateReadPartCharacters } from '../contracts/private-values';

const { eventId, roundId } = fictionalRoundScores;
const { playerId, id, after: score } = fictionalChange;
function fixture(value: unknown = fictionalRoundScores, status = 200) {
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(value), { status }));
  const token = vi.fn().mockResolvedValue('fictional-token');
  return { send, token, client: createScoresClient('https://fictional.example.test/api', token, send), signal: new AbortController().signal };
}
describe('owner scoring transport', () => {
  it('keeps the lean query on digest-bound pages and rejects a mixed round before exposing it', async () => {
    const round = leanScoresFixture();
    const text = JSON.stringify(leanRoundScores(round));
    const sha256 = createHash('sha256').update(text).digest('hex');
    let corrupt = false;
    const { client, send, signal } = fixture();
    send.mockImplementation((target) => {
      const url = new URL(typeof target === 'string' ? target : target instanceof URL ? target.href : target.url);
      expect(url.searchParams.get('format')).toBe('lean');
      expect(url.searchParams.get('murphy')).toBe('score-v1');
      expect(url.searchParams.get('paree')).toBe('score-v1');
      expect(url.searchParams.get('stringRules')).toBe('2');
      expect(url.searchParams.get('dotsCalls')).toBe('score-v1');
      expect(url.searchParams.get('categorySweeps')).toBe('1');
      const index = Number(url.searchParams.get('privatePart') ?? 0);
      if (index > 0) expect(url.searchParams.get('privateHash')).toBe(sha256);
      return Promise.resolve(new Response(JSON.stringify({ privateRead: {
        sha256: corrupt && index === 1 ? 'f'.repeat(64) : sha256, index,
        parts: Math.ceil(text.length / privateReadPartCharacters), bytes: new TextEncoder().encode(text).length,
        content: text.slice(index * privateReadPartCharacters, (index + 1) * privateReadPartCharacters),
      } })));
    });
    expect(await client.load(round.eventId, round.roundId, signal)).toEqual(round);
    expect(send.mock.calls.length).toBeGreaterThan(1);
    corrupt = true;
    await expect(client.load(round.eventId, round.roundId, signal)).rejects.toThrow('Refresh to try again');
  });

  it('opts into lean reads and score/game acknowledgements while preserving all authoritative fields and retry identities', async () => {
    const round = leanScoresFixture();
    const loaded = fixture(leanRoundScores(round));
    expect(await loaded.client.load(round.eventId, round.roundId, loaded.signal)).toEqual(round);
    expect(loaded.send).toHaveBeenCalledOnce();
    const change = { ...fictionalChange, eventId: round.eventId, roundId: round.roundId,
      playerId: round.cards[1]?.playerId ?? '', after: { kind: 'strokes' as const, strokes: 4 } };
    const saved = fixture(leanScoreWriteResult({ round, change }));
    saved.send.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(leanScoreWriteResult({ round, change })))));
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await saved.client.save(round.eventId, round.roundId, change.playerId, change.holeNumber,
        change.after, change.expectedEtag, change.id, saved.signal)).toEqual({ round, change });
    }
    expect(saved.send.mock.calls[0]).toEqual(saved.send.mock.calls[1]);
    expect(saved.send.mock.calls[0]?.[0]).toContain('/holes/1?format=lean&murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1&churchyNames=1&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1&sixesOrderChanges=1&rotationOrderChanges=1&nassauTurnPress=1&nassauDots=1&hoganMurphy=1&wolfDecline=1');
    const games = round.games?.configuration.games ?? [];
    const result = { round, change: { id, eventId: round.eventId, roundId: round.roundId,
      expectedEtag: null, before: [], after: games, recordedAt: fictionalChange.recordedAt,
      recordedBy: fictionalChange.recordedBy } };
    const configured = fixture({ ...result, round: leanRoundScores(round) });
    expect(await configured.client.saveGames(round.eventId, round.roundId, games, null, id, configured.signal)).toEqual(result);
    const invalid = fixture({ ...leanRoundScores(round), version: 2 });
    await expect(invalid.client.load(round.eventId, round.roundId, invalid.signal)).rejects.toThrow('response');
  });
  const game: RoundGameDefinition = {
    id: fictionalId(700), name: 'Fictional Stableford', preset: 'standard', basis: 'gross',
    handicapAllowancePercent: 95, points: stablefordPoints('standard'),
  };
  it.each([null, 'games-v1'])('saves game settings with exact base %s, request identity and no cookies', async (etag) => {
    const base = etag === null ? fictionalRoundScores : withGameResults(fictionalRoundScores, [game], etag);
    const result = gameResult([game], etag, id, base, 'games-v2');
    const { client, send, signal } = fixture(result);
    expect(await client.saveGames(eventId, roundId, [game], etag, id, signal)).toEqual(result);
    const init = send.mock.calls[0]?.[1];
    expect(send.mock.calls[0]?.[0]).toBe(`https://fictional.example.test/api/events/${eventId}/rounds/${roundId}/games?format=lean&murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1&churchyNames=1&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1&sixesOrderChanges=1&rotationOrderChanges=1&nassauTurnPress=1&nassauDots=1&hoganMurphy=1&wolfDecline=1`);
    expect(init).toMatchObject({ method: 'PUT', cache: 'no-store', credentials: 'omit', body: JSON.stringify({ games: [game] }) });
    const headers = new Headers(init?.headers);
    expect(headers.get('Idempotency-Key')).toBe(id);
    expect(headers.get('If-Match')).toBe(etag);
    expect(headers.get('If-None-Match')).toBe(etag === null ? '*' : null);
  });
  it('sends an empty list only to delete every saved game', async () => {
    const base = withGameResults(fictionalRoundScores, [game], 'games-v1');
    const result = gameResult([], 'games-v1', id, base, 'games-v2');
    const { client, send, signal } = fixture(result);
    await expect(client.saveGames(eventId, roundId, [], null, id, signal)).rejects.toThrow('Nothing was sent');
    expect(send).not.toHaveBeenCalled();
    expect(await client.saveGames(eventId, roundId, [], 'games-v1', id, signal)).toEqual(result);
    expect(send.mock.calls[0]?.[1]).toMatchObject({ body: JSON.stringify({ games: [] }) });
  });
  it('accepts a definitive game acknowledgement separately from a later configuration projection', async () => {
    const first = gameResult([game], null, id);
    const changed = { ...game, name: 'Fictional later game name' };
    const response = { ...first, round: withGameResults(first.round, [changed], 'games-v2') };
    const { client, signal } = fixture(response);
    expect(await client.saveGames(eventId, roundId, [game], null, id, signal)).toEqual(response);
  });
  it('round-trips explicit teams and rejects an acknowledgement for different partners', async () => {
    const ids = fictionalRoundScores.cards.map((card) => card.playerId);
    const team: TeamGameDefinition = {
      ...game, format: 'two-net-better-ball', basis: 'net', handicapAllowancePercent: 100,
      teams: [0, 1].map((index) => ({
        id: fictionalId(800 + index), name: `Fictional Team ${String(index + 1)}`,
        playerIds: ids.slice(index * 2, index * 2 + 2),
      })),
    };
    const result = gameResult([team], null, id);
    const valid = fixture(result);
    expect(await valid.client.saveGames(eventId, roundId, [team], null, id, valid.signal)).toEqual(result);
    expect(valid.send.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ games: [team] }));
    const changed = { ...team, teams: [...team.teams].reverse().map((entry, index) => ({
      ...entry, id: team.teams[index]?.id ?? '', name: team.teams[index]?.name ?? '',
    })) };
    const mismatch = fixture({ ...result, change: { ...result.change, after: [changed] } });
    await expect(mismatch.client.saveGames(eventId, roundId, [team], null, id, mismatch.signal)).rejects.toThrow('acknowledgement');
  });
  it('rejects mismatched game acknowledgements and incorrect derived points even when totals are self-consistent', async () => {
    const first = gameResult([game], null, id, scoreResult().round);
    for (const change of [{ id: fictionalId(999) }, { expectedEtag: 'other' }, { after: [{ ...game, name: 'Wrong game' }] }]) {
      const { client, signal } = fixture({ ...first, change: { ...first.change, ...change } });
      await expect(client.saveGames(eventId, roundId, [game], null, id, signal)).rejects.toThrow('acknowledgement');
    }
    const view = first.round.games;
    if (!view) throw new Error('Missing fictional game result.');
    const invalid = { ...first.round, games: { ...view, results: view.results.map((result) => ({
      ...result, players: result.players.map((player) => player.playerId !== playerId ? player : {
        ...player, frontPoints: 3, totalPoints: 3,
        holes: player.holes.map((hole) => hole.number === 1 ? { ...hole, points: 3 } : hole),
      }),
    })) } };
    const { client, signal } = fixture(invalid);
    await expect(client.load(eventId, roundId, signal)).rejects.toThrow('response');
  });
  it('validates game input and service body limits before authenticating or sending', async () => {
    const { client, token, send, signal } = fixture();
    for (const games of [[], [game, game], [{ ...game, handicapAllowancePercent: 0 }]]) {
      await expect(client.saveGames(eventId, roundId, games, null, id, signal)).rejects.toThrow('settings');
    }
    const oversized = Array.from({ length: 16 }, (_, index) => ({
      ...game, id: fictionalId(700 + index), name: 'F'.repeat(100),
      points: { ...game.points, rows: Array.from({ length: 32 }, (_, row) => ({ scoreToPar: row, points: 1_000_000_000_000 })) },
    }));
    expect(new TextEncoder().encode(JSON.stringify({ games: oversized })).byteLength).toBeGreaterThan(maximumGameConfigurationBytes);
    expect(token).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    const result = gameResult(oversized, null, id);
    send.mockImplementation((_url, init) => {
      if (typeof init?.body !== 'string') throw new Error('Missing fictional game body');
      const body: unknown = JSON.parse(init.body);
      if (isRecord(body) && isRecord(body.privateUpload)) return Promise.resolve(new Response(JSON.stringify({
        privateStaged: { id: body.privateUpload.id, index: body.privateUpload.index },
      })));
      return Promise.resolve(new Response(JSON.stringify({ ...result, round: leanRoundScores(result.round) })));
    });
    await expect(client.saveGames(eventId, roundId, oversized, null, id, signal)).resolves.toEqual(result);
    expect(send.mock.calls.length).toBeGreaterThan(2);
    expect(send.mock.calls.every((call) => typeof call[0] === 'string' && call[0].endsWith('/games?format=lean&murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1&churchyNames=1&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1&sixesOrderChanges=1&rotationOrderChanges=1&nassauTurnPress=1&nassauDots=1&hoganMurphy=1&wolfDecline=1'))).toBe(true);
    expect(send.mock.calls.every((call) => typeof call[1]?.body === 'string'
      && new TextEncoder().encode(call[1].body).length <= maximumGameConfigurationBytes)).toBe(true);
  });
  it('sends a complete bounded game set above the ordinary write cap and validates its acknowledgement', async () => {
    const definitions = Array.from({ length: 16 }, (_, index) => ({ ...game, id: fictionalId(700 + index), name: 'F'.repeat(100) }));
    const bytes = new TextEncoder().encode(JSON.stringify({ games: definitions })).byteLength;
    expect(bytes).toBeGreaterThan(4096);
    expect(bytes).toBeLessThanOrEqual(maximumGameConfigurationBytes);
    const result = gameResult(definitions, null, id);
    const { client, send, token, signal } = fixture(result);
    expect(await client.saveGames(eventId, roundId, definitions, null, id, signal)).toEqual(result);
    expect(send.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ games: definitions }));
    expect(token).toHaveBeenCalledOnce();
  });
  it('loads authenticated, uncached owner scorecards without cookies', async () => {
    const { client, send, token, signal } = fixture();
    expect(await client.load(eventId, roundId, signal)).toEqual(fictionalRoundScores);
    expect(token).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(`https://fictional.example.test/api/events/${eventId}/rounds/${roundId}/scores?format=lean&murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1&churchyNames=1&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1&sixesOrderChanges=1&rotationOrderChanges=1&nassauTurnPress=1&nassauDots=1&hoganMurphy=1&wolfDecline=1`, expect.objectContaining({
      signal, cache: 'no-store', credentials: 'omit', headers: { Authorization: 'Bearer fictional-token' },
    }));
  });
  it.each([null, 'card-v1'])('conditionally saves using base %s and a definitive audit acknowledgement', async (etag) => {
    const result = scoreResult({ ...fictionalChange, expectedEtag: etag, expectedInputRevision: fictionalId(777) });
    const { client, send, signal } = fixture(result);
    await client.save(eventId, roundId, playerId, 1, score, etag, id, signal, fictionalId(777));
    const init = send.mock.calls[0]?.[1];
    expect(init?.method).toBe('PUT');
    expect(init?.body).toBe(JSON.stringify({ score, inputRevision: fictionalId(777) }));
    if (typeof init?.body !== 'string') throw new Error('Expected serialized score body.');
    expect(new TextEncoder().encode(init.body).length).toBeLessThanOrEqual(4096);
    const headers = new Headers(init.headers);
    expect(headers.get('Idempotency-Key')).toBe(id);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('If-Match')).toBe(etag);
    expect(headers.get('If-None-Match')).toBe(etag === null ? '*' : null);
  });
  it('accepts a replay acknowledgement even if a later edit changed the current projection', async () => {
    const result = scoreResult();
    const later = { ...result, round: scoreResult({ ...fictionalChange, after: { kind: 'picked-up' } }).round };
    const { client, signal } = fixture(later);
    expect(await client.save(eventId, roundId, playerId, 1, score, null, id, signal)).toEqual(later);
  });
  it.each([
    { id: fictionalId(402) }, { eventId: fictionalId(99) }, { roundId: fictionalId(99) },
    { playerId: fictionalId(2) }, { holeNumber: 2 }, { after: { kind: 'picked-up' } }, { expectedEtag: 'other-v1' },
  ])('rejects mismatched audit acknowledgements %j, not just plausible projections', async (changed) => {
    const result = scoreResult();
    const { client, signal } = fixture({ ...result, change: { ...result.change, ...changed } });
    await expect(client.save(eventId, roundId, playerId, 1, score, null, id, signal)).rejects.toThrow('acknowledgement');
  });
  it.each([
    { ...fictionalRoundScores, eventId: fictionalId(99) },
    { ...fictionalRoundScores, cards: fictionalRoundScores.cards.map((card) => ({ ...card, updatedAt: fictionalChange.recordedAt })) },
    { ...fictionalRoundScores, cards: fictionalRoundScores.cards.map((card) => ({ ...card, holes: card.holes.map((hole) => ({ ...hole, score })) })) },
    { ...scoreResult().round, setupLocked: false },
    { ...scoreResult().round, lastUpdatedAt: null },
    { ...scoreResult().round, cards: scoreResult().round.cards.map((card) => ({ ...card, updatedAt: null })) },
  ])('fails closed on invalid round/card invariants', async (round) => {
    const { client, signal } = fixture(round);
    await expect(client.load(eventId, roundId, signal)).rejects.toThrow('response');
  });
  it('rejects a write result containing only a virtual target card', async () => {
    const { client, signal } = fixture({ change: fictionalChange, round: { ...fictionalRoundScores, setupLocked: true, lastUpdatedAt: fictionalChange.recordedAt } });
    await expect(client.save(eventId, roundId, playerId, 1, score, null, id, signal)).rejects.toThrow('acknowledgement');
  });
  it('validates identifiers, safe numbers and request revisions before authentication or I/O', async () => {
    const { client, token, send, signal } = fixture();
    await expect(client.load('bad', roundId, signal)).rejects.toThrow('identifier');
    for (const strokes of [0, -1, 1.5, NaN, Infinity, maximumExactHoleStrokes + 1]) {
      await expect(client.save(eventId, roundId, playerId, 1, { kind: 'strokes', strokes }, null, id, signal)).rejects.toThrow('Invalid');
    }
    await expect(client.save(eventId, roundId, 'bad', 1, score, null, id, signal)).rejects.toThrow('Invalid');
    await expect(client.save(eventId, roundId, playerId, 0, score, null, id, signal)).rejects.toThrow('Invalid');
    await expect(client.save(eventId, roundId, playerId, 1, score, '', id, signal)).rejects.toThrow('Invalid');
    await expect(client.save(eventId, roundId, playerId, 1, score, null, 'bad', signal)).rejects.toThrow('Invalid');
    await expect(client.save(eventId, roundId, playerId, 1, score, null, id, signal, 'bad')).rejects.toThrow('Invalid');
    expect(token).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
  it('encodes a paged history cursor and checks every change scope', async () => {
    const { client, signal, send } = fixture({ changes: [fictionalChange], continuationToken: 'next' });
    await client.history(eventId, roundId, playerId, signal, 'cursor/+=');
    expect(send.mock.calls[0]?.[0]).toContain('/score-history?murphy=score-v1&paree=score-v1&stringRules=2&dotsCalls=score-v1&categorySweeps=1&churchyNames=1&sweepRules=2&dotCoexistence=2&gameHandicaps=1&gameCalculations=2&wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1&sixesOrderChanges=1&rotationOrderChanges=1&nassauTurnPress=1&nassauDots=1&hoganMurphy=1&wolfDecline=1&cursor=cursor%2F%2B%3D');
    const other = fixture({ changes: [{ ...fictionalChange, playerId: fictionalId(2) }] });
    await expect(other.client.history(eventId, roundId, playerId, other.signal)).rejects.toThrow('history response');
    await expect(client.history(eventId, roundId, playerId, signal, 'x'.repeat(2049))).rejects.toThrow('request');
  });
  it.each([
    [401, SessionExpiredError, /Sign in again/], [409, EventChangedError, /Refresh/],
    [403, Error, /permission/], [429, Error, /Too many requests/], [503, Error, /could not load/],
  ] as const)('surfaces status %s without fixture fallback', async (status, errorClass, message) => {
    const { client, signal } = fixture({}, status);
    const result = client.load(eventId, roundId, signal);
    await expect(result).rejects.toBeInstanceOf(errorClass);
    await expect(result).rejects.toThrow(message);
  });
  it('aborts before auth and after token acquisition, and never accepts a late aborted response', async () => {
    const { client, token, send } = fixture();
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(client.load(eventId, roundId, cancelled.signal)).rejects.toThrow();
    expect(token).not.toHaveBeenCalled();
    const duringToken = new AbortController();
    token.mockImplementationOnce(() => { duringToken.abort(); return Promise.resolve('fictional'); });
    await expect(client.load(eventId, roundId, duringToken.signal)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    const duringFetch = new AbortController();
    send.mockImplementationOnce(() => { duringFetch.abort(); return Promise.resolve(new Response(JSON.stringify(fictionalRoundScores))); });
    await expect(client.load(eventId, roundId, duringFetch.signal)).rejects.toThrow();
  });
});
