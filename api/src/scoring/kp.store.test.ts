import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { kpStoreFixture } from '../../test/kp-fixtures.js';
import { identifier } from '../../test/catalog-fixtures.js';
import { creator, event, member } from '../../test/fixtures.js';
import { calculateKp, calculateKpPayout, kpContext } from '../../../src/domain/kp.js';
import { isKpSelection } from '../../../src/contracts/kp.js';
import { privateWritePartBytes } from '../../../src/contracts/private-values.js';
import { isRoundScores, isScoreWriteResult } from '../../../src/contracts/scoring.js';
import { canonical } from '../catalog/entities.js';

/** A KP selection staged as one part plus its commit, as the client sends a body too large for one request. */
function kpUpload(value: unknown, uploadId = identifier(943)) {
  const bytes = Buffer.from(JSON.stringify(value));
  const manifest = { id: uploadId, bytes: bytes.length, parts: 1,
    sha256: createHash('sha256').update(bytes).digest('hex') };
  const part = { privateUpload: { ...manifest, index: 0, content: bytes.toString('base64') } };
  return { part, commit: { privateCommit: manifest } };
}

/** A value padded past one part, staged as its first and second parts. */
function twoPartKpUpload(value: object, uploadId: string) {
  const padded = { ...value, padding: 'x'.repeat(privateWritePartBytes) };
  const bytes = Buffer.from(JSON.stringify(padded));
  const manifest = { id: uploadId, bytes: bytes.length, parts: 2,
    sha256: createHash('sha256').update(bytes).digest('hex') };
  const part = (index: number) => ({ privateUpload: { ...manifest, index,
    content: bytes.subarray(index * privateWritePartBytes, (index + 1) * privateWritePartBytes).toString('base64') } });
  return { first: part(0), second: part(1) };
}

const entry = { kind: 'measured', inches: 0, onGreen: true, measurementId: identifier(900) } as const;

/** Re-saves the unscored round with one golfer fewer, so the KP set up earlier no longer matches it. */
async function makeKpStale(f: Awaited<ReturnType<typeof kpStoreFixture>>) {
  const current = await f.workspace.get(creator, event.id);
  const [round] = f.input.rounds;
  if (!round) throw new Error('Missing fixture');
  const playerIds = f.playerIds.slice(0, 3);
  const groups = [{ number: 1, playerIds }];
  await f.workspace.save(creator, event.id, { ...f.input, playerIds, rounds: [{ ...round, groups }] }, current.etag);
  const stale = await f.scores.get(creator, event.id, f.roundId);
  const context = kpContext(stale.layout, stale.cards.map((card) => card.playerId), stale.kpCaptureIdentity);
  return { stale, selection: { ...f.selection, context } };
}
describe('KP atomic lifecycle, authority, history and canonical purse integration', () => {
  it('adds KP to an already-scored round without changing its capture/card and fails closed on a missing configuration', async () => {
    const f = await kpStoreFixture(4, true);
    expect(f.configured.round.setupLocked).toBe(true);
    expect(f.configured.round.cards[0]?.holes[0]?.score).toEqual({ kind: 'strokes', strokes: 4 });
    expect(f.rows.has(`${event.id}|index-capture:${f.roundId}`)).toBe(true);
    const row = f.rows.get(`${event.id}|round-kp:${f.roundId}`);
    if (!row) throw new Error('Missing fixture');
    f.rows.delete(`${event.id}|round-kp:${f.roundId}`);
    await expect(f.scores.get(creator, event.id, f.roundId)).rejects.toMatchObject({ code: 'INVALID_STORED_KP' });
    f.rows.set(`${event.id}|round-kp:${f.roundId}`, row);
    expect((await f.scores.get(creator, event.id, f.roundId)).cards[0]?.holes[0]?.score).toEqual({ kind: 'strokes', strokes: 4 });
  });
  it('saves sparse public KP-only/HIO entries with exact replay and immutable audits, never auto-erasing peers or raw X7', async () => {
    const f = await kpStoreFixture();
    const score = { kind: 'picked-up', reportedStrokes: 7, kp: entry } as const;
    f.submit.mockImplementationOnce((actions) => { f.apply(actions); return Promise.reject(new Error('Fictional lost response')); });
    const saved = await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1, score, null, identifier(901));
    expect(isScoreWriteResult(saved)).toBe(true);
    expect(saved.change.recordedBy).toEqual(f.actor);
    expect(saved.round.setupLocked).toBe(true);
    expect(saved.round.cards[1]?.holes[0]?.score).toEqual({ kind: 'unplayed' });
    expect(calculateKp(saved.round).holes[0]?.closestPlayerIds).toEqual([f.playerId]);
    expect(calculateKpPayout(saved.round, 10000)).toMatchObject({ status: 'provisional', reservedMinor: 10000 });
    expect((await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1, score, null, identifier(901))).change).toEqual(saved.change);
    const raw = await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 3 }, saved.round.cards[0]?.etag ?? null, identifier(902));
    expect(raw.change.after.kp).toEqual(entry);
    const no = await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 3, kp: { kind: 'no-measurement' } }, raw.round.cards[0]?.etag ?? null, identifier(903));
    const cleared = await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 3, kp: null }, no.round.cards[0]?.etag ?? null, identifier(904));
    expect(cleared.change.after.kp).toBeNull();
    expect((await f.scores.history(creator, event.id, f.roundId, f.playerId)).changes).toHaveLength(4);
    await expect(f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 3, kp: entry }, cleared.round.cards[0]?.etag ?? null, identifier(906)))
      .rejects.toMatchObject({ code: 'SCORECARD_CHANGED' });
    expect(f.rows.has(`${event.id}|score-change:${identifier(906)}`)).toBe(false);
    await expect(f.scores.write(f.actor, event.id, f.roundId, f.playerId, 5,
      { kind: 'unplayed', kp: entry }, cleared.round.cards[0]?.etag ?? null, identifier(905))).rejects.toMatchObject({ code: 'KP_CONTEXT_CHANGED' });
  });
  it('lets the owner set up a stale KP again for the saved round while it holds no entries or decisions', async () => {
    const f = await kpStoreFixture();
    const { stale, selection } = await makeKpStale(f);
    expect(stale.kpStaleReplacement).toBe(true);
    expect(calculateKp(stale).status).toBe('unavailable');
    const replaced = await f.scores.saveKp(creator, event.id, f.roundId, selection, stale.kp?.etag ?? null, identifier(910));
    expect(replaced.round.kp?.context).toBe(selection.context);
    expect(calculateKp(replaced.round).status).toBe('provisional');
    // The audit receipt keeps the stale setup it replaced.
    expect(f.rows.has(`${event.id}|kp-change:${identifier(910)}`)).toBe(true);
    await expect(f.scores.saveKp(member, event.id, f.roundId, selection, replaced.round.kp?.etag ?? null, identifier(911)))
      .rejects.toMatchObject({ status: 404 });
  });
  it('closes separately from ordinary scoring, preserves metadata on raw-only clients, and reopens without unlocking captures', async () => {
    const f = await kpStoreFixture();
    const saved = await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1, { kind: 'unplayed', kp: entry }, null, identifier(901));
    const closed = { ...f.selection, status: 'closed' as const };
    f.submit.mockImplementationOnce((actions) => { f.apply(actions); return Promise.reject(new Error('Fictional lost KP receipt')); });
    const result = await f.scores.saveKp(creator, event.id, f.roundId, closed, f.configured.round.kp?.etag ?? null, identifier(902));
    expect(calculateKpPayout(result.round, 10000)).toMatchObject({ status: 'final', reservedMinor: 0 });
    const batch = f.submit.mock.calls.at(-1)?.[0];
    expect(batch?.map((action) => action[1].rowKey)).toEqual(['event', `member:${creator.objectId}`, `round-kp:${f.roundId}`, `kp-change:${identifier(902)}`]);
    const raw = await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 3 }, saved.round.cards[0]?.etag ?? null, identifier(903));
    expect(raw.change.after.kp).toEqual(entry);
    await expect(f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 3, kp: null }, raw.round.cards[0]?.etag ?? null, identifier(904))).rejects.toMatchObject({ code: 'KP_ENTRIES_CLOSED' });
    const replay = await f.scores.saveKp(creator, event.id, f.roundId, closed, f.configured.round.kp?.etag ?? null, identifier(902));
    expect(replay.requestId).toBe(identifier(902));
    const reopened = await f.scores.saveKp(creator, event.id, f.roundId, f.selection, result.round.kp?.etag ?? null, identifier(905));
    expect(reopened.round.setupLocked).toBe(true);
    expect(reopened.round.cards[0]?.holes[0]?.score.kp).toEqual(entry);
    await expect(f.scores.saveKp(member, event.id, f.roundId, closed, reopened.round.kp?.etag ?? null, identifier(906))).rejects.toMatchObject({ status: 404 });
  });
  it('lets a public event link close and reopen KP, recording the public actor without a scoring grant', async () => {
    const f = await kpStoreFixture();
    await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1, { kind: 'unplayed', kp: entry }, null, identifier(920));
    const before = await f.scores.get(f.actor, event.id, f.roundId);
    expect(before.kpPublicEntryToggle).toBe(true);
    const closed = await f.scores.saveKp(f.actor, event.id, f.roundId, { ...f.selection, status: 'closed' },
      before.kp?.etag ?? null, identifier(921));
    expect(closed.round.kp?.status).toBe('closed');
    expect(closed.round.permissions?.role).toBe('public');
    const batch = f.submit.mock.calls.at(-1)?.[0];
    expect(batch?.map((action) => action[1].rowKey)).toEqual(['event', `round-kp:${f.roundId}`, `kp-change:${identifier(921)}`]);
    expect(JSON.stringify(f.rows.get(`${event.id}|kp-change:${identifier(921)}`))).not.toContain('objectId');
    const reopened = await f.scores.saveKp(f.actor, event.id, f.roundId, f.selection, closed.round.kp?.etag ?? null, identifier(922));
    expect(reopened.round.kp?.status).toBe('open');
    expect(reopened.round.cards[0]?.holes[0]?.score.kp).toEqual(entry);
  });
  it('refuses public KP setup, tie decisions and an unchanged status, writing nothing', async () => {
    const f = await kpStoreFixture();
    const etag = f.configured.round.kp?.etag ?? null;
    const tie = { holeNumber: 1, proof: 'fictional', kind: 'winner' as const, playerIds: [f.playerId],
      holeAmountMinor: 10000, extraCentPlayerIds: [] };
    await expect(f.scores.saveKp(f.actor, event.id, f.roundId, f.selection, etag, identifier(930)))
      .rejects.toMatchObject({ status: 403, code: 'KP_OWNER_REQUIRED' });
    await expect(f.scores.saveKp(f.actor, event.id, f.roundId, { ...f.selection, status: 'closed', decisions: [tie] }, etag, identifier(931)))
      .rejects.toMatchObject({ status: 403, code: 'KP_OWNER_REQUIRED' });
    for (const id of [930, 931]) expect(f.rows.has(`${event.id}|kp-change:${identifier(id)}`)).toBe(false);
  });
  it('refuses public KP upload parts that do not target the saved KP, staging nothing', async () => {
    const f = await kpStoreFixture();
    const etag = f.configured.round.kp?.etag ?? null;
    const { part } = kpUpload({ ...f.selection, status: 'closed' });
    const rowsBefore = [...f.rows.keys()];
    // A round with no saved KP has no etag to send, so a public setup arrives with a null precondition.
    await expect(f.scores.receiveKp(f.actor, event.id, f.roundId, part, null, identifier(940)))
      .rejects.toMatchObject({ status: 403, code: 'KP_OWNER_REQUIRED' });
    await expect(f.scores.receiveKp(f.actor, event.id, f.roundId, part, `${etag ?? ''}-stale`, identifier(941)))
      .rejects.toMatchObject({ status: 409, code: 'KP_CHANGED' });
    expect([...f.rows.keys()]).toEqual(rowsBefore);
    expect((await f.scores.receiveKp(f.actor, event.id, f.roundId, part, etag, identifier(942))).kind).toBe('part');
  });
  it('replays a staged public close whose response was lost, even though its own change moved the KP revision', async () => {
    const f = await kpStoreFixture();
    const etag = f.configured.round.kp?.etag ?? null;
    const closing = { ...f.selection, status: 'closed' as const };
    const { part, commit } = kpUpload(closing);
    const requestId = identifier(950);
    const stage = async () => {
      expect((await f.scores.receiveKp(f.actor, event.id, f.roundId, part, etag, requestId)).kind).toBe('part');
      const staged = await f.scores.receiveKp(f.actor, event.id, f.roundId, commit, etag, requestId);
      if (staged.kind !== 'value' || !isKpSelection(staged.value)) throw new Error('Missing staged KP selection');
      return f.scores.saveKp(f.actor, event.id, f.roundId, staged.value, etag, requestId);
    };
    const first = await stage();
    expect(first.round.kp?.status).toBe('closed');
    // The response is lost; the retry sends the same parts, precondition and request id.
    const retry = await stage();
    expect(retry.requestId).toBe(requestId);
    expect(retry.round.kp?.etag).toBe(first.round.kp?.etag);
  });
  it('refuses a missing upload part after its request committed a plain close, staging nothing', async () => {
    const f = await kpStoreFixture();
    const etag = f.configured.round.kp?.etag ?? null;
    const requestId = identifier(970);
    // Part 0 of a two-part upload is staged, then the same request commits a plain close instead.
    const twoParts = twoPartKpUpload(f.selection, identifier(971));
    expect((await f.scores.receiveKp(f.actor, event.id, f.roundId, twoParts.first, etag, requestId)).kind).toBe('part');
    await f.scores.saveKp(f.actor, event.id, f.roundId, { ...f.selection, status: 'closed' }, etag, requestId);
    const rowsBefore = [...f.rows.keys()];
    await expect(f.scores.receiveKp(f.actor, event.id, f.roundId, twoParts.second, etag, requestId))
      .rejects.toMatchObject({ status: 409, code: 'KP_CHANGED' });
    expect([...f.rows.keys()]).toEqual(rowsBefore);
    // Resending the part that is already stored stores nothing new, so it may still replay.
    expect((await f.scores.receiveKp(f.actor, event.id, f.roundId, twoParts.first, etag, requestId)).kind).toBe('part');
    expect([...f.rows.keys()]).toEqual(rowsBefore);
  });
  it('refuses a fresh upload that reuses a committed public KP request id, staging nothing', async () => {
    const f = await kpStoreFixture();
    const etag = f.configured.round.kp?.etag ?? null;
    const requestId = identifier(960);
    await f.scores.saveKp(f.actor, event.id, f.roundId, { ...f.selection, status: 'closed' }, etag, requestId);
    const rowsBefore = [...f.rows.keys()];
    // Same request id, but a new upload ID and a setup-style precondition: not the upload this request reserved.
    const { part } = kpUpload(f.selection, identifier(961));
    await expect(f.scores.receiveKp(f.actor, event.id, f.roundId, part, null, requestId))
      .rejects.toMatchObject({ status: 403, code: 'KP_OWNER_REQUIRED' });
    await expect(f.scores.receiveKp(f.actor, event.id, f.roundId, part, etag, requestId))
      .rejects.toMatchObject({ status: 409, code: 'KP_CHANGED' });
    expect([...f.rows.keys()]).toEqual(rowsBefore);
  });
  it('keeps closed KP intact when a valid Churchie special is edited through an older raw-plus-dots client', async () => {
    const f = await kpStoreFixture();
    const game = { id: identifier(980), kind: 'churchy' as const, version: 3 as const, basis: 'net' as const,
      name: 'Churchie', currency: 'USD' as const, amountPerDotMinor: 100, groupNumber: 1, playerIds: f.playerIds,
      orderMode: 'tee' as const, specials: [{ kind: 'other' as const, units: 1 }] };
    const games = await f.scores.saveGames(creator, event.id, f.roundId, [game], null, identifier(981));
    const churchie = { version: 3 as const, gameId: game.id, gameEtag: games.round.games?.configuration.etag ?? '',
      number: 1, contests: [], players: [{ playerId: f.playerId, counts: {}, calls: [] }] };
    const other = { ...churchie, players: [{ playerId: f.playerId, counts: { other: 1 }, calls: [] }] };
    const first = await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 3, kp: entry, churchy: churchie }, null, identifier(982));
    await f.scores.saveKp(creator, event.id, f.roundId, { ...f.selection, status: 'closed' },
      first.round.kp?.etag ?? null, identifier(983));
    const changed = await f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1,
      { kind: 'strokes', strokes: 3, churchy: other }, first.round.cards[0]?.etag ?? null, identifier(984));
    expect(changed.change.after).toMatchObject({ kp: entry, churchy: other });
    expect(changed.round.kp?.status).toBe('closed');
    expect(isScoreWriteResult(changed)).toBe(true);
  });
  it('retains archived owner-only read access and rejects every KP/score write without altering history', async () => {
    const f = await kpStoreFixture();
    const row = f.rows.get(`${event.id}|event`);
    if (!row) throw new Error('Missing fixture');
    f.seed({ ...row, status: 'archived' });
    const read = await f.scores.get(creator, event.id, f.roundId);
    expect(read.kp?.status).toBe('open');
    expect(read.permissions?.writePlayerIds).toEqual([]);
    await expect(f.scores.get(f.actor, event.id, f.roundId)).rejects.toMatchObject({ status: 404 });
    await expect(f.scores.saveKp(creator, event.id, f.roundId, { ...f.selection, status: 'closed' },
      read.kp?.etag ?? null, identifier(986))).rejects.toMatchObject({ code: 'EVENT_ARCHIVED' });
    await expect(f.scores.write(creator, event.id, f.roundId, f.playerId, 1,
      { kind: 'unplayed', kp: { kind: 'no-measurement' } }, null, identifier(987))).rejects.toMatchObject({ code: 'EVENT_ARCHIVED' });
    expect(f.submit).not.toHaveBeenCalled();
  });
  it('conditions closure and measurements against shared event and owner revisions, without publishing failed receipts', async () => {
    const f = await kpStoreFixture();
    for (const key of ['event', `member:${creator.objectId}`]) {
      f.submit.mockImplementationOnce((actions) => {
        const row = f.rows.get(`${event.id}|${key}`);
        if (!row) throw new Error('Missing fixture');
        f.seed({ ...row, revised: true });
        f.apply(actions);
        return Promise.resolve({ status: 202, subResponses: [], getResponseForEntity: () => undefined });
      });
      await expect(f.scores.saveKp(creator, event.id, f.roundId, { ...f.selection, status: 'closed' },
        f.configured.round.kp?.etag ?? null, identifier(key === 'event' ? 910 : 911))).rejects.toMatchObject({ code: 'KP_CHANGED' });
    }
    expect(f.rows.has(`${event.id}|kp-change:${identifier(910)}`)).toBe(false);
    f.submit.mockImplementationOnce((actions) => {
      const kp = f.rows.get(`${event.id}|round-kp:${f.roundId}`);
      const parent = f.rows.get(`${event.id}|event`);
      if (!kp || !parent) throw new Error('Missing fixture');
      f.seed({ ...kp, content: canonical({ ...f.selection, status: 'closed' }) });
      f.seed({ ...parent, kpUpdatedAt: '2026-01-01T00:00:00Z' });
      f.apply(actions);
      return Promise.resolve({ status: 202, subResponses: [], getResponseForEntity: () => undefined });
    });
    await expect(f.scores.write(f.actor, event.id, f.roundId, f.playerId, 1, { kind: 'unplayed', kp: entry }, null, identifier(912)))
      .rejects.toMatchObject({ code: 'SCORECARD_CHANGED' });
    expect(f.rows.has(`${event.id}|score-change:${identifier(912)}`)).toBe(false);
  });
  it('uses the single purse pot, resolves bound ties with explicit cents, and invalidates decisions after measurement or pot changes', async () => {
    const f = await kpStoreFixture();
    for (const [index, playerId] of f.playerIds.slice(0, 2).entries()) {
      await f.scores.write(f.actor, event.id, f.roundId, playerId, 1, {
        kind: 'unplayed', kp: { ...entry, inches: 12, measurementId: identifier(920 + index) },
      }, null, identifier(930 + index));
    }
    const plan = { eventId: event.id, currency: 'USD' as const, funding: { kind: 'fixed' as const, budgetMinor: 10001 },
      pools: [{ id: identifier(950), name: 'Fictional daily KP', source: { kind: 'kp' as const, roundId: f.roundId },
        awardUnit: 'pot' as const, amountMinor: 10001 }] };
    const funded = await f.purse.save(creator, event.id, plan, [], null, identifier(951), () => Promise.resolve());
    expect(funded.current.view?.calculation.allocatedMinor).toBe(0);
    const closed = await f.scores.saveKp(creator, event.id, f.roundId, { ...f.selection, status: 'closed' }, f.configured.round.kp?.etag ?? null, identifier(952));
    const hole = calculateKp(closed.round).holes[0];
    if (!hole) throw new Error('Missing fixture');
    const choice = { holeNumber: 1, proof: hole.proof, kind: 'split' as const, playerIds: hole.closestPlayerIds,
      holeAmountMinor: 10001, extraCentPlayerIds: [f.playerId] };
    const resolved = await f.scores.saveKp(creator, event.id, f.roundId,
      { ...f.selection, status: 'closed', decisions: [choice] }, closed.round.kp?.etag ?? null, identifier(953));
    expect(resolved.round.kpPot).toEqual({ amountMinor: 10001, currency: 'USD' });
    expect(calculateKpPayout(resolved.round, 10001)).toMatchObject({ status: 'final', reservedMinor: 0 });
    expect(isRoundScores(resolved.round)).toBe(true);
    const edited = { ...plan, pools: plan.pools.map((pool) => ({ ...pool, amountMinor: 10000 })) };
    const changed = await f.purse.save(creator, event.id, edited, [], funded.current.configuration.etag, identifier(954), () => Promise.resolve());
    expect(changed.current.view?.calculation.allocatedMinor).toBe(0);
    expect(changed.current.view?.calculation.reservedMinor).toBe(10000);
    await expect(f.scores.saveKp(creator, event.id, f.roundId, { ...f.selection, status: 'closed', decisions: [choice] },
      resolved.round.kp?.etag ?? null, identifier(955))).rejects.toMatchObject({ code: 'KP_DECISION_CHANGED' });
  });
});
