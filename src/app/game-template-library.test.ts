import { describe, expect, it, vi } from 'vitest';
import type { GameTemplateClient } from '../client/game-templates';
import type { GameTemplateInput, SavedGameTemplate } from '../domain/game-templates';
import { createGameTemplateCache, createSharedTemplateCache } from './game-template-library';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const stamp = '2026-12-13T12:00:00.000Z';

function template(n: number, name: string): SavedGameTemplate {
  const input: GameTemplateInput = {
    name, content: { kind: 'specials', specials: [{ kind: 'birdie', units: 1 }] }, usableInQuickRounds: false,
  };
  return { id: id(n), ...input, createdAt: stamp, updatedAt: stamp, etag: id(100 + n) };
}

function fakeClient(initial: readonly SavedGameTemplate[]) {
  return {
    list: vi.fn<GameTemplateClient['list']>(() => Promise.resolve(initial)),
    create: vi.fn<GameTemplateClient['create']>((input) => Promise.resolve({ ...template(9, input.name), ...input })),
    replace: vi.fn<GameTemplateClient['replace']>((saved, input) => Promise.resolve({ ...saved, ...input })),
    remove: vi.fn<GameTemplateClient['remove']>(() => Promise.resolve()),
  } satisfies GameTemplateClient;
}

const signal = () => new AbortController().signal;

describe('game template cache', () => {
  it('reads once for every form and event, sorted by name, and keeps one library per event', async () => {
    const client = fakeClient([template(1, 'Zed'), template(2, 'alpha')]);
    const cache = createGameTemplateCache(client);
    const [first, second] = await Promise.all([cache(id(50)).load(signal()), cache(id(51)).load(signal())]);
    expect(first.map((entry) => entry.name)).toEqual(['alpha', 'Zed']);
    expect(second).toBe(first);
    expect(client.list).toHaveBeenCalledOnce();
    expect(cache(id(50))).toBe(cache(id(50)));
  });

  it('keeps the list current from acknowledged writes without reading again', async () => {
    const client = fakeClient([template(1, 'Middle')]);
    const library = createGameTemplateCache(client)(id(50));
    await library.load(signal());
    const alpha = template(0, 'Alpha');
    const input = { name: alpha.name, content: alpha.content, usableInQuickRounds: false };
    const created = await library.create(input, id(3), signal());
    expect(client.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Alpha' }), id(50), id(3),
      expect.any(AbortSignal));
    await library.remove(template(1, 'Middle'), id(4), signal());
    expect(await library.load(signal())).toEqual([created]);
    expect(client.list).toHaveBeenCalledOnce();
  });

  it('forgets a failed read so the next form retries', async () => {
    const client = fakeClient([template(1, 'Fictional')]);
    client.list.mockRejectedValueOnce(new Error('Fictional outage'));
    const library = createGameTemplateCache(client)(id(50));
    await expect(library.load(signal())).rejects.toThrow('Fictional outage');
    expect(await library.load(signal())).toHaveLength(1);
    expect(client.list).toHaveBeenCalledTimes(2);
  });
  it('reads shared Quick round templates once per page view and retries after a failure', async () => {
    const read = vi.fn((signal: AbortSignal) => {
      void signal;
      return Promise.resolve([template(1, 'Zed'), template(2, 'Alpha')]);
    });
    read.mockRejectedValueOnce(new Error('Fictional outage'));
    const load = createSharedTemplateCache(read);
    await expect(load(signal())).rejects.toThrow('Fictional outage');
    const [first, second] = await Promise.all([load(signal()), load(signal())]);
    expect(first.map((entry) => entry.name)).toEqual(['Alpha', 'Zed']);
    expect(second).toBe(first);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
