import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArchivedPlayersError, createPrivateRequest, InactiveCourseError, PrivateRequestError } from './private-request';
import { EventChangedError } from './events';

afterEach(() => { vi.useRealTimers(); });

describe('private catalog/setup transport', () => {
  it('names archived golfers from a PLAYER_ARCHIVED refusal instead of reporting a generic conflict', async () => {
    const archivedId = '00000000-0000-4000-8000-000000000071';
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({ code: 'PLAYER_ARCHIVED', playerIds: [archivedId] }),
      { status: 409, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'EVENT_CHANGED' }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    const write = { method: 'PUT' as const, body: {}, requestId: 'fictional-operation' };
    const refused = await request('events/fictional/workspace', new AbortController().signal, write).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ArchivedPlayersError);
    if (!(refused instanceof ArchivedPlayersError)) throw new Error('Expected an archived-player refusal');
    expect(refused.playerIds).toEqual([archivedId]);
    expect(refused.describe(() => 'Fictional Archived Golfer')).toMatch(/^Fictional Archived Golfer was archived by the organizer/);
    await expect(request('events/fictional/workspace', new AbortController().signal, write)).rejects.toBeInstanceOf(EventChangedError);
  });
  it.each([
    ['NASSAU_TURN_PRESS_CHANGED', 'no longer fits the saved first nine'],
    ['NASSAU_TURN_PRESS_CONFLICT', 'already pressed the back at the turn'],
  ])('keeps the draft for review on %s, with words a player can act on', async (code, words) => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code }),
      { status: 409, headers: { 'Content-Type': 'application/json' } }));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    const write = { method: 'PUT' as const, body: {}, requestId: 'fictional-operation' };
    const refused = await request('events/fictional/scores', new AbortController().signal, write)
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(EventChangedError);
    if (!(refused instanceof Error)) throw new Error('Expected a turn-press refusal');
    expect(refused.message).toContain(words);
    expect(refused.message).toContain('Your entries are kept.');
    expect(refused.message).not.toMatch(/API|409|retry ID/);
  });
  it('reports a COURSE_INACTIVE refusal as a definite inactive-course refusal', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: 'COURSE_INACTIVE' }),
      { status: 409, headers: { 'Content-Type': 'application/json' } }));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    const write = { method: 'PUT' as const, body: {}, requestId: 'fictional-operation' };
    await expect(request('events/fictional/workspace', new AbortController().signal, write))
      .rejects.toBeInstanceOf(InactiveCourseError);
  });
  it('surfaces the authoritative one-foursome Skins rejection without losing or retrying setup intent', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: 'SKINS_FOURSOME_REQUIRED' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    await expect(request('events/fictional/workspace', new AbortController().signal,
      { method: 'PUT', body: { groups: [] }, requestId: 'fictional-operation' })).rejects.toThrow('one saved foursome');
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ groups: [] }));
    expect(new Headers(send.mock.calls[0]?.[1]?.headers).get('Idempotency-Key')).toBe('fictional-operation');
  });
  it.each([
    ['INVALID_DOTS_LINK', 'keeps its golfers'],
    ['INCOMPATIBLE_SWEEP_RULES', 'Use manual Sweep'],
  ])('explains the linked Dots refusal %s and keeps the draft', async (code, expected) => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    const write = { method: 'PUT' as const, body: {}, requestId: 'fictional-operation' };
    const result = request('events/fictional/games', new AbortController().signal, write);
    await expect(result).rejects.toMatchObject({ status: 400 });
    await expect(result).rejects.toThrow(expected);
    await expect(result).rejects.toThrow('Your draft is retained.');
  });
  it('surfaces an update-required response without parsing arbitrary error content or retrying the write', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('not JSON', { status: 426 }));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    const result = request('events/fictional/scores?stringRules=2', new AbortController().signal,
      { method: 'PUT', body: { score: 4 }, requestId: 'fictional-operation' });
    await expect(result).rejects.toMatchObject({ status: 426 });
    await expect(result).rejects.toThrow('Your changes are kept');
    await expect(result).rejects.not.toThrow(/Copy|refresh the page|API/);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]?.[1]?.headers).toHaveProperty('Idempotency-Key', 'fictional-operation');
  });
  it('keeps malformed successful save confirmations explicit and never exposes parser or response details', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>fixture-private-response</html>'));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    const result = request('scores', new AbortController().signal, { method: 'PUT', body: { score: 4 } });
    await expect(result).rejects.toMatchObject({ status: 502 });
    await expect(result).rejects.toThrow('save confirmation could not be read');
    await expect(result).rejects.not.toThrow(/fixture-private|JSON|SyntaxError/);
    expect(send).toHaveBeenCalledOnce();
  });
  it('reports interrupted writes as unconfirmed without asking users to repair the service or automatically retrying', async () => {
    const send = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fixture-private-network-detail'));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    const result = request('scores', new AbortController().signal, { method: 'PUT', body: { score: 4 } });
    await expect(result).rejects.toMatchObject({ status: 503 });
    await expect(result).rejects.toThrow('saving was not confirmed');
    await expect(result).rejects.not.toThrow(/fixture-private|API|configure|Nothing was saved/);
    expect(send).toHaveBeenCalledOnce();
  });
  it('bounds actual UTF-8 bytes before acquiring a token or sending a write', async () => {
    const send = vi.fn<typeof fetch>();
    const token = vi.fn().mockResolvedValue('fictional');
    const request = createPrivateRequest('https://fictional.example.test/api', token, send);
    await expect(request('catalog/players', new AbortController().signal, {
      method: 'POST', body: { displayName: '界'.repeat(1400) },
    })).rejects.toMatchObject({ status: 413 });
    expect(send).not.toHaveBeenCalled();
    expect(token).not.toHaveBeenCalled();
  });
  it('accepts a bounded write and returns unknown JSON for the caller to validate', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"ok":true}'));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    await expect(request('catalog/players', new AbortController().signal, { method: 'POST', body: { displayName: 'Fictional' } })).resolves.toEqual({ ok: true });
    expect(send.mock.calls[0]?.[1]).toMatchObject({ cache: 'no-store', credentials: 'omit' });
  });
  it('keeps an explicitly larger transport budget isolated and measures UTF-8 rather than characters', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"ok":true}'));
    const token = vi.fn().mockResolvedValue('fictional');
    const request = createPrivateRequest('https://fictional.example.test/api', token, send, 12 * 1024);
    const bounded = { name: '界'.repeat(4000) };
    expect(new TextEncoder().encode(JSON.stringify(bounded)).byteLength).toBeGreaterThan(4096);
    await expect(request('fixture', new AbortController().signal, { method: 'PUT', body: bounded })).resolves.toEqual({ ok: true });
    token.mockClear();
    send.mockClear();
    await expect(request('fixture', new AbortController().signal, {
      method: 'PUT', body: { name: '界'.repeat(4100) },
    })).rejects.toMatchObject({ status: 413 });
    expect(token).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    const ordinary = createPrivateRequest('https://fictional.example.test/api', token, send);
    await expect(ordinary('fixture', new AbortController().signal, { method: 'PUT', body: bounded })).rejects.toMatchObject({ status: 413 });
    expect(token).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
  it('keeps the existing two-argument error constructor and bounds optional retry metadata', () => {
    expect(new PrivateRequestError(403, 'Denied.').retryAfterSeconds).toBeUndefined();
    expect(new PrivateRequestError(429, 'Limited.').retryAfterSeconds).toBe(60);
    expect(new PrivateRequestError(503, 'Unavailable.', 5.2).retryAfterSeconds).toBe(6);
    expect(new PrivateRequestError(429, 'Limited.', 10_000).retryAfterSeconds).toBe(3600);
    for (const invalid of [-1, NaN, Infinity]) {
      expect(new PrivateRequestError(429, 'Limited.', invalid).retryAfterSeconds).toBe(60);
      expect(new PrivateRequestError(503, 'Unavailable.', invalid).retryAfterSeconds).toBeUndefined();
    }
  });
  it.each([
    [undefined, 60], ['60', 60], ['120', 120], ['0', 0], [' 90 ', 90], ['9'.repeat(400), 3600],
    ['-1', 60], ['1.5', 60], ['tomorrow', 60], ['2026-01-01T00:02:00Z', 60],
    ['Thu, 01 Jan 2026 00:02:00 GMT', 120], ['Wed, 31 Dec 2025 23:59:00 GMT', 0],
    ['Wed, 01 Jan 2026 00:02:00 GMT', 60], ['Thu, 32 Jan 2026 00:02:00 GMT', 60],
    ['Thu, 01 Jan 2026 03:00:00 GMT', 3600],
  ] as const)('normalizes bounded Retry-After %s for a 429 response', async (header, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', {
      status: 429, headers: header === undefined ? {} : { 'Retry-After': header },
    }));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    await expect(request('events', new AbortController().signal)).rejects.toMatchObject({
      status: 429, retryAfterSeconds: expected,
    });
  });
  it('retains a service-unavailable retry minimum without inventing one for other statuses', async () => {
    const send = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{}', { status: 503, headers: { 'Retry-After': '90' } }))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }));
    const request = createPrivateRequest('https://fictional.example.test/api', () => Promise.resolve('fictional'), send);
    await expect(request('events', new AbortController().signal)).rejects.toMatchObject({ status: 503, retryAfterSeconds: 90 });
    await expect(request('events', new AbortController().signal)).rejects.toMatchObject({ status: 503, retryAfterSeconds: undefined });
  });
});
