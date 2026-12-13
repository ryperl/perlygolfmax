import { createServer } from 'vite';
import { expect, test } from './test';
import { contrastRatio } from './contrast';

// The fixture lists one fictional event; remembering a place in it shows the resume card on Events.
const rememberedPlace = JSON.stringify({ version: 1, eventId: '00000000-0000-4000-8000-000000000050',
  roundId: '00000000-0000-4000-8000-000000000070', groupNumber: 1, holeNumber: 2, view: 'cards' });

/** Every rgb() colour in a computed gradient, which for the resume card is its two end stops. */
function gradientStops(backgroundImage: string): readonly string[] {
  return backgroundImage.match(/rgba?\([^)]*\)/g) ?? [];
}

for (const theme of ['light', 'dark']) {
  test(`resume card actions keep readable text and visible pill edges in ${theme}`, async ({ page }, testInfo) => {
    const server = await createServer({ configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
      server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
      optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime',
        'react/jsx-dev-runtime'] }, logLevel: 'error' });
    try {
      await server.listen();
      const address = server.httpServer?.address();
      if (!address || typeof address === 'string') throw new Error('Fictional resume card server unavailable');
      const origin = `http://127.0.0.1:${String(address.port)}`;
      await page.route(`${origin}/__resume`, (route) => route.fulfill({ contentType: 'text/html',
        body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport"
          content="width=device-width, initial-scale=1"></head><body><div id="quick-round-fixture"></div>
          <script type="module" src="/tests/smoke/quick-round-fixture.tsx"></script></body></html>` }));
      await page.addInitScript((value) => {
        localStorage.setItem('perly-golf-max:last-score-location:v1', value);
      }, rememberedPlace);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${origin}/__resume#events?choose=1`);
      const card = page.getByRole('region', { name: 'Fictional Quick round' });
      const primary = card.getByRole('link', { name: 'Score hole 2', exact: true });
      await expect(primary).toBeVisible();

      const cardStops = gradientStops(await card.evaluate((element) => getComputedStyle(element).backgroundImage));
      expect(cardStops).toHaveLength(2);
      const action = await primary.evaluate((element) => ({
        text: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor }));
      expect(contrastRatio(action.text, action.background)).toBeGreaterThanOrEqual(4.5);
      for (const stop of cardStops) expect(contrastRatio(action.background, stop)).toBeGreaterThanOrEqual(3);

      for (const name of ['Leaderboard', 'Games', 'Cards']) {
        const link = card.getByRole('link', { name, exact: true });
        const box = await link.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        const edge = await link.evaluate((element) => getComputedStyle(element).borderTopColor);
        // WCAG 1.4.11: a control's edge needs 3:1 against what surrounds it, at both ends of the gradient.
        for (const stop of cardStops) expect(contrastRatio(edge, stop)).toBeGreaterThanOrEqual(3);
      }
      await card.getByRole('link', { name: 'Games', exact: true }).focus();
      await expect(card.getByRole('link', { name: 'Games', exact: true })).toHaveCSS('outline-style', 'solid');
    } finally { await server.close(); }
  });
}
