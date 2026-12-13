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
    await editor.getByRole('combobox', { name: 'Score basis', exact: true }).selectOption('net');
    // Rarely used rules sit in a collapsed Advanced section that opens from the keyboard.
    const advanced = editor.locator('details.game-advanced');
    await expect(advanced).not.toHaveAttribute('open');
    const summary = advanced.locator('summary');
    expect(await summary.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(advanced).toHaveAttribute('open');
    const rule = editor.getByRole('combobox', { name: 'Net handicap rule', exact: true });
    await expect(rule).toHaveValue('full-course-v1');
    expect(await rule.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await rule.selectOption('group-low-v1');
    await rule.focus();
    await expect(rule).toBeFocused();
    await expect(editor.getByLabel('Handicap allowance (%)')).toHaveCount(0);
    await expect(editor).toContainText('SO = full captured CH minus the lowest CH');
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
    // A saved game that uses SO opens with Advanced expanded and names it.
    await expect(editor.locator('details.game-advanced')).toHaveAttribute('open');
    await expect(editor.getByText('In use: SO handicap', { exact: true })).toBeVisible();
    await editor.getByRole('combobox', { name: 'Net handicap rule', exact: true }).selectOption('full-course-v1');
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

test('game templates and the Advanced section fit 320px at 125% text with 44px targets', async ({ page }, testInfo) => {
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
    await expect(common.getByRole('button')).toHaveCount(6);
    const more = templates.locator('details.game-templates-more');
    await expect(more).not.toHaveAttribute('open');
    await more.locator('summary').click();
    await expect(templates.getByRole('list', { name: 'More templates' }).getByRole('button')).toHaveCount(1);
    const targets = templates.locator('button, summary');
    for (const box of await targets.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect()))) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(320);
    }
    await templates.getByRole('button', { name: /^Net Skins/ }).click();
    await expect(editor.getByRole('combobox', { name: 'Game type', exact: true })).toHaveValue('skins');
    await expect(editor.getByRole('combobox', { name: 'Score basis', exact: true })).toHaveValue('net');
    await editor.locator('details.game-advanced > summary').click();
    await expect(editor.getByRole('combobox', { name: 'Net handicap rule', exact: true })).toBeVisible();
    // Ball Drop keeps its team format up front and its SO choice under Advanced (book of work item 34).
    await common.getByRole('button', { name: /^Ball Drop/ }).click();
    await expect(editor.getByRole('combobox', { name: 'Game format', exact: true })).toHaveValue('ball-drop-net-gross');
    // Advanced stays as the scorer left it (open from the Skins step), so the rule is already visible.
    await expect(editor.locator('details.game-advanced')).toHaveAttribute('open');
    await expect(editor.getByRole('combobox', { name: 'Net handicap rule', exact: true })).toHaveValue('full-course-v1');
    // Compare against the fixed phone width: mobile projects widen the layout viewport to fit overflow.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  } finally {
    await server.close();
  }
});
