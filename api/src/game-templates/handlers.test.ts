import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { isGameTemplateList, isSavedGameTemplate } from '../../../src/contracts/game-templates.js';
import type { SavedGameTemplate } from '../../../src/domain/game-templates.js';
import { maximumGameTemplateBytes } from '../../../src/domain/game-templates.js';
import { identifier, memoryTable } from '../../test/catalog-fixtures.js';
import { event, member } from '../../test/fixtures.js';
import { ApiError } from '../errors.js';
import type { RequestLimiter } from '../limits.js';
import { createGameTemplateHandler } from './handlers.js';
import type { GameTemplateAction } from './handlers.js';
import { TableGameTemplateStore, eventOwnerAuthor } from './store.js';

const template = {
  name: 'Fictional Specials',
  content: { kind: 'specials', specials: [{ kind: 'birdie', units: 1 }] },
  usableInQuickRounds: false,
};

const turnPressTemplate = {
  name: 'Fictional Turn Press Nassau',
  content: { kind: 'game', game: { kind: 'nassau', version: 1, basis: 'gross', variant: 'singles',
    stakes: { currency: 'USD', frontMinor: 500, backMinor: 500, overallMinor: 1000 }, automaticPresses: false,
    playOrder: 'shared-group-v1', turnPress: 'one-down-v1' } },
  usableInQuickRounds: true,
};

interface Call {
  readonly action: GameTemplateAction;
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  readonly query?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly templateId?: string;
}

/** `member` owns the fictional event and is signed in, unless `signedIn` is false. */
function fixture(signedIn = true) {
  const memory = memoryTable();
  memory.seed({ partitionKey: event.id, rowKey: 'event', ...event, status: 'active' });
  memory.seed({ partitionKey: event.id, rowKey: `member:${member.objectId}`, ...member, role: 'owner' });
  const verify = vi.fn(() => signedIn
    ? Promise.resolve(member) : Promise.reject(new ApiError(401, 'AUTHENTICATION_REQUIRED')));
  const limiter: { check: Mock<RequestLimiter['check']> } = { check: vi.fn(() => Promise.resolve()) };
  const api = { verify, limiter, gameTemplates: new TableGameTemplateStore(memory.table, eventOwnerAuthor(memory.table, () => false)) };
  const context = new InvocationContext({ invocationId: 'fictional-test', logHandler: () => undefined });
  const call = async ({ action, method, query = `gameTemplates=1&event=${event.id}`, headers = {}, body, templateId }: Call) => {
    const path = templateId === undefined ? 'organizer/game-templates' : `organizer/game-templates/${templateId}`;
    const request = new HttpRequest({
      url: `https://fictional.example.test/api/${path}?${query}`, method,
      headers: { 'Content-Type': 'application/json', ...headers },
      ...(templateId === undefined ? {} : { params: { templateId } }),
      ...(body === undefined ? {} : { body: { string: typeof body === 'string' ? body : JSON.stringify(body) } }),
    });
    return createGameTemplateHandler(() => api, action)(request, context);
  };
  return { ...memory, api, call };
}

async function createTemplate(f: ReturnType<typeof fixture>): Promise<SavedGameTemplate> {
  const created = await f.call({ action: 'templates', method: 'POST', headers: { 'Idempotency-Key': identifier(1) },
    body: template });
  if (!isSavedGameTemplate(created.jsonBody)) throw new Error('Expected a saved fictional template');
  return created.jsonBody;
}

describe('game template handlers', () => {
  it('lists, creates, replaces and deletes through the marked routes', async () => {
    const f = fixture();
    const created = await createTemplate(f);
    const listed = await f.call({ action: 'templates', method: 'GET' });
    expect(listed.status).toBe(200);
    expect(isGameTemplateList(listed.jsonBody)).toBe(true);
    const replaced = await f.call({ action: 'template', method: 'PUT', templateId: created.id,
      headers: { 'Idempotency-Key': identifier(2), 'If-Match': created.etag }, body: { ...template, name: 'Renamed' } });
    expect(replaced).toMatchObject({ status: 200, jsonBody: { name: 'Renamed' } });
    if (!isSavedGameTemplate(replaced.jsonBody)) throw new Error('Expected the renamed template');
    const deleted = await f.call({ action: 'template', method: 'DELETE', templateId: created.id,
      headers: { 'Idempotency-Key': identifier(3), 'If-Match': replaced.jsonBody.etag } });
    expect(deleted).toMatchObject({ status: 200, jsonBody: { id: created.id, deleted: true } });
    expect(f.api.limiter.check.mock.calls.map((call) => call[1]))
      .toEqual(['catalog-write', 'catalog-read', 'catalog-write', 'catalog-write']);
  });

  it('sends 426 before signing in or writing when the marker is missing or newer', async () => {
    for (const query of ['', 'gameTemplates=2', 'gameTemplates=1&gameTemplates=1']) {
      const f = fixture();
      const result = await f.call({ action: 'templates', method: 'POST', query,
        headers: { 'Idempotency-Key': identifier(1) }, body: template });
      expect(result).toMatchObject({ status: 426, jsonBody: { code: 'GAME_TEMPLATES_CLIENT_UPDATE_REQUIRED' } });
      expect(f.api.verify).not.toHaveBeenCalled();
      expect(f.submit).not.toHaveBeenCalled();
    }
  });

  it('sends a turn-press Nassau template only to browsers that ask with nassauTurnPress=1', async () => {
    const f = fixture();
    const current = `gameTemplates=1&nassauTurnPress=1&event=${event.id}`;
    const older = `gameTemplates=1&event=${event.id}`;
    const headers = { 'Idempotency-Key': identifier(4) };
    // An older browser cannot save one, and nothing is written.
    const refused = await f.call({ action: 'templates', method: 'POST', query: older, headers, body: turnPressTemplate });
    expect(refused).toMatchObject({ status: 426, jsonBody: { code: 'NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED' } });
    expect((await f.call({ action: 'templates', method: 'GET', query: older })).status).toBe(200);
    const created = await f.call({ action: 'templates', method: 'POST', query: current, headers, body: turnPressTemplate });
    expect(created).toMatchObject({ status: 200, jsonBody: { content: { game: { turnPress: 'one-down-v1' } } } });
    expect((await f.call({ action: 'templates', method: 'GET', query: current })).status).toBe(200);
    expect(await f.call({ action: 'templates', method: 'GET', query: older })).toMatchObject({
      status: 426, jsonBody: { code: 'NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED' } });
  });

  it('sends 426 for a missing marker even when the API itself is not configured', async () => {
    const request = new HttpRequest({ url: 'https://fictional.example.test/api/organizer/game-templates', method: 'GET' });
    const context = new InvocationContext({ invocationId: 'fictional-test', logHandler: () => undefined });
    const unconfigured = () => { throw new ApiError(503, 'SERVICE_NOT_CONFIGURED'); };
    const result = await createGameTemplateHandler(unconfigured, 'templates')(request, context);
    expect(result).toMatchObject({ status: 426, jsonBody: { code: 'GAME_TEMPLATES_CLIENT_UPDATE_REQUIRED' } });
  });

  it('needs a verified account and charges every request to its budget, failing closed', async () => {
    const anonymous = fixture(false);
    expect(await anonymous.call({ action: 'templates', method: 'GET' })).toMatchObject({ status: 401 });
    const limited = fixture();
    limited.api.limiter.check.mockRejectedValueOnce(new ApiError(429, 'REQUEST_LIMIT_EXCEEDED'));
    expect(await limited.call({ action: 'templates', method: 'GET' })).toMatchObject({ status: 429 });
    const broken = fixture();
    broken.api.limiter.check.mockRejectedValueOnce(new Error('Fictional limit store outage'));
    expect(await broken.call({ action: 'templates', method: 'POST', headers: { 'Idempotency-Key': identifier(1) },
      body: template })).toMatchObject({ status: 503 });
    expect(broken.submit).not.toHaveBeenCalled();
  });

  it('requires a retry ID, a revision and a valid body, and refuses bodies over 12 KiB', async () => {
    const f = fixture();
    expect(await f.call({ action: 'templates', method: 'POST', body: template })).toMatchObject({ status: 400 });
    expect(await f.call({ action: 'templates', method: 'POST', headers: { 'Idempotency-Key': identifier(1) },
      body: { ...template, scores: [] } })).toMatchObject({ status: 400, jsonBody: { code: 'INVALID_GAME_TEMPLATE' } });
    expect(await f.call({ action: 'templates', method: 'POST', headers: { 'Idempotency-Key': identifier(1) },
      body: { ...template, name: 'x'.repeat(maximumGameTemplateBytes) } })).toMatchObject({ status: 413 });
    const created = await createTemplate(f);
    expect(await f.call({ action: 'template', method: 'DELETE', templateId: created.id,
      headers: { 'Idempotency-Key': identifier(3) } })).toMatchObject({ status: 400, jsonBody: { code: 'REVISION_REQUIRED' } });
    expect(await f.call({ action: 'template', method: 'PUT', templateId: 'not-an-id',
      headers: { 'Idempotency-Key': identifier(3), 'If-Match': created.etag }, body: template }))
      .toMatchObject({ status: 400 });
    expect(await f.call({ action: 'templates', method: 'POST', query: 'gameTemplates=1&event=nope',
      headers: { 'Idempotency-Key': identifier(4) }, body: { ...template, name: 'Other' } })).toMatchObject({ status: 400 });
  });

  it('refuses a write that names no event the caller owns', async () => {
    const f = fixture();
    expect(await f.call({ action: 'templates', method: 'POST', query: 'gameTemplates=1',
      headers: { 'Idempotency-Key': identifier(1) }, body: template }))
      .toMatchObject({ status: 403, jsonBody: { code: 'GAME_TEMPLATE_FORBIDDEN' } });
  });

  it('answers other methods with 405', async () => {
    const f = fixture();
    expect(await f.call({ action: 'template', method: 'GET', templateId: identifier(5) })).toMatchObject({ status: 405 });
  });
});
