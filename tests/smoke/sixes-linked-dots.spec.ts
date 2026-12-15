import { expect, test } from './test';
import { createServer } from 'vite';
import { clearSpecials } from './specials-support';

test('Dots can be linked to 3s through the form and settle once with it on a narrow phone screen', async ({ page }, testInfo) => {
  const server = await createServer({
    configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    logLevel: 'error',
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Fictional 3s + Dots server did not start.');
    const origin = `http://127.0.0.1:${String(address.port)}`;
    await page.route(`${origin}/__sixes-linked-dots`, (route) => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body><div id="sixes-linked-dots-fixture"></div>
        <script type="module" src="/tests/smoke/sixes-linked-dots-fixture.tsx"></script></body></html>`,
    }));
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(`${origin}/__sixes-linked-dots`);
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });

    // Set up: Dots for the foursome, linked to the saved 3s game, with Sandy and Assassin.
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Game settings' });
    await editor.getByLabel('Game type').selectOption('dots');
    await editor.getByLabel('Dots playing group').selectOption('1');
    await clearSpecials(editor);
    await editor.getByRole('radio', { name: 'Link to a game', exact: true }).check();
    await editor.getByLabel('Linked game').selectOption({ label: '3s' });
    await expect(editor.getByText('3s: current partners from the saved order · $0.50 per point difference')).toBeVisible();
    await expect(editor.getByLabel('$ per dot difference')).toHaveCount(0);
    // Partners share specials, so Assassin stays available.
    await expect(editor.getByRole('checkbox', { name: /^Assassin/u })).toBeEnabled();
    await editor.getByRole('checkbox', { name: 'Sandy', exact: true }).check();
    for (const control of await editor.getByRole('combobox').all()) {
      expect(await control.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    }
    await editor.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();

    // 3s points: golfer 1 30, golfer 2 18, golfer 3 18, golfer 4 6. Golfer 2's Sandy is shared with
    // partner golfer 1: totals 31, 19, 18, 6 = 74. Golfer 2 is due (4 x 19 - 74) x $0.50 = $1.00.
    const games = page.getByRole('region', { name: 'Round games', exact: true });
    const settlement = games.getByRole('region', { name: 'Group 1 3s + Dots internal settlement' });
    await expect(settlement).toContainText('3s 30 + Dots 1');
    await expect(settlement).toContainText('3s 18 + Dots 1');
    await expect(settlement).toContainText('+$25.00');
    await expect(settlement).toContainText('+$1.00');
    await expect(settlement).toContainText('−$25.00');
    await expect(games.getByRole('region', { name: /internal settlement/u })).toHaveCount(1);

    // The leaderboard opens on the combined standings.
    const board = page.getByRole('region', { name: 'Round leaderboard', exact: true });
    await expect(board.getByLabel('Leaderboard game')).toHaveValue(/^combined:/u);
    const combined = board.getByRole('list', { name: 'Combined standings', exact: true }).getByRole('listitem');
    await expect(combined).toHaveCount(4);
    await expect(combined.first()).toContainText('31 points');

    // Nothing spills sideways on a 320px phone.
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await server.close();
  }
});
