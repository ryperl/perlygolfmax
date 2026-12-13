import { describe, expect, it } from 'vitest';
import type { GameTemplateInput } from '../../../src/domain/game-templates.js';
import { maximumGameTemplates } from '../../../src/domain/game-templates.js';
import { canManageCatalog } from '../identity.js';
import { identifier, memoryTable } from '../../test/catalog-fixtures.js';
import { creator, event, member, settings } from '../../test/fixtures.js';
import { TableGameTemplateStore, eventOwnerAuthor } from './store.js';

const specials = (name: string, units = 1): GameTemplateInput => ({
  name, content: { kind: 'specials', specials: [{ kind: 'birdie', units }] }, usableInQuickRounds: false,
});
const skins: GameTemplateInput = {
  name: 'Fictional Net Skins',
  content: { kind: 'game', game: { kind: 'skins', version: 1, basis: 'net', carryovers: false,
    handicapRule: 'full-course-v1' } },
  usableInQuickRounds: false,
};

const churchieTemplate: GameTemplateInput = {
  name: 'Fictional Churchie',
  content: { kind: 'game', game: { kind: 'churchy', version: 3, basis: 'net', currency: 'USD', amountPerDotMinor: 50,
    orderMode: 'approach', specials: [{ kind: 'birdie', units: 2 }] } },
  usableInQuickRounds: false,
};

/** An event owned by `member`, who is not a catalog manager. */
function fixture() {
  const memory = memoryTable();
  memory.seed({ partitionKey: event.id, rowKey: 'event', ...event, status: 'active' });
  memory.seed({ partitionKey: event.id, rowKey: `member:${member.objectId}`, ...member, role: 'owner' });
  const store = new TableGameTemplateStore(memory.table,
    eventOwnerAuthor(memory.table, (identity) => canManageCatalog(identity, settings)));
  const receipts = () => [...memory.rows.values()].filter((row) => String(row.rowKey).startsWith('receipt:'));
  return { ...memory, store, receipts };
}

describe('game template store', () => {
  it('lets an event owner create, rename and delete, with one immutable receipt per accepted write', async () => {
    const f = fixture();
    const created = await f.store.create(member, event.id, identifier(1), skins);
    expect(created).toMatchObject({ name: 'Fictional Net Skins', content: skins.content, usableInQuickRounds: false });
    expect((await f.store.list(member)).templates).toEqual([created]);
    const renamed = await f.store.replace(member, event.id, created.id, identifier(2), created.etag,
      { ...skins, name: 'Fictional Skins Renamed' });
    expect(renamed.etag).not.toBe(created.etag);
    expect(renamed.createdAt).toBe(created.createdAt);
    expect(await f.store.remove(member, event.id, created.id, identifier(3), renamed.etag))
      .toEqual({ id: created.id, deleted: true });
    expect((await f.store.list(member)).templates).toEqual([]);
    expect(f.receipts().map((row) => row.action)).toEqual(['create', 'replace', 'delete']);
    for (const receipt of f.receipts()) {
      expect(receipt).toMatchObject({ actorTenantId: member.tenantId, actorObjectId: member.objectId, templateId: created.id });
    }
  });

  it('lets a catalog manager save without naming an event', async () => {
    const f = fixture();
    await expect(f.store.create(creator, undefined, identifier(1), skins)).resolves.toMatchObject({ name: skins.name });
  });

  it('refuses writes from anyone who does not own the named event, before storing anything', async () => {
    const f = fixture();
    const stranger = { tenantId: settings.tenantId, objectId: '00000000-0000-4000-8000-000000000099' };
    await expect(f.store.create(stranger, event.id, identifier(1), skins)).rejects.toMatchObject({ status: 403 });
    await expect(f.store.create(member, undefined, identifier(1), skins)).rejects.toMatchObject({ status: 403 });
    await expect(f.store.create(member, identifier(77), identifier(1), skins)).rejects.toMatchObject({ status: 403 });
    expect(f.receipts()).toEqual([]);
  });

  it('keeps each account to its own templates', async () => {
    const f = fixture();
    await f.store.create(member, event.id, identifier(1), skins);
    expect((await f.store.list(creator)).templates).toEqual([]);
    const [mine] = (await f.store.list(member)).templates;
    if (!mine) throw new Error('Expected the saved template');
    await expect(f.store.remove(creator, undefined, mine.id, identifier(2), mine.etag)).rejects.toMatchObject({ status: 404 });
  });

  it('answers a retried write with the same result and refuses a changed payload under the same key', async () => {
    const f = fixture();
    const created = await f.store.create(member, event.id, identifier(1), skins);
    expect(await f.store.create(member, event.id, identifier(1), skins)).toEqual(created);
    await expect(f.store.create(member, event.id, identifier(1), specials('Fictional Other')))
      .rejects.toMatchObject({ status: 409, code: 'GAME_TEMPLATE_REQUEST_CONFLICT' });
    expect((await f.store.list(member)).templates).toHaveLength(1);
    await f.store.remove(member, event.id, created.id, identifier(2), created.etag);
    expect(await f.store.remove(member, event.id, created.id, identifier(2), created.etag))
      .toEqual({ id: created.id, deleted: true });
    // The acknowledgement is the one the first write returned, even after the template was deleted.
    expect(await f.store.create(member, event.id, identifier(1), skins)).toEqual(created);
  });

  it('replays the exact acknowledgement of a write that later edits have overtaken', async () => {
    const f = fixture();
    const created = await f.store.create(member, event.id, identifier(1), skins);
    const renamed = await f.store.replace(member, event.id, created.id, identifier(2), created.etag,
      { ...skins, name: 'Fictional Later Name' });
    expect(await f.store.create(member, event.id, identifier(1), skins)).toEqual(created);
    await f.store.replace(member, event.id, created.id, identifier(3), renamed.etag, specials('Fictional Third'));
    expect(await f.store.replace(member, event.id, created.id, identifier(2), created.etag,
      { ...skins, name: 'Fictional Later Name' })).toEqual(renamed);
  });

  it('answers a retry that loses a race to its own original write with that write\'s acknowledgement', async () => {
    const f = fixture();
    const original = f.get.getMockImplementation();
    if (!original) throw new Error('Expected the fictional table read');
    let originalResult: unknown;
    let raced = false;
    // The original request commits after the retry found no receipt but before it checks the name.
    f.get.mockImplementation(async (partition, row) => {
      if (!raced && row.startsWith('name:')) {
        raced = true;
        originalResult = await f.store.create(member, event.id, identifier(1), skins);
      }
      return original(partition, row);
    });
    const retried = await f.store.create(member, event.id, identifier(1), skins);
    expect(retried).toEqual(originalResult);
    expect((await f.store.list(member)).templates).toHaveLength(1);
  });

  it('recovers a create whose acknowledgement was lost without saving it twice', async () => {
    const f = fixture();
    f.submit.mockImplementationOnce((actions) => {
      f.apply(actions);
      return Promise.reject(new Error('Fictional lost acknowledgement'));
    });
    await expect(f.store.create(member, event.id, identifier(1), skins)).rejects.toThrow('lost acknowledgement');
    const retried = await f.store.create(member, event.id, identifier(1), skins);
    expect((await f.store.list(member)).templates).toEqual([retried]);
  });

  it('sends a stale revision to review instead of overwriting', async () => {
    const f = fixture();
    const created = await f.store.create(member, event.id, identifier(1), skins);
    await f.store.replace(member, event.id, created.id, identifier(2), created.etag, { ...skins, usableInQuickRounds: true });
    await expect(f.store.replace(member, event.id, created.id, identifier(3), created.etag, specials('Fictional Late')))
      .rejects.toMatchObject({ status: 409, code: 'GAME_TEMPLATE_CHANGED' });
    await expect(f.store.remove(member, event.id, created.id, identifier(4), created.etag))
      .rejects.toMatchObject({ status: 409, code: 'GAME_TEMPLATE_CHANGED' });
    expect((await f.store.list(member)).templates[0]).toMatchObject({ usableInQuickRounds: true });
  });

  it('keeps a delete conditional when another write lands between its reads and its transaction', async () => {
    const f = fixture();
    const created = await f.store.create(member, event.id, identifier(1), skins);
    // A rename commits after the delete read the template but before the delete's transaction.
    f.submit.mockImplementationOnce(async (actions) => {
      await f.store.replace(member, event.id, created.id, identifier(9), created.etag, { ...skins, name: 'Fictional Racer' });
      f.apply(actions);
      return { status: 202, subResponses: [], getResponseForEntity: () => undefined };
    });
    await expect(f.store.remove(member, event.id, created.id, identifier(2), created.etag))
      .rejects.toMatchObject({ status: 409, code: 'GAME_TEMPLATE_CHANGED' });
    expect((await f.store.list(member)).templates).toHaveLength(1);
  });

  it('keeps Churchie templates stored but unlisted and unwritable while Churchie is switched off', async () => {
    const memory = memoryTable();
    memory.seed({ partitionKey: event.id, rowKey: 'event', ...event, status: 'active' });
    memory.seed({ partitionKey: event.id, rowKey: `member:${member.objectId}`, ...member, role: 'owner' });
    let enabled = true;
    const store = new TableGameTemplateStore(memory.table, eventOwnerAuthor(memory.table, () => false), () => enabled);
    const churchie = await store.create(member, event.id, identifier(1), churchieTemplate);
    await store.create(member, event.id, identifier(2), skins);
    enabled = false;
    expect((await store.list(member)).templates.map((template) => template.name)).toEqual([skins.name]);
    await expect(store.create(member, event.id, identifier(3), { ...churchieTemplate, name: 'Fictional Other' }))
      .rejects.toMatchObject({ status: 403, code: 'CHURCHY_DISABLED' });
    await expect(store.remove(member, event.id, churchie.id, identifier(4), churchie.etag))
      .rejects.toMatchObject({ status: 403, code: 'CHURCHY_DISABLED' });
    // Replacing it with another game would overwrite what the switch keeps, so that is refused too.
    await expect(store.replace(member, event.id, churchie.id, identifier(5), churchie.etag,
      { ...skins, name: 'Fictional Replacement' })).rejects.toMatchObject({ status: 403, code: 'CHURCHY_DISABLED' });
    enabled = true;
    expect((await store.list(member)).templates).toContainEqual(churchie);
  });

  it('refuses a revoked or non-owner member row without reading anything else', async () => {
    const f = fixture();
    const viewer = { tenantId: member.tenantId, objectId: '00000000-0000-4000-8000-000000000098' };
    f.seed({ partitionKey: event.id, rowKey: `member:${viewer.objectId}`, ...viewer, role: 'member' });
    f.seed({ partitionKey: event.id, rowKey: `member:${member.objectId}`, ...member, role: 'owner', revoked: true });
    await expect(f.store.create(viewer, event.id, identifier(1), skins)).rejects.toMatchObject({ status: 403 });
    await expect(f.store.create(member, event.id, identifier(2), skins)).rejects.toMatchObject({ status: 403 });
    expect(f.list).not.toHaveBeenCalled();
  });

  it('treats names that differ only by Unicode case form as the same name', async () => {
    const f = fixture();
    await f.store.create(member, event.id, identifier(1), specials('Fictional ΟΣ'));
    await expect(f.store.create(member, event.id, identifier(2), specials('fictional οσ')))
      .rejects.toMatchObject({ status: 409, code: 'GAME_TEMPLATE_NAME_TAKEN' });
  });

  it('keeps names unique without case, and frees a name when its template is renamed or deleted', async () => {
    const f = fixture();
    const first = await f.store.create(member, event.id, identifier(1), specials('Fall Dots'));
    await expect(f.store.create(member, event.id, identifier(2), specials('fall DOTS', 2)))
      .rejects.toMatchObject({ status: 409, code: 'GAME_TEMPLATE_NAME_TAKEN' });
    const recased = await f.store.replace(member, event.id, first.id, identifier(3), first.etag, specials('FALL Dots'));
    expect(recased.name).toBe('FALL Dots');
    await f.store.replace(member, event.id, first.id, identifier(4), recased.etag, specials('Spring Dots'));
    await expect(f.store.create(member, event.id, identifier(5), specials('Fall Dots'))).resolves.toMatchObject({
      name: 'Fall Dots',
    });
    await expect(f.store.create(member, undefined, identifier(6), specials('Other'))).rejects.toMatchObject({ status: 403 });
  });

  it(`stops at ${String(maximumGameTemplates)} templates per account`, async () => {
    const f = fixture();
    f.seed({ partitionKey: 'game-templates', rowKey: `owner:${member.tenantId}:${member.objectId}`,
      count: maximumGameTemplates });
    await expect(f.store.create(member, event.id, identifier(1), skins))
      .rejects.toMatchObject({ status: 409, code: 'GAME_TEMPLATE_LIMIT_REACHED' });
  });

  it('refuses malformed input before any read or write', async () => {
    const f = fixture();
    await expect(f.store.create(member, event.id, identifier(1), { ...skins, scores: [4, 5] }))
      .rejects.toMatchObject({ status: 400 });
    expect(f.get).not.toHaveBeenCalled();
  });
});
