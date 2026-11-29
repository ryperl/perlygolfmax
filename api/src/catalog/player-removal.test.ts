import { describe, expect, it } from 'vitest';
import { catalogFixture, identifier } from '../../test/catalog-fixtures.js';
import { creator, event, member } from '../../test/fixtures.js';
import { TableQuickRoundStore } from '../quick-round/store.js';
import { TablePlayerRemoval } from './player-removal.js';
import type { ReferenceCheckBudget } from './player-removal.js';

const settleMs = 1_000;
const playerName = 'Fictional Duplicate Golfer';

/** A catalog with one saved player, a controllable clock, and the removal store under test. */
async function fixture(budget?: ReferenceCheckBudget) {
  const f = catalogFixture();
  let clock = Date.parse('2026-11-28T12:00:00Z');
  const removal = new TablePlayerRemoval(f.table, (identity) => identity.objectId === creator.objectId,
    { settleMs, now: () => clock, ...(budget ? { budget } : {}) });
  const created = await f.players.createPublic(identifier(700), { displayName: playerName, handicapIndexValue: '12.3' });
  const quick = new TableQuickRoundStore(f.table, f.workspace);
  const current = () => f.players.get(creator, created.id);
  const archive = async () => removal.archive(creator, created.id, (await current()).etag, identifier(701));
  const passSettle = () => { clock += settleMs; };
  return { ...f, removal, playerId: created.id, quick, current, archive, passSettle };
}

/** Seeds an event header plus one row that mentions the player, the way a saved roster would. */
function seedEventUsing(f: Awaited<ReturnType<typeof fixture>>, eventId: string, name: string) {
  f.seed({ partitionKey: eventId, rowKey: 'event', name, status: 'archived', quickRound: true });
  f.seed({ partitionKey: eventId, rowKey: 'workspace', content: JSON.stringify({ roster: [{ playerId: f.playerId }] }) });
}

describe('organizer player archive and restore', () => {
  it('hides an archived player from Quick setup selection, keeps it for the organizer, and restores it', async () => {
    const f = await fixture();
    const archived = await f.archive();
    expect(archived.archivedAt).toBe('2026-11-28T12:00:00.000Z');
    expect((await f.quick.players()).items.map((item) => item.id)).not.toContain(f.playerId);
    expect((await f.players.list(creator)).players.map((item) => item.id)).toContain(f.playerId);
    expect(f.rows.get(`catalog:players|player-archive:${identifier(701)}`)?.kind).toBe('player-archive');

    const restored = await f.removal.restore(creator, f.playerId, archived.etag, identifier(702));
    expect(restored.archivedAt).toBeUndefined();
    expect((await f.quick.players()).items.map((item) => item.id)).toContain(f.playerId);
  });

  it('replays a lost archive acknowledgement and refuses a stale revision or a reused request ID', async () => {
    const f = await fixture();
    const before = await f.current();
    f.submit.mockImplementationOnce((actions) => {
      f.apply(actions); return Promise.reject(new Error('Fictional lost acknowledgement'));
    });
    await expect(f.removal.archive(creator, f.playerId, before.etag, identifier(703))).rejects.toThrow('lost acknowledgement');
    const replayed = await f.removal.archive(creator, f.playerId, before.etag, identifier(703));
    expect(replayed.archivedAt).toBeDefined();
    await expect(f.removal.restore(creator, f.playerId, before.etag, identifier(704))).rejects.toMatchObject({ code: 'PLAYER_CHANGED' });
    await expect(f.removal.archive(creator, f.playerId, replayed.etag, identifier(705)))
      .rejects.toMatchObject({ code: 'PLAYER_ALREADY_ARCHIVED' });
  });

  it('is organizer-only', async () => {
    const f = await fixture();
    const { etag } = await f.current();
    await expect(f.removal.archive(member, f.playerId, etag, identifier(706))).rejects.toMatchObject({ status: 403 });
    await expect(f.removal.delete(member, f.playerId, etag, playerName, identifier(707))).rejects.toMatchObject({ status: 403 });
  });
});

describe('organizer player deletion', () => {
  it('requires the player to be archived first and the exact name typed', async () => {
    const f = await fixture();
    const active = await f.current();
    await expect(f.removal.delete(creator, f.playerId, active.etag, playerName, identifier(710)))
      .rejects.toMatchObject({ code: 'ARCHIVE_BEFORE_DELETION' });
    const archived = await f.archive();
    await expect(f.removal.delete(creator, f.playerId, archived.etag, 'fictional duplicate golfer', identifier(711)))
      .rejects.toMatchObject({ code: 'PLAYER_NAME_CONFIRMATION_REQUIRED' });
    await expect(f.removal.delete(creator, f.playerId, active.etag, playerName, identifier(712)))
      .rejects.toMatchObject({ code: 'PLAYER_CHANGED' });
  });

  it('waits for in-flight saves after archiving, then deletes an unused player behind a marker', async () => {
    const f = await fixture();
    const archived = await f.archive();
    const waiting = await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(713));
    expect(waiting).toMatchObject({ state: 'waiting', checkAfterSeconds: 1 });

    f.passSettle();
    const deleted = await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(713));
    expect(deleted).toMatchObject({ playerId: f.playerId, requestId: identifier(713), state: 'deleted' });
    expect(f.rows.get(`catalog:players|player:${f.playerId}`)).toMatchObject({ kind: 'player-deletion' });

    expect(f.rows.get(`catalog:players|player-deletion:${identifier(713)}`)?.kind).toBe('player-deletion-receipt');

    // The same request replays its result; the player is gone everywhere else.
    expect(await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(713))).toEqual(deleted);
    await expect(f.current()).rejects.toMatchObject({ status: 404 });
    expect((await f.players.list(creator)).players.map((item) => item.id)).not.toContain(f.playerId);
    // A delayed retry of the original public creation must not hand the deleted ID back out.
    await expect(f.players.createPublic(identifier(700), { displayName: playerName, handicapIndexValue: '12.3' }))
      .rejects.toMatchObject({ code: 'PLAYER_DELETED' });
  });

  it('still reads a deleted player for a round save that raced the check, but never lets one add them', async () => {
    const f = await fixture();
    const archived = await f.archive();
    f.passSettle();
    await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(719));
    const { currentRosterProfiles, requireSelectablePlayers } = await import('./players.js');
    const [raced] = await currentRosterProfiles(f.table, [f.playerId]);
    expect(raced).toMatchObject({ id: f.playerId, displayName: playerName, archivedAt: archived.archivedAt });
    if (!raced) throw new Error('Missing raced profile');
    expect(() => { requireSelectablePlayers([raced], new Set()); }).toThrow('PLAYER_ARCHIVED');
    expect(() => { requireSelectablePlayers([raced], new Set([f.playerId])); }).not.toThrow();
  });

  it('keeps creation receipts and handicap history as audit records', async () => {
    const f = await fixture();
    const archived = await f.archive();
    f.passSettle();
    await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(714));
    expect(f.rows.has(`catalog:players|public-create:${identifier(700)}`)).toBe(true);
    const history = [...f.rows.keys()].filter((key) => key.startsWith(`catalog:players|index:${f.playerId}:`));
    expect(history).toHaveLength(1);
  });

  it('refuses a player that an event still uses, names the event, and leaves the player archived', async () => {
    const f = await fixture();
    seedEventUsing(f, event.id, 'Fictional Quick Round');
    const archived = await f.archive();
    f.passSettle();
    const refused = await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(715));
    // The check stops at the first page that finds the player, so other events may use them too.
    expect(refused).toMatchObject({ state: 'in-use', moreMayExist: true,
      usedBy: [{ eventId: event.id, eventName: 'Fictional Quick Round', status: 'archived', quickRound: true }] });
    expect((await f.current()).archivedAt).toBeDefined();
    expect(await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(715))).toEqual(refused);
  });

  it('finds a player ID that is split across two base64 fragments of one stored value', async () => {
    const f = await fixture();
    const value = Buffer.from(`{"roster":["${f.playerId}"]}`, 'utf8');
    const split = 14;
    const fragment = (index: number, bytes: Buffer) => ({ partitionKey: event.id,
      rowKey: `private-fragment:fictional-version:${String(index).padStart(6, '0')}`, content: bytes.toString('base64') });
    f.seed(fragment(0, value.subarray(0, split)));
    f.seed(fragment(1, value.subarray(split)));
    const archived = await f.archive();
    f.passSettle();
    const refused = await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(716));
    expect(refused.state).toBe('in-use');
    expect(refused.usedBy).toEqual([]);
  });

  it('ignores upload parts left by a refused first Quick save, but not the same parts in a real round', async () => {
    const f = await fixture();
    const part = (eventId: string) => ({ partitionKey: eventId, rowKey: 'private-upload:fictional-upload:000000',
      binding: 'fictional', content: Buffer.from(`{"playerIds":["${f.playerId}"]}`, 'utf8').toString('base64') });
    // The refused save never created its event, so only its upload part remains.
    f.seed(part(identifier(730)));
    const archived = await f.archive();
    f.passSettle();
    const deleted = await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(731));
    expect(deleted.state).toBe('deleted');

    const g = await fixture();
    g.seed({ partitionKey: event.id, rowKey: 'event', name: 'Fictional Saved Round', status: 'active', quickRound: true });
    g.seed({ ...part(event.id), content: Buffer.from(`{"playerIds":["${g.playerId}"]}`, 'utf8').toString('base64') });
    const again = await g.archive();
    g.passSettle();
    const refused = await g.removal.delete(creator, g.playerId, again.etag, playerName, identifier(732));
    expect(refused).toMatchObject({ state: 'in-use', usedBy: [{ eventId: event.id, eventName: 'Fictional Saved Round' }] });
  });

  it('continues a long check across requests and a restore cancels it', async () => {
    const f = await fixture({ maxPages: 1, maxMilliseconds: 60_000 });
    const archived = await f.archive();
    f.passSettle();
    const first = await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(717));
    expect(first.state).toBe('checking');
    const claimed = await f.current();
    await f.removal.restore(creator, f.playerId, claimed.etag, identifier(718));
    // Restoring cleared the check, so the old request now starts over and finds an active player.
    await expect(f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(717)))
      .rejects.toMatchObject({ code: 'ARCHIVE_BEFORE_DELETION' });
    expect((await f.current()).archivedAt).toBeUndefined();
  });

  it('cancels a paused deletion when the player is renamed, so the old confirmation cannot delete the new profile', async () => {
    const f = await fixture();
    const archived = await f.archive();
    const waiting = await f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(720));
    expect(waiting.state).toBe('waiting');
    await f.players.rename(creator, f.playerId, 'Fictional Renamed Golfer', (await f.current()).etag);
    f.passSettle();
    await expect(f.removal.delete(creator, f.playerId, archived.etag, playerName, identifier(720)))
      .rejects.toMatchObject({ code: 'PLAYER_CHANGED' });
    expect((await f.current()).displayName).toBe('Fictional Renamed Golfer');
  });

  it('blocks adding an archived player to a round but keeps rounds that already use them', async () => {
    const f = await fixture();
    await f.archive();
    const { requireSelectablePlayers } = await import('./players.js');
    const profile = await f.current();
    expect(() => { requireSelectablePlayers([profile], new Set()); }).toThrow('PLAYER_ARCHIVED');
    expect(() => { requireSelectablePlayers([profile], new Set([profile.id])); }).not.toThrow();
  });
});
