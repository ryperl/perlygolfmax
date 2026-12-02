import { expect, test } from './test';
import { createServer } from 'vite';

test('a scored Churchie approach order can change on a narrow phone screen, keeping the first-hole order as history', async ({ page }, testInfo) => {
  const server = await createServer({
    configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    logLevel: 'error',
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Fictional rotation order server did not start.');
    const origin = `http://127.0.0.1:${String(address.port)}`;
    await page.route(`${origin}/__rotation-order`, (route) => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body><div id="rotation-order-fixture"></div><script type="module" src="/tests/smoke/rotation-order-fixture.tsx"></script></body></html>`,
    }));
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(`${origin}/__rotation-order`);
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });

    const before = JSON.parse(await page.getByTestId('churchie-order').innerText()) as unknown;
    if (!Array.isArray(before) || before.length !== 4) throw new Error('Missing fictional Churchie order.');
    const [first, second, third, fourth] = before.map(String);
    await page.getByRole('button', { name: 'Edit Churchie', exact: true }).click();
    const order = page.getByRole('group', { name: 'Churchie order', exact: true });
    await expect(order.getByRole('combobox', { name: 'Closest approach', exact: true })).toHaveValue(first ?? '');
    await order.getByRole('combobox', { name: 'Second closest approach', exact: true }).selectOption(third ?? '');
    await expect(order.getByRole('combobox', { name: 'Third closest approach', exact: true })).toHaveValue(second ?? '');
    for (const control of await order.getByRole('combobox').all()) {
      expect(await control.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
    await expect(page.getByTestId('churchie-order')).toHaveText(JSON.stringify([first, third, second, fourth]));
    await expect(page.getByTestId('churchie-history')).toHaveText(JSON.stringify([[first, second, third, fourth]]));
    await page.screenshot({ path: testInfo.outputPath('churchie-order-after-scoring.png'), fullPage: true });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await server.close();
  }
});
