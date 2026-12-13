import type { Locator } from '@playwright/test';
import { expect, test } from './test';
import { createServer } from 'vite';

test('shared starts and explicit SO remain accessible, compact and distinct from full CH', async ({ page }, testInfo) => {
  const server = await createServer({
    configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    logLevel: 'error',
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Fictional game handicap server did not start.');
    const origin = `http://127.0.0.1:${String(address.port)}`;
    await page.route(`${origin}/__game-handicaps`, (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="game-handicaps-fixture"></div><script type="module" src="/tests/smoke/game-handicaps-fixture.tsx"></script></body></html>',
    }));
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(`${origin}/__game-handicaps`);
    await expect(page.getByRole('heading', { name: 'Round scorecard', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Game settings' });
    await expect(editor.getByRole('region', { name: 'Shared starting holes' })).toContainText('Group 1 starts at hole 10.');
    const basis = editor.getByRole('radiogroup', { name: 'Net or gross?', exact: true });
    await basis.getByRole('radio', { name: 'Full handicap', exact: true }).check();
    // Rarely used rules, like the allowance, sit in a collapsed Advanced section that opens from the keyboard.
    const advanced = editor.locator('details.game-advanced');
    await expect(advanced).not.toHaveAttribute('open');
    const summary = advanced.locator('summary');
    expect(await summary.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(advanced).toHaveAttribute('open');
    await expect(editor.getByLabel('Handicap allowance (%)')).toHaveValue('95');
    // The basis buttons are radios: an arrow key moves from Full handicap to Strokes off low.
    await basis.getByRole('radio', { name: 'Full handicap', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    const so = basis.getByRole('radio', { name: 'Strokes off low', exact: true });
    await expect(so).toBeChecked();
    await expect(so).toBeFocused();
    await expect(editor.getByLabel('Handicap allowance (%)')).toHaveCount(0);
    await expect(editor).toContainText('SO: each golfer\'s CH minus the lowest CH');
    await editor.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Stableford results', exact: true })).toContainText('SO off lowest in saved group');
    await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
    const expectations = ['CH 11, SO 8', 'CH 4, SO 1', 'CH 8, SO 5', 'CH 3, SO 0'];
    for (const [index, label] of expectations.entries()) {
      await expect(page.getByRole('article', { name: `Fictional golfer ${String(index + 1)} scorecard`, exact: true })
        .getByRole('heading')).toContainText(label);
    }
    // Hole 10 has stroke index 10, so no golfer's SO of at most 8 gives a stroke there.
    await expect(page.getByRole('img', { name: /on this hole$/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Edit Stableford', exact: true }).click();
    // A saved game that uses SO shows it chosen on the Net or gross card.
    const savedBasis = editor.getByRole('radiogroup', { name: 'Net or gross?', exact: true });
    await expect(savedBasis.getByRole('radio', { name: 'Strokes off low', exact: true })).toBeChecked();
    await savedBasis.getByRole('radio', { name: 'Full handicap', exact: true }).check();
    await editor.locator('details.game-advanced > summary').click();
    await expect(editor.getByLabel('Handicap allowance (%)')).toHaveValue('95');
    await editor.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
    await expect(page.getByLabel('Strokes off the low player: 8', { exact: true })).toHaveCount(0);
    // With 95% of full CH, only golfer 1 (CH 11) reaches stroke index 10.
    await expect(page.getByRole('article', { name: 'Fictional golfer 1 scorecard', exact: true }).getByRole('heading')
      .getByRole('img', { name: 'Receives 1 stroke on this hole', exact: true })).toHaveText('●');
    await expect(page.getByRole('img', { name: /on this hole$/ })).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  } finally {
    await server.close();
  }
});

/** Every basis button is a 44px target of the same size, inside the 320px phone width. */
async function expectEqualTargets(options: Locator, count: number) {
  const boxes = await options.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect()));
  expect(boxes).toHaveLength(count);
  const first = boxes[0];
  if (!first) throw new Error('Missing basis buttons');
  for (const box of boxes) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(box.width - first.width)).toBeLessThan(1);
    expect(Math.abs(box.height - first.height)).toBeLessThan(1);
    expect(box.right).toBeLessThanOrEqual(320);
  }
}

test('game templates, the three questions and the Advanced section fit 320px at 125% text with 44px targets', async ({ page }, testInfo) => {
  const server = await createServer({
    configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    logLevel: 'error',
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Fictional game template server did not start.');
    const origin = `http://127.0.0.1:${String(address.port)}`;
    await page.route(`${origin}/__game-templates`, (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="game-handicaps-fixture"></div><script type="module" src="/tests/smoke/game-handicaps-fixture.tsx"></script></body></html>',
    }));
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(`${origin}/__game-templates`);
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Game settings' });
    const templates = editor.getByRole('region', { name: 'Start from a template' });
    // This fixture advertises Stroke Play but not Nassau, Match Play, Wolf, Sixes, Nines or Ball Drop 3 Net.
    const common = templates.getByRole('list', { name: 'Common templates' });
    // Of the common eight only Ball Drop is open here; Stableford, Skins and Stroke Play wait behind More.
    await expect(common.getByRole('button')).toHaveCount(1);
    const more = templates.locator('details.game-templates-more');
    await expect(more).not.toHaveAttribute('open');
    await more.locator('summary').click();
    await expect(templates.getByRole('list', { name: 'More templates' }).getByRole('button')).toHaveCount(6);
    const targets = templates.locator('button, summary');
    for (const box of await targets.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect()))) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(320);
    }
    await templates.getByRole('button', { name: /^Net Skins/ }).click();
    await expect(editor.getByRole('combobox', { name: 'Game type', exact: true })).toHaveValue('skins');
    const basis = editor.getByRole('radiogroup', { name: 'Net or gross?', exact: true });
    await expect(basis.getByRole('radio', { name: 'Full handicap', exact: true })).toBeChecked();
    await expectEqualTargets(basis.locator('label'), 3);
    // Ball Drop keeps its team format on the Golfers card, and a net format offers only the net choices.
    await common.getByRole('button', { name: /^Ball Drop/ }).click();
    const golfers = editor.getByRole('region', { name: 'Golfers', exact: true });
    await expect(golfers.getByRole('combobox', { name: 'Game format', exact: true })).toHaveValue('ball-drop-net-gross');
    await expect(basis.getByRole('radio')).toHaveCount(2);
    await expect(basis.getByRole('radio', { name: 'Full handicap', exact: true })).toBeChecked();
    await expectEqualTargets(basis.locator('label'), 2);
    // Compare against the fixed phone width: mobile projects widen the layout viewport to fit overflow.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  } finally {
    await server.close();
  }
});
