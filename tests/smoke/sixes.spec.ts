import { expect, test } from './test';
import { createServer } from 'vite';

test('3s can be set up, scored, ranked and settled on a narrow phone screen', async ({ page }, testInfo) => {
  const server = await createServer({
    configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    logLevel: 'error',
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Fictional Sixes server did not start.');
    const origin = `http://127.0.0.1:${String(address.port)}`;
    await page.route(`${origin}/__sixes`, (route) => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body><div id="sixes-fixture"></div><script type="module" src="/tests/smoke/sixes-fixture.tsx"></script></body></html>`,
    }));
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(`${origin}/__sixes`);
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });

    // Set up: 3s with High/Low Sweep, gross, $0.25 a point.
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Game settings' });
    await expect(editor.getByLabel('Game type').getByRole('option', { name: 'Sixes · High/Low, partners every 6' })).toBeAttached();
    await editor.getByLabel('Game type').selectOption('sixes-3');
    await expect(editor.getByLabel('Game name')).toHaveValue('3s');
    const setup = editor.getByRole('region', { name: '3s setup' });
    // Only the foursome (group 1) can play 3s; the threesome is not offered.
    await expect(setup.getByLabel('Saved foursome')).toHaveValue('1');
    await expect(setup.getByLabel('Saved foursome').getByRole('option')).toHaveText(['Choose a saved foursome', 'Group 1']);
    await setup.getByLabel('High/Low Sweep').check();
    await editor.getByRole('region', { name: 'Stake', exact: true }).getByLabel('Stake per point ($)').fill('.25');
    for (const control of await editor.getByRole('combobox').all()) {
      expect(await control.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    }
    await editor.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();

    // Results: golfers shoot 3, 5, 4, 6 every hole with order 1-2-3-4, so 42 / 24 / 24 / 6 points.
    await page.getByText('3s · Game standings', { exact: true }).click();
    const results = page.getByRole('region', { name: '3s results', exact: true });
    await expect(results).toContainText('Partners change every 3 played holes');
    const rows = results.getByRole('table').locator('tbody tr');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toContainText('42');
    await expect(rows.nth(3)).toContainText('6');

    // Money in points, not dots: (4 x 42 - 96) x $0.25 = $18.00 due.
    const settlement = page.getByRole('region', { name: /internal settlement/ });
    await expect(settlement).toContainText('42 points');
    await expect(settlement).toContainText('Due $18.00');
    await expect(settlement).toContainText('Owes $18.00');
    await expect(settlement).not.toContainText('dots');

    // Leaderboard ranks by points, highest first, for the foursome only.
    const board = page.getByRole('region', { name: 'Round leaderboard', exact: true });
    await expect(board.getByRole('list', { name: 'Standings', exact: true }).getByRole('listitem')).toHaveCount(4);
    await expect(board.getByRole('list', { name: 'Standings', exact: true }).getByRole('listitem').first()).toContainText('42');

    // After scoring, the P1-P4 order can still change; the next edit starts from the new order.
    await page.getByRole('button', { name: 'Edit 3s', exact: true }).click();
    const order = page.getByRole('group', { name: 'Sixes order', exact: true });
    const first = order.getByRole('combobox', { name: 'First in tee flip', exact: true });
    const second = order.getByRole('combobox', { name: 'Second in tee flip', exact: true });
    const golferTwo = await second.inputValue();
    await first.selectOption(golferTwo);
    await expect(second).not.toHaveValue(golferTwo);
    await expect(page.getByText(/every played hole is scored with the new teams/)).toBeVisible();
    await page.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Edit 3s', exact: true }).click();
    await expect(order.getByRole('combobox', { name: 'First in tee flip', exact: true })).toHaveValue(golferTwo);
    await page.screenshot({ path: testInfo.outputPath('sixes-order-after-scoring.png'), fullPage: true });

    // Nothing spills sideways on a 320px phone.
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await server.close();
  }
});
