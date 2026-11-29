// @vitest-environment node
import { app, HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import { createCatalogClient } from '../client/catalog';
import { SessionExpiredError } from '../client/events';
import { registerPlayerRemoval } from '../../api/src/catalog/player-removal-handlers';
import { TablePlayerRemoval } from '../../api/src/catalog/player-removal';
import { memoryTable, identifier } from '../../api/test/catalog-fixtures';
import { ApiError } from '../../api/src/errors';

const player = {
  id: identifier(3), displayName: 'Fictional Duplicate', createdAt: '2026-01-01T00:00:00Z', currentIndex: null,
  etag: 'fictional-v1', archivedAt: '2026-01-02T00:00:00Z',
};

describe('player removal client and actual HTTP registrations', () => {
  it('reaches authentication on every route under Azure Functions reserved-prefix rules', async () => {
    const table = memoryTable();
    const verify = vi.fn().mockRejectedValue(new ApiError(401, 'AUTHENTICATION_REQUIRED'));
    const api = { verify, limiter: { check: vi.fn() }, canManageCatalog: () => false,
      playerRemoval: new TablePlayerRemoval(table.table, () => false) };
    const registered = vi.spyOn(app, 'http').mockImplementation(() => undefined);
    try {
      registerPlayerRemoval(() => api);
      const routes = registered.mock.calls.map(([, options]) => options);
      expect(routes).toHaveLength(3);
      const context = new InvocationContext({ logHandler: () => undefined });
      const send = vi.fn<typeof fetch>().mockImplementation(async (target, options) => {
        const url = new URL(typeof target === 'string' ? target : target instanceof URL ? target.href : target.url);
        const path = url.pathname.slice('/api/'.length);
        const method = options?.method ?? 'GET';
        const binding = routes.find((route) => route.route?.replace('{playerId}', player.id) === path
          && route.methods?.some((candidate) => candidate === method));
        // ScriptHost.ValidateHttpFunction rejects these prefixes, not just exact path segments.
        if (!binding?.route || /^(admin|runtime)/i.test(binding.route.replace(/^\/+/, ''))) {
          return new Response(null, { status: 404 });
        }
        const result = await binding.handler(new HttpRequest({ method, url: url.href,
          params: { playerId: player.id }, headers: Object.fromEntries(new Headers(options?.headers).entries()),
          ...(typeof options?.body === 'string' ? { body: { string: options.body } } : {}) }), context);
        return new Response(null, { status: result.status ?? 200 });
      });
      const client = createCatalogClient('https://fictional.example/api', () => Promise.resolve('fictional-token'), send);
      const signal = new AbortController().signal;
      for (const request of [
        () => client.archivePlayer(player, identifier(980), signal),
        () => client.restorePlayer(player, identifier(981), signal),
        () => client.deletePlayer(player, player.displayName, identifier(982), signal),
      ]) await expect(request()).rejects.toBeInstanceOf(SessionExpiredError);
      expect(verify).toHaveBeenCalledTimes(3);
      expect(api.limiter.check).not.toHaveBeenCalled();
      expect(table.submit).not.toHaveBeenCalled();
    } finally { registered.mockRestore(); }
  });
});
