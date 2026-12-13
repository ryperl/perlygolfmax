import { createServer } from 'vite';
import type { Page } from '@playwright/test';
import { expect, test } from './test';

/** Optional: a folder for before-and-after phone screenshots, light and dark. */
const shotDirectory = process.env.GAME_TEMPLATE_SHOTS;

async function openFixture(page: Page, origin: string, theme: 'light' | 'dark', library: boolean) {
  const query = new URLSearchParams({ clawpilotTheme: theme, library: library ? '1' : '0' });
  await page.goto(`${origin}/__game-templates-fixture?${query.toString()}`);
  await expect(page.getByRole('region', { name: 'Start from a template' })).toBeVisible();
}

async function fitsWidth(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

test('saved templates sit above the built-ins and their controls fit a phone in light and dark', async ({ page }, testInfo) => {
  const server = await createServer({
    configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime',
      'react/jsx-dev-runtime'] },
    logLevel: 'error',
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Fictional templates server did not start.');
    const origin = `http://127.0.0.1:${String(address.port)}`;
    await page.route(`${origin}/__game-templates-fixture*`, (route) => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
        <script>(() => {
          const theme = new URLSearchParams(window.location.search).get("clawpilotTheme") || "light";
          document.documentElement.setAttribute("data-theme", theme);
        })();</script></head><body><div id="game-templates-fixture"></div>
        <script type="module" src="/tests/smoke/game-templates-fixture.tsx"></script></body></html>`,
    }));
    await page.setViewportSize({ width: 390, height: 844 });
    for (const theme of ['light', 'dark'] as const) {
      if (shotDirectory) {
        await openFixture(page, origin, theme, false);
        await page.screenshot({ path: `${shotDirectory}/before-${theme}.png`, fullPage: true });
      }
      await openFixture(page, origin, theme, true);
      const yours = page.getByRole('list', { name: 'Your templates' });
      await expect(yours.getByRole('button', { name: /Fictional Sunday Skins/ })).toBeVisible();
      const firstList = page.getByRole('region', { name: 'Start from a template' }).getByRole('list').first();
      await expect(firstList).toHaveAccessibleName('Your templates');
      await page.getByText('Save as template').click();
      await page.getByText('Manage your templates').click();
      await expect(page.getByLabel('Template name')).toBeVisible();
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await fitsWidth(page)).toBe(true);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      if (shotDirectory) await page.screenshot({ path: `${shotDirectory}/after-${theme}.png`, fullPage: true });
      await yours.getByRole('button', { name: /Fictional Sunday Skins/ }).click();
      await expect(page.getByLabel('Game name')).toHaveValue('Fictional Sunday Skins');
    }
  } finally {
    await server.close();
  }
});
