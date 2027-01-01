import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import { publicFixture } from '../public-access/test-support.js';
import { creator, event } from '../../test/fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { TableCourseCatalog } from '../catalog/courses.js';
import { TablePlayerCatalog } from '../catalog/players.js';
import { TableWorkspaceStore } from '../setup/store.js';
import { TableScoreStore } from '../scoring/store.js';
import { privateContent } from '../private-values.js';
import { canonical } from '../catalog/entities.js';
import { ApiError } from '../errors.js';
import { isRecord } from '../../../src/contracts/events.js';
import { isQuickHandicapFixResult } from '../../../src/contracts/quick-round.js';
import { isQuickIndexFixReceipt } from '../setup/quick-index-fix.js';
import { TableQuickRoundStore } from './store.js';
import { createQuickRoundHandler } from './handlers.js';
import { withGameNegotiation } from '../game-negotiation.js';

// Every scoring marker a current browser sends; the HI fix refuses anything older.
const currentMarkers = 'wolfOrders=1&dotsHighLow=2&dotsRules=3&nines=2&ballDrop=2&sixes=2&nassauStakes=1'
  + '&gameSettings=1&gameRemoval=1&gameSides=1&wolfOrderChanges=1&sixesOrderChanges=1&rotationOrderChanges=1'
  + '&nassauTurnPress=1&nassauDots=1&hoganMurphy=1&wolfDecline=1';

/** A fictional Quick round with two public-created golfers: Fixer at HI 18.4 and Peer at HI 9. */
async function fixture() {
  const f = await publicFixture();
  const workspace = new TableWorkspaceStore(f.table, new TableCourseCatalog(f.table, () => false),
    new TablePlayerCatalog(f.table, () => false), () => false);
  const quick = new TableQuickRoundStore(f.table, workspace);
  const scores = new TableScoreStore(f.table, workspace);
  const id = identifier(9000);
  const actor = { kind: 'public-score' as const, eventId: id };
  const fixer = await quick.createPlayer(identifier(9001), { displayName: 'Fictional Fixer', handicapIndexValue: '18.4' });
  const peer = await quick.createPlayer(identifier(9002), { displayName: 'Fictional Peer', handicapIndexValue: '9' });
  const playerIds = [fixer.id, peer.id];
  const input = { ...f.input, playerIds, rounds: f.input.rounds.map((round) => ({
    ...round, groups: [{ number: 1, playerIds }],
  })) };
  const created = await quick.create(id, input);
  const roundId = created.rounds[0]?.id ?? '';
  const eventEtag = () => f.rows.get(`${id}|event`)?.etag ?? '';
  const fix = (value: string, expected: string | null, requestId = identifier(9100), etag = eventEtag()) =>
    quick.fixIndex(id, fixer.id, requestId, etag, { handicapIndexValue: value, expectedHandicapIndexValue: expected });
  const startScoring = () => scores.write(actor, id, roundId, peer.id, 1, { kind: 'strokes', strokes: 4 }, null, identifier(9003));
  const catalogIndex = async () => (await f.players.get(creator, fixer.id)).currentIndex;
  const roundIndex = async () => (await quick.load(id)).rounds[0]?.players
    .find((entry) => entry.playerId === fixer.id)?.handicapIndexValue;
  /** Saves a finished card for every golfer, so the round counts as complete. */
  const finishRound = async () => {
    const loaded = await quick.load(id);
    const holes = loaded.rounds[0]?.teeProfile.holes ?? [];
    for (const [index, playerId] of playerIds.entries()) {
      const key = `score-card:${roundId}:${playerId}`;
      if (!f.rows.has(`${id}|${key}`)) {
        await scores.write(actor, id, roundId, playerId, 1, { kind: 'strokes', strokes: 4 }, null, identifier(9010 + index));
      }
      const stored: unknown = JSON.parse(await privateContent(f.table, id, key, f.rows.get(`${id}|${key}`)?.content));
      if (!isRecord(stored)) throw new Error('Invalid fictional card');
      f.seed({ partitionKey: id, rowKey: key, content: canonical({ ...stored,
        holes: holes.map((hole) => ({ number: hole.number, score: { kind: 'strokes', strokes: 4 } })) }) });
    }
  };
  return { ...f, workspace, quick, scores, id, actor, fixer, peer, roundId, eventEtag, fix, startScoring, catalogIndex, roundIndex,
    finishRound };
}

describe('Quick round HI fix', () => {
  it('saves the fixed HI for future rounds and lets an unstarted round read it, unverified and attributed to the round', async () => {
    const f = await fixture();
    const result = await f.fix('16.2', '18.4');
    expect(result).toEqual({ eventId: f.id, playerId: f.fixer.id, requestId: identifier(9100),
      handicapIndexValue: '16.2', roundUpdated: false });
    expect(await f.roundIndex()).toBe('16.2');
    const saved = await f.catalogIndex();
    expect(saved?.value).toBe('16.2');
    expect(saved?.recordedBy).toEqual({ kind: 'public-quick-round-fix', eventId: f.id, verified: false });
    const players = await f.quick.players(undefined, true);
    expect(players.quickHandicapFix).toBe(true);
    expect(JSON.stringify(players)).not.toMatch(/public-quick-round-fix|recordedBy/);
  });

  it('applies the fix to the rest of a started round with a corrected input revision and a public audit', async () => {
    const f = await fixture();
    const started = await f.startScoring();
    const before = started.round.courseHandicaps?.find((entry) => entry.playerId === f.fixer.id)?.courseHandicap;
    const result = await f.fix('12', '18.4');
    expect(result.roundUpdated).toBe(true);
    expect(await f.roundIndex()).toBe('12');
    expect((await f.catalogIndex())?.value).toBe('12');
    const round = await f.scores.get(f.actor, f.id, f.roundId);
    expect(round.inputRevision).toBe(identifier(9100));
    expect(round.courseHandicaps?.find((entry) => entry.playerId === f.fixer.id)?.courseHandicap).not.toBe(before);
    const receipt = JSON.parse(await privateContent(f.table, f.id, `quick-index-fix:${identifier(9100)}`,
      f.rows.get(`${f.id}|quick-index-fix:${identifier(9100)}`)?.content)) as unknown;
    if (!isQuickIndexFixReceipt(receipt)) throw new Error('Invalid fictional HI fix receipt');
    expect(receipt.recordedBy).toEqual(f.actor);
    expect(receipt.before?.players).toContainEqual({ playerId: f.fixer.id, handicapIndexValue: '18.4' });
    expect(receipt.after?.players).toContainEqual({ playerId: f.fixer.id, handicapIndexValue: '12' });
    // The original capture is kept; a score saved against the old inputs must reload first.
    expect(f.rows.has(`${f.id}|index-capture:${f.roundId}`)).toBe(true);
    await expect(f.scores.write(f.actor, f.id, f.roundId, f.fixer.id, 2, { kind: 'strokes', strokes: 5 }, null,
      identifier(9004))).rejects.toMatchObject({ code: 'SCORE_INPUTS_CHANGED' });
  });

  it('replays a retried fix without another write, and refuses a different fix under the same retry ID', async () => {
    const f = await fixture();
    await f.startScoring();
    const etag = f.eventEtag();
    const first = await f.fix('12', '18.4', identifier(9100), etag);
    const rows = new Map(f.rows);
    expect(await f.fix('12', '18.4', identifier(9100), etag)).toEqual(first);
    expect(f.rows).toEqual(rows);
    await expect(f.fix('11', '18.4', identifier(9100), etag)).rejects.toMatchObject({ code: 'QUICK_INDEX_FIX_REQUEST_CONFLICT' });
  });

  it('refuses a fix from a stale screen or an old round revision before changing anything', async () => {
    const f = await fixture();
    await f.startScoring();
    const rows = new Map(f.rows);
    await expect(f.fix('12', '17')).rejects.toMatchObject({ code: 'HANDICAP_INDEX_CHANGED' });
    await expect(f.fix('12', '18.4', identifier(9101), '"stale"')).rejects.toMatchObject({ code: 'EVENT_CHANGED' });
    expect(f.rows).toEqual(rows);
  });

  it('keeps a completed round frozen and leaves the saved HI alone', async () => {
    const f = await fixture();
    await f.finishRound();
    const rows = new Map(f.rows);
    await expect(f.fix('12', '18.4')).rejects.toMatchObject({ code: 'QUICK_ROUND_COMPLETE' });
    expect(f.rows).toEqual(rows);
    expect((await f.catalogIndex())?.value).toBe('18.4');
  });

  it('after the saved HI was already fixed, a repeated fix changes only the round', async () => {
    const f = await fixture();
    await f.startScoring();
    const catalog = new TablePlayerCatalog(f.table, () => false);
    const before = await f.catalogIndex();
    const earlier = await catalog.fixPublicIndex(identifier(9200), { eventId: f.id, playerId: f.fixer.id,
      handicapIndexValue: '12', expectedHandicapIndexValue: '18.4', expectedEtag: f.eventEtag() }, before?.id ?? null);
    const result = await f.fix('12', '18.4', identifier(9201));
    expect(result.roundUpdated).toBe(true);
    expect((await f.catalogIndex())?.id).toBe(earlier.id);
    expect(await f.roundIndex()).toBe('12');
  });

  it('replays an unstarted round fix from its receipt even after the round changes', async () => {
    const f = await fixture();
    const etag = f.eventEtag();
    const first = await f.fix('16.2', '18.4', identifier(9100), etag);
    expect(f.rows.has(`${f.id}|quick-index-fix:${identifier(9100)}`)).toBe(true);
    await f.startScoring();
    expect(await f.fix('16.2', '18.4', identifier(9100), etag)).toEqual(first);
  });

  it('refuses a saved-HI write when another fix landed after the checks read it', async () => {
    const f = await fixture();
    const read = await f.catalogIndex();
    const catalog = new TablePlayerCatalog(f.table, () => false);
    const request = (value: string) => ({ eventId: f.id, playerId: f.fixer.id, handicapIndexValue: value,
      expectedHandicapIndexValue: '18.4', expectedEtag: f.eventEtag() });
    await catalog.fixPublicIndex(identifier(9210), request('16'), read?.id ?? null);
    await expect(catalog.fixPublicIndex(identifier(9211), request('14'), read?.id ?? null))
      .rejects.toMatchObject({ code: 'HANDICAP_INDEX_CHANGED' });
    expect((await f.catalogIndex())?.value).toBe('16');
  });

  it('keeps an unstarted round fix conditional on the HI it checked, even if another round fixed the golfer meanwhile',
    async () => {
      const f = await fixture();
      const catalog = new TablePlayerCatalog(f.table, () => false);
      const binding = { eventId: f.id, playerId: f.fixer.id, handicapIndexValue: '12',
        expectedHandicapIndexValue: '18.4', expectedEtag: f.eventEtag() };
      // Another Quick round fixes the same golfer after this fix's checks, leaving this round's revision unchanged.
      const competingFix = async (expected: string | null) => {
        const other = { ...binding, eventId: identifier(9230), handicapIndexValue: '15' };
        await catalog.fixPublicIndex(identifier(9231), other, expected);
        return catalog.fixPublicIndex(identifier(9232), binding, expected);
      };
      await expect(f.workspace.fixQuickRoundIndex(binding, identifier(9232), competingFix))
        .rejects.toMatchObject({ code: 'HANDICAP_INDEX_CHANGED' });
      expect((await f.catalogIndex())?.value).toBe('15');
    });

  it('never confirms a fix the round does not use when the first score lands between the checks and the save', async () => {
    const f = await fixture();
    const catalog = new TablePlayerCatalog(f.table, () => false);
    const binding = { eventId: f.id, playerId: f.fixer.id, handicapIndexValue: '12',
      expectedHandicapIndexValue: '18.4', expectedEtag: f.eventEtag() };
    // The first score captures the old HI after this fix's checks passed but before its writes.
    const racingScore = async (expected: string | null) => {
      await f.startScoring();
      return catalog.fixPublicIndex(identifier(9220), binding, expected);
    };
    await expect(f.workspace.fixQuickRoundIndex(binding, identifier(9220), racingScore))
      .rejects.toMatchObject({ code: 'EVENT_CHANGED' });
    expect((await f.catalogIndex())?.value).toBe('12');
    expect(await f.roundIndex()).toBe('18.4');
    // After a refresh, repeating the fix changes only the round.
    expect((await f.fix('12', '18.4', identifier(9221))).roundUpdated).toBe(true);
    expect(await f.roundIndex()).toBe('12');
  });

  it('fixes only golfers in a Quick round, never an ordinary event', async () => {
    const f = await fixture();
    await expect(f.quick.fixIndex(f.id, f.playerId, identifier(9300), f.eventEtag(),
      { handicapIndexValue: '12', expectedHandicapIndexValue: null }))
      .rejects.toMatchObject({ code: 'PLAYER_NOT_IN_EVENT' });
    await expect(f.quick.fixIndex(event.id, f.peerId, identifier(9301), f.rows.get(`${event.id}|event`)?.etag ?? '',
      { handicapIndexValue: '12', expectedHandicapIndexValue: null }))
      .rejects.toMatchObject({ code: 'QUICK_ROUND_MANAGEMENT_FORBIDDEN' });
  });
});

describe('Quick round HI fix HTTP boundary', () => {
  it('advertises the fix only to a client that asks with the marker, since older decoders reject the field', async () => {
    const f = await fixture();
    const limiter = { check: vi.fn().mockResolvedValue(undefined) };
    const context = new InvocationContext({ invocationId: 'fictional-quick-players', logHandler: () => undefined });
    const read = (query: string) => createQuickRoundHandler(() => ({ quickRounds: f.quick, limiter }), 'players')(
      new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/public/quick-rounds/players${query}` }), context);
    expect((await read('?quickHandicapFix=1')).jsonBody).toMatchObject({ quickHandicapFix: true });
    expect((await read('')).jsonBody).not.toHaveProperty('quickHandicapFix');
    expect((await read('?quickHandicapFix=2')).jsonBody).not.toHaveProperty('quickHandicapFix');
  });

  it('charges the site catalog and round budgets, needs a revision and retry ID, and writes nothing after quota failure', async () => {
    const f = await fixture();
    const limiter = { check: vi.fn().mockResolvedValue(undefined) };
    const context = new InvocationContext({ invocationId: 'fictional-quick-fix', logHandler: () => undefined });
    const body = { handicapIndexValue: '16.2', expectedHandicapIndexValue: '18.4' };
    const handler = withGameNegotiation(createQuickRoundHandler(() => ({ quickRounds: f.quick, limiter }), 'fix-index'));
    const path = `https://fictional.example.test/api/public/quick-rounds/${f.id}/players/${f.fixer.id}/handicap-index`;
    const invoke = (method: string, headers: Record<string, string>, value: unknown = body, query = currentMarkers) =>
      handler(new HttpRequest({
        method, url: `${path}?${query}`,
        params: { id: f.id, playerId: f.fixer.id },
        headers: { 'Content-Type': 'application/json', ...headers },
        ...(method === 'GET' ? {} : { body: { string: JSON.stringify(value) } }),
      }), context);
    const valid = { 'If-Match': f.eventEtag(), 'Idempotency-Key': identifier(9400) };
    expect((await invoke('GET', valid)).status).toBe(405);
    expect((await invoke('POST', { 'Idempotency-Key': identifier(9400) })).status).toBe(400);
    expect((await invoke('POST', { 'If-Match': f.eventEtag() })).status).toBe(400);
    expect((await invoke('POST', valid, { handicapIndexValue: 'low' })).status).toBe(400);
    const rows = new Map(f.rows);
    // An older browser, here one without the game-removal marker, is refused before anything is written.
    const older = await invoke('POST', valid, body, currentMarkers.replace('&gameRemoval=1', ''));
    expect(older.status).toBe(426);
    expect('jsonBody' in older && older.jsonBody).toEqual({ code: 'QUICK_HANDICAP_FIX_CLIENT_UPDATE_REQUIRED' });
    expect(f.rows).toEqual(rows);
    limiter.check.mockRejectedValueOnce(new ApiError(429, 'REQUEST_LIMIT_EXCEEDED'));
    expect((await invoke('POST', valid)).status).toBe(429);
    expect(f.rows).toEqual(rows);
    limiter.check.mockClear();
    const result = await invoke('POST', valid);
    expect(result.status).toBe(200);
    expect(isQuickHandicapFixResult('jsonBody' in result && result.jsonBody)).toBe(true);
    expect(limiter.check).toHaveBeenNthCalledWith(1, { kind: 'public-browse' }, 'catalog-write');
    expect(limiter.check).toHaveBeenNthCalledWith(2, f.actor, 'setup-write');
  });
});
