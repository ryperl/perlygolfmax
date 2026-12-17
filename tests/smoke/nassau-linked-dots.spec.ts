import { expect, test } from './test';
import { createServer } from 'vite';
import { clearSpecials } from './specials-support';

test('Dots can be linked to a 2 vs 2 Nassau, scored, and settle on its own line on a narrow phone screen',
  async ({ page }, testInfo) => {
    const server = await createServer({
      configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
      server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
      optimizeDeps: { noDiscovery: true,
        include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
      logLevel: 'error',
    });
    try {
      await server.listen();
      const address = server.httpServer?.address();
      if (!address || typeof address === 'string') throw new Error('Fictional Nassau + Dots server did not start.');
      const origin = `http://127.0.0.1:${String(address.port)}`;
      await page.route(`${origin}/__nassau-linked-dots`, (route) => route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
          <body><div id="nassau-linked-dots-fixture"></div>
          <script type="module" src="/tests/smoke/nassau-linked-dots-fixture.tsx"></script></body></html>`,
      }));
      await page.setViewportSize({ width: 320, height: 844 });
      await page.goto(`${origin}/__nassau-linked-dots`);
      await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });

      // Set up: Dots for the foursome, linked to its Nassau, at a set price of $1 a dot with Sandy.
      await page.getByRole('button', { name: 'Add game', exact: true }).click();
      const editor = page.getByRole('form', { name: 'Game settings' });
      await editor.getByLabel('Game type').selectOption('dots');
      await editor.getByLabel('Dots playing group').selectOption('1');
      await clearSpecials(editor);
      await editor.getByRole('radio', { name: 'Link to a game', exact: true }).check();
      await editor.getByLabel('Linked game').selectOption({ label: 'Fictional Nassau' });
      await expect(editor.getByRole('radio', { name: '50% of the front stake', exact: true })).toBeChecked();
      await expect(editor.getByText('$2.50 a dot', { exact: true })).toBeVisible();
      await editor.getByRole('radio', { name: 'Set price', exact: true }).check();
      const price = editor.getByLabel('$ per dot', { exact: true });
      await price.fill('1');
      await expect(editor.getByText('$1.00 a dot', { exact: true })).toBeVisible();
      // Partners share dots in 2 vs 2, so Assassin stays available.
      await expect(editor.getByRole('checkbox', { name: /^Assassin/u })).toBeEnabled();
      await editor.getByRole('checkbox', { name: 'Sandy', exact: true }).check();
      for (const control of await editor.getByRole('combobox').all()) {
        expect(await control.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
      }
      await editor.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();

      // Score: golfer 3 makes a Sandy on hole 2, entered under their score, and the hole is saved.
      const entry = page.getByRole('region', { name: 'Hole 2 score entry', exact: true });
      await entry.getByRole('button', { name: /^Dots for Fictional golfer 3/u }).click();
      await entry.getByRole('button', { name: 'Increase Sandy for Fictional golfer 3', exact: true }).click();
      await entry.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(entry.getByRole('button', { name: /^Dots for Fictional golfer 3/u })).toContainText('unsaved');
      await entry.getByRole('button', { name: 'Save hole', exact: true }).click();

      // Team dots: golfers 3 and 4 share the Sandy, 1 dot each against 0 for golfers 1 and 2 (N = 4, total 2).
      // Each of golfers 3 and 4 is due (4 x 1 - 2) x $1.00 = $2.00; golfers 1 and 2 owe $2.00 each.
      const games = page.getByRole('region', { name: 'Round games', exact: true });
      const settlement = games.getByRole('region', { name: /Dots internal settlement/u });
      await expect(settlement).toContainText('$1.00 a dot · Separate from the Nassau bets');
      await expect(settlement).toContainText('+$2.00');
      await expect(settlement).toContainText('−$2.00');

      // Nothing spills sideways on a 320px phone.
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally {
      await server.close();
    }
  });
