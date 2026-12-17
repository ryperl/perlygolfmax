import { describe, expect, it, vi } from 'vitest';
import type { GameTemplateInput, SavedGameTemplate } from '../domain/game-templates';
import { EventChangedError } from './events';
import { createGameTemplateClient } from './game-templates';
import { PrivateRequestError } from './private-request';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const eventId = id(50);
const input: GameTemplateInput = {
  name: 'Fictional Specials', content: { kind: 'specials', specials: [{ kind: 'birdie', units: 2 }] },
  usableInQuickRounds: false,
};
const template: SavedGameTemplate = {
  id: id(1), ...input, createdAt: '2026-12-13T12:00:00.000Z', updatedAt: '2026-12-13T12:00:00.000Z', etag: id(2),
};

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
}

function requestUrl(input: Parameters<typeof fetch>[0] | undefined): string {
  if (input === undefined) return '';
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function client(send: typeof fetch) {
  return createGameTemplateClient('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
}

const signal = () => new AbortController().signal;

describe('game template client', () => {
  it('reads the list with the template marker and no event', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(json({ templates: [template] }));
    expect(await client(send).list(signal())).toEqual([template]);
    expect(requestUrl(send.mock.calls[0]?.[0])).toBe(
      'https://fictional.example.test/api/organizer/game-templates?gameTemplates=1&nassauTurnPress=1');
  });

  it('names the event on writes and sends its retry ID and revision', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(json(template))
      .mockResolvedValueOnce(json({ id: template.id, deleted: true }));
    await client(send).create(input, eventId, id(3), signal());
    await client(send).remove(template, eventId, id(4), signal());
    const [createUrl, createInit] = send.mock.calls[0] ?? [];
    expect(requestUrl(createUrl)).toContain(`gameTemplates=1&nassauTurnPress=1&event=${eventId}`);
    expect(new Headers(createInit?.headers).get('Idempotency-Key')).toBe(id(3));
    const [deleteUrl, deleteInit] = send.mock.calls[1] ?? [];
    expect(requestUrl(deleteUrl)).toContain(`organizer/game-templates/${template.id}?`);
    expect(deleteInit?.method).toBe('DELETE');
    expect(deleteInit?.body).toBeUndefined();
    const headers = new Headers(deleteInit?.headers);
    expect(headers.get('If-Match')).toBe(template.etag);
    expect(headers.get('Content-Type')).toBeNull();
  });

  it('explains a taken name or a full list in place, and keeps a stale revision a changed-data conflict', async () => {
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ code: 'GAME_TEMPLATE_NAME_TAKEN' }, 409))
      .mockResolvedValueOnce(json({ code: 'GAME_TEMPLATE_LIMIT_REACHED' }, 409))
      .mockResolvedValueOnce(json({ code: 'GAME_TEMPLATE_CHANGED' }, 409));
    const templates = client(send);
    const taken = templates.create(input, eventId, id(3), signal());
    await expect(taken).rejects.toBeInstanceOf(PrivateRequestError);
    await expect(taken).rejects.toThrow('Choose another name');
    await expect(templates.create(input, eventId, id(4), signal())).rejects.toThrow('limit of 50 templates');
    await expect(templates.replace(template, input, eventId, id(5), signal())).rejects.toBeInstanceOf(EventChangedError);
  });

  it('refuses an invalid write before sending and an unreadable answer after', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(json({ id: id(9) }));
    await expect(client(send).create({ ...input, name: '' }, eventId, id(3), signal())).rejects.toThrow('can\'t be saved');
    expect(send).not.toHaveBeenCalled();
    await expect(client(send).replace(template, input, eventId, id(3), signal())).rejects.toThrow('could not be read');
  });
});
