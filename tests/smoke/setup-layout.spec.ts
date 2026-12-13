import { expect, test } from './test';
import { createServer } from 'vite';

test('real setup controls preserve drafts and fit narrow, enlarged and dark layouts', async ({ page }, testInfo) => {
  const server = await createServer({
    configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    logLevel: 'error',
  });
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Fictional setup server did not start.');
    const origin = `http://127.0.0.1:${String(address.port)}`;
    await page.route(`${origin}/__setup-fixture`, (route) => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
        <script>(() => {
          const param = new URLSearchParams(window.location.search).get("clawpilotTheme");
          const theme = param || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
          document.documentElement.setAttribute("data-theme", theme);
        })();</script></head><body><div id="setup-fixture"></div>
        <script type="module" src="/tests/smoke/setup-fixture.tsx"></script></body></html>`,
    }));
    const errors: string[] = [];
    page.on('pageerror', (error) => { errors.push(error.message); });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${origin}/__setup-fixture`);
    const first = page.getByRole('textbox', { name: 'Round 1 name', exact: true });
    await expect(first).toBeEnabled();
    // Event details and the selected round share the first setup step.
    await expect(page.getByRole('textbox', { name: 'Workspace name' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Setup steps' })).toBeVisible();
    await expect(page.getByText(/^Matches saved setup\./)).toBeVisible();
    await first.fill('Fictional first-round draft');
    await page.getByLabel('Event start date (optional)', { exact: true }).fill('2026-01-01');
    await page.getByLabel('Event end date (optional)', { exact: true }).fill('2026-01-05');
    const firstTime = page.getByLabel('Round 1 tee time', { exact: true });
    await firstTime.fill('08:30');
    const picker = page.getByRole('combobox', { name: 'Selected round' });
    await picker.selectOption({ label: 'Round 2: Fictional round 2 — Saved' });
    await expect(first).not.toBeVisible();
    const second = page.getByRole('textbox', { name: 'Round 2 name', exact: true });
    await second.fill('Fictional second-round draft');
    await picker.selectOption({ label: 'Round 1: Fictional first-round draft — Unsaved changes' });
    await expect(first).toHaveValue('Fictional first-round draft');
    await expect(firstTime).toHaveValue('08:30');
    await page.getByRole('combobox', { name: 'Round 1 holes', exact: true }).selectOption('back');
    await expect(page.getByLabel('Round 1 Group 1 starting hole')).toHaveValue('10');
    await expect(page.getByLabel('Round 1 Group 1 starting hole').locator('option')).toHaveCount(9);
    const save = page.getByRole('button', { name: 'Save event workspace' });
    await save.click();
    await expect(page.getByRole('status')).toContainText('Event workspace saved.');
    await expect(page.getByText(/^Matches saved setup\./)).toBeVisible();
    await expect(page.getByLabel('Event end date (optional)', { exact: true })).toHaveValue('2026-01-05');
    await picker.selectOption({ label: 'Round 1: Fictional first-round draft — Saved' });
    await expect(firstTime).toHaveValue('08:30');
    await expect(page.getByRole('combobox', { name: 'Round 1 holes', exact: true })).toHaveValue('back');
    await expect(page.getByLabel('Round 1 Group 1 starting hole').locator('option')).toHaveCount(9);
    await picker.selectOption({ label: 'Round 2: Fictional second-round draft — Saved' });
    await expect(second).toHaveValue('Fictional second-round draft');
    await page.getByRole('button', { name: /^2\. Players/ }).click();
    const search = page.getByRole('searchbox', { name: 'Find players' });
    await search.fill('no matching fictional player');
    const chosen = page.getByRole('list', { name: 'In this event' });
    await expect(chosen.getByRole('button', { name: /^Remove / })).toHaveCount(4);
    await search.press('Enter');
    await expect(page.getByText(/^Matches saved setup\./)).toBeVisible();
    await search.clear();
    // Remove and add are one tap each, and every Players step control is a comfortable phone target.
    const add = page.getByRole('button', { name: 'Add Fictional Player 5, HI unknown', exact: true });
    for (const control of [chosen.getByRole('button', { name: 'Remove Fictional Player 1' }), add,
      page.getByRole('button', { name: 'Same as last event' }), page.getByRole('button', { name: '+ New golfer' })]) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole('button', { name: 'Same as last event' }).click();
    await expect(page.getByText('Everyone from Fictional Spring Trip is already in this event.')).toBeVisible();
    // A long name, even one with no spaces, must stay inside a 320px screen at enlarged text. The
    // pill's name text is swapped in place, so the roster and its groups stay unchanged for later checks.
    await page.setViewportSize({ width: 320, height: 844 });
    const pillFits = await page.evaluate(() => {
      document.documentElement.style.fontSize = '125%';
      const name = document.querySelector('.setup-add-list .setup-add-name')?.firstChild;
      const pill = name?.parentElement?.closest('button');
      if (!name || !pill) return false;
      const original = name.nodeValue;
      name.nodeValue = 'FictionalPlayerWithAnUnbrokenDisplayNameForNarrowScreens';
      const fits = pill.getBoundingClientRect().right <= window.innerWidth
        && document.documentElement.scrollWidth <= window.innerWidth;
      name.nodeValue = original;
      document.documentElement.style.fontSize = '';
      return fits;
    });
    expect(pillFits).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await add.click();
    await expect(chosen.getByRole('button', { name: 'Remove Fictional Player 5' })).toBeVisible();
    await page.getByRole('button', { name: 'Next: Groups' }).click();
    const fifthGroup = page.getByRole('combobox', { name: 'Fictional Player 5 — round 2 group', exact: true });
    await expect(fifthGroup.getByRole('option', { name: 'Group 1 (4/4, full)', exact: true })).toHaveJSProperty('disabled', true);
    const firstGroup = page.getByRole('combobox', { name: 'Fictional Player 1 — round 2 group', exact: true });
    await expect(firstGroup.getByRole('option', { name: 'Group 1 (4/4, full)', exact: true })).toHaveJSProperty('disabled', false);
    await fifthGroup.focus();
    await expect(fifthGroup).toBeFocused();
    await fifthGroup.selectOption('1');
    await expect(fifthGroup).toHaveValue('');
    await expect(page.getByRole('alert')).toContainText('Group 1 is full.');
    await firstGroup.selectOption('2');
    await expect(fifthGroup.getByRole('option', { name: 'Group 1 (3/4)', exact: true })).toHaveJSProperty('disabled', false);
    await fifthGroup.selectOption('1');
    await expect(fifthGroup).toHaveValue('1');
    await expect(firstGroup).toHaveValue('2');
    await expect(firstGroup.getByRole('option', { name: 'Group 1 (4/4, full)', exact: true })).toHaveJSProperty('disabled', true);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
    await page.getByRole('button', { name: /^1\. Event/ }).click();
    await page.getByRole('heading', { name: 'Configure event setup' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `.azure/setup-cleanup-${testInfo.project.name}.png` });
    await page.getByRole('button', { name: 'Add Round' }).click();
    await expect(page.getByRole('textbox', { name: 'Round 3 name', exact: true })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Unsaved changes across this event');
    await expect(save).toBeDisabled();
    await picker.selectOption({ label: 'Round 1: Fictional first-round draft — Saved' });
    await expect(page.getByRole('complementary', { name: 'Setup needs attention' })).toContainText('Round 3: enter a round name.');
    await expect(save).toBeDisabled();
    expect(errors).toEqual([]);
  } finally {
    await server.close();
  }
});
