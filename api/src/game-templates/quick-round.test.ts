import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { GameTemplateInput } from '../../../src/domain/game-templates.js';
import { maximumQuickRoundGameTemplates } from '../../../src/domain/game-templates.js';
import { isQuickRoundGameTemplateList } from '../../../src/contracts/game-templates.js';
import { ApiError } from '../errors.js';
import type { RequestLimiter } from '../limits.js';
import { createQuickRoundHandler } from '../quick-round/handlers.js';
import { identifier, memoryTable } from '../../test/catalog-fixtures.js';
import { event, member } from '../../test/fixtures.js';
import { TableGameTemplateStore, eventOwnerAuthor } from './store.js';

const skins = { kind: 'skins', version: 1, basis: 'net', carryovers: false, handicapRule: 'full-course-v1' } as const;
const shared = (name: string, usableInQuickRounds = true): GameTemplateInput => ({
  name, content: { kind: 'game', game: skins }, usableInQuickRounds,
});
const specials = (name: string): GameTemplateInput => ({
  name, content: { kind: 'specials', specials: [{ kind: 'birdie', units: 2 }] }, usableInQuickRounds: true,
});
const churchie: GameTemplateInput = {
  name: 'Fictional Shared Churchie', usableInQuickRounds: true,
  content: { kind: 'game', game: { kind: 'churchy', version: 3, basis: 'net', currency: 'USD', amountPerDotMinor: 50,
    orderMode: 'approach', specials: [{ kind: 'birdie', units: 2 }] } },
};

/** `member` owns the fictional event; `enabled` is the Churchie switch. */
function fixture() {
  const memory = memoryTable();
  memory.seed({ partitionKey: event.id, rowKey: 'event', ...event, status: 'active' });
  memory.seed({ partitionKey: event.id, rowKey: `member:${member.objectId}`, ...member, role: 'owner' });
  const switches = { churchie: true };
  const store = new TableGameTemplateStore(memory.table, eventOwnerAuthor(memory.table, () => false),
    () => switches.churchie);
  const quickRows = () => [...memory.rows.values()].filter((row) => String(row.rowKey).startsWith('quick:'));
  return { ...memory, store, switches, quickRows };
}

describe('templates shared with Quick rounds', () => {
  it('keeps one public row per shared template, in step with renames, unsharing and deletes', async () => {
    const f = fixture();
    const kept = await f.store.create(member, event.id, identifier(1), shared('Fictional Kept', false));
    const sharedOne = await f.store.create(member, event.id, identifier(2), shared('Fictional Shared'));
    expect(await f.store.quickRoundList()).toEqual({ templates: [
      { id: sharedOne.id, name: 'Fictional Shared', content: sharedOne.content },
    ] });
    const renamed = await f.store.replace(member, event.id, sharedOne.id, identifier(3), sharedOne.etag,
      shared('Fictional Renamed'));
    expect((await f.store.quickRoundList()).templates.map((template) => template.name)).toEqual(['Fictional Renamed']);
    await f.store.replace(member, event.id, kept.id, identifier(4), kept.etag, shared('Fictional Kept'));
    expect(f.quickRows()).toHaveLength(2);
    const unshared = await f.store.replace(member, event.id, renamed.id, identifier(5), renamed.etag,
      shared('Fictional Renamed', false));
    expect((await f.store.quickRoundList()).templates.map((template) => template.name)).toEqual(['Fictional Kept']);
    await f.store.remove(member, event.id, unshared.id, identifier(6), unshared.etag);
    const keptNow = (await f.store.list(member)).templates.find((template) => template.id === kept.id);
    if (!keptNow) throw new Error('Expected the kept template');
    await f.store.remove(member, event.id, kept.id, identifier(7), keptNow.etag);
    expect(f.quickRows()).toEqual([]);
  });

  it('shows no owner, revision or time, and leaves Churchie out while it is switched off', async () => {
    const f = fixture();
    await f.store.create(member, event.id, identifier(1), churchie);
    await f.store.create(member, event.id, identifier(2), shared('Fictional Dots'));
    const listed = await f.store.quickRoundList();
    expect(isQuickRoundGameTemplateList(listed)).toBe(true);
    expect(JSON.stringify(listed)).not.toContain(member.objectId);
    f.switches.churchie = false;
    expect((await f.store.quickRoundList()).templates.map((template) => template.name)).toEqual(['Fictional Dots']);
  });

  it('never publishes a specials list, which Quick rounds cannot offer', async () => {
    const f = fixture();
    const list = await f.store.create(member, event.id, identifier(1), specials('Fictional Birdies'));
    expect(f.quickRows()).toEqual([]);
    await f.store.remove(member, event.id, list.id, identifier(2), list.etag);
    expect((await f.store.list(member)).templates).toEqual([]);
  });

  it('unshares and deletes a template marked usable before publishing began, which has no public row', async () => {
    const f = fixture();
    const first = await f.store.create(member, event.id, identifier(1), shared('Fictional Early'));
    const second = await f.store.create(member, event.id, identifier(2), shared('Fictional Earlier'));
    // The first template API stored the choice without a public row.
    for (const row of f.quickRows()) f.rows.delete(`${String(row.partitionKey)}|${String(row.rowKey)}`);
    expect(f.quickRows()).toEqual([]);
    await f.store.replace(member, event.id, first.id, identifier(3), first.etag, shared('Fictional Early', false));
    await f.store.remove(member, event.id, second.id, identifier(4), second.etag);
    expect((await f.store.list(member)).templates.map((template) => template.name)).toEqual(['Fictional Early']);
    expect(f.quickRows()).toEqual([]);
  });

  it('reads at most one bounded page', async () => {
    const f = fixture();
    for (let index = 0; index < maximumQuickRoundGameTemplates + 5; index++) {
      f.seed({ partitionKey: 'game-templates', rowKey: `quick:${identifier(5000 + index)}`,
        templateId: identifier(5000 + index), name: `Fictional ${String(index)}`,
        content: JSON.stringify({ kind: 'game', game: skins }) });
    }
    expect((await f.store.quickRoundList()).templates).toHaveLength(maximumQuickRoundGameTemplates);
  });
});

describe('Quick round template route', () => {
  function call(query: string, resolve: () => { limiter: { check: Mock<RequestLimiter['check']> };
    gameTemplates?: TableGameTemplateStore }, method = 'GET') {
    const request = new HttpRequest({
      url: `https://fictional.example.test/api/public/quick-rounds/game-templates?${query}`, method,
    });
    const context = new InvocationContext({ invocationId: 'fictional-test', logHandler: () => undefined });
    return createQuickRoundHandler(resolve, 'game-templates')(request, context);
  }

  it('lists shared templates for anyone, charged to the shared browse budget', async () => {
    const f = fixture();
    await f.store.create(member, event.id, identifier(1), shared('Fictional Shared'));
    const limiter = { check: vi.fn<RequestLimiter['check']>(() => Promise.resolve()) };
    const result = await call('gameTemplates=1', () => ({ limiter, gameTemplates: f.store }));
    expect(result.status).toBe(200);
    expect(isQuickRoundGameTemplateList(result.jsonBody)).toBe(true);
    expect(limiter.check).toHaveBeenCalledWith({ kind: 'public-browse' }, 'setup-read');
    expect((await call('gameTemplates=1', () => ({ limiter, gameTemplates: f.store }), 'POST')).status).toBe(405);
  });

  it('sends a shared turn-press Nassau only to browsers that ask with nassauTurnPress=1', async () => {
    const f = fixture();
    const nassau = { kind: 'nassau', version: 1, basis: 'gross', variant: 'singles', automaticPresses: false,
      stakes: { currency: 'USD', frontMinor: 500, backMinor: 500, overallMinor: 1000 },
      playOrder: 'shared-group-v1', turnPress: 'one-down-v1' } as const;
    const limiter = { check: vi.fn<RequestLimiter['check']>(() => Promise.resolve()) };
    const api = () => ({ limiter, gameTemplates: f.store });
    expect((await call('gameTemplates=1', api)).status).toBe(200);
    await f.store.create(member, event.id, identifier(1), {
      name: 'Fictional Shared Nassau', content: { kind: 'game', game: nassau }, usableInQuickRounds: true });
    expect(await call('gameTemplates=1', api)).toMatchObject({
      status: 426, jsonBody: { code: 'NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED' } });
    const current = await call('gameTemplates=1&nassauTurnPress=1', api);
    expect(current.status).toBe(200);
    expect(isQuickRoundGameTemplateList(current.jsonBody)).toBe(true);
  });

  it('sends 426 to an older client before the API is even resolved', async () => {
    const unconfigured = () => { throw new ApiError(503, 'SERVICE_NOT_CONFIGURED'); };
    expect(await call('', unconfigured)).toMatchObject({ status: 426,
      jsonBody: { code: 'GAME_TEMPLATES_CLIENT_UPDATE_REQUIRED' } });
  });
});
