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
    // Groups board, round 2: tap a golfer, then a group. The added fifth golfer waits outside the full foursome.
    const waiting = page.getByRole('region', { name: 'Round 2 golfers not in a group' });
    await expect(waiting.getByRole('heading', { name: 'Not in a group · 1' })).toBeVisible();
    const fifth = page.getByRole('button', { name: 'Fictional Player 5', exact: true });
    // Keyboard only: Enter picks the golfer, and Enter on a place button moves them.
    await fifth.focus();
    await page.keyboard.press('Enter');
    await expect(fifth).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Place Fictional Player 5 in Group 1' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Place Fictional Player 5 in new Group 2' }).focus();
    await page.keyboard.press('Enter');
    await expect(fifth).toBeFocused();
    const groupTwo = page.getByRole('region', { name: 'Group 2', exact: true });
    await expect(groupTwo).toContainText('1 of 4');
    await page.getByRole('button', { name: 'Fictional Player 1', exact: true }).click();
    const placeFirst = page.getByRole('button', { name: 'Place Fictional Player 1 in Group 2' });
    for (const control of [fifth, placeFirst, page.getByRole('button', { name: 'Fill in order' }),
      page.getByRole('button', { name: 'Shuffle' }), page.getByRole('button', { name: 'Copy from round 1' })]) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await placeFirst.click();
    await expect(groupTwo).toContainText('2 of 4');
    await expect(page.getByRole('region', { name: 'Group 1', exact: true })).toContainText('3 of 4');
    // A random source that keeps every golfer in place deals 3 and 2 in roster order, which differs from this board,
    // so the shuffle always changes it and offers Undo. The browser's own random source comes back right after.
    const random = await page.evaluateHandle(() => {
      const original = Math.random;
      Math.random = () => 0.999;
      return original;
    });
    await page.getByRole('button', { name: 'Shuffle' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Shuffled 5 golfers into 2 groups.' })).toBeVisible();
    await random.evaluate((original) => { Math.random = original; });
    await page.getByRole('button', { name: 'Undo shuffle' }).click();
    await expect(groupTwo).toContainText('2 of 4');
    // Round 1's saved foursome comes across; the fifth golfer, not placed in round 1, waits here too.
    await page.getByRole('button', { name: 'Copy from round 1' }).click();
    await expect(page.getByRole('region', { name: 'Group 1', exact: true })).toContainText('4 of 4');
    await expect(waiting.getByRole('heading', { name: 'Not in a group · 1' })).toBeVisible();
    await page.getByRole('button', { name: 'Fill in order' }).click();
    await expect(groupTwo).toContainText('1 of 4');
    // A long unbroken name, with a golfer picked so every board part shows, stays inside 320px at enlarged text.
    await fifth.click();
    await page.setViewportSize({ width: 320, height: 844 });
    // Compared with the fixed 320px: a mobile layout viewport widens to fit overflowing content, so innerWidth can't.
    const boardFits = await page.evaluate((narrow) => {
      document.documentElement.style.fontSize = '125%';
      // Other rounds' boards stay mounted but hidden; measure the one on screen.
      const label = Array.from(document.querySelectorAll<HTMLElement>('.group-card .group-golfer-name'))
        .find((element) => element.offsetParent !== null);
      const name = label?.firstChild;
      if (!label || !name) return false;
      // The status line names a moved golfer in full, so it gets the long name too.
      const status = Array.from(document.querySelectorAll<HTMLElement>('.group-board-status'))
        .find((element) => element.closest('[hidden]') === null);
      if (!status) return false;
      const long = 'FictionalPlayerWithAnUnbrokenDisplayNameForNarrowScreens';
      const original = name.nodeValue;
      const originalStatus = status.textContent;
      name.nodeValue = long;
      status.textContent = `${long} is in Group 2.`;
      const fits = label.getBoundingClientRect().right <= narrow && status.getBoundingClientRect().right <= narrow
        && document.documentElement.scrollWidth <= narrow;
      name.nodeValue = original;
      status.textContent = originalStatus;
      document.documentElement.style.fontSize = '';
      return fits;
    }, 320);
    expect(boardFits).toBe(true);
    await fifth.click();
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

test('the Games step opens the round\'s games and fits 320px at enlarged text in light and dark', async ({ page }, testInfo) => {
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
      body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body><div id="setup-fixture"></div><script type="module" src="/tests/smoke/setup-fixture.tsx"></script></body></html>`,
    }));
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(`${origin}/__setup-fixture`);
    await expect(page.getByRole('textbox', { name: 'Round 1 name', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Next: Players' }).click();
    await page.getByRole('button', { name: 'Next: Groups' }).click();
    await page.getByRole('button', { name: 'Next: Games' }).click();
    await expect(page.getByRole('heading', { name: 'Games', exact: true })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Add game', exact: true })).toBeVisible();
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => {
        document.documentElement.setAttribute('data-theme', value);
        document.documentElement.style.fontSize = '125%';
      }, theme);
      // Compared with the fixed 320px: a mobile layout viewport widens to fit overflowing content.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= 320)).toBe(true);
      for (const step of await page.locator('.setup-steps button').all()) {
        expect((await step.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
    }
  } finally {
    await server.close();
  }
});

test('Paste a list previews golfers and fits 320px at enlarged text in light and dark', async ({ page }, testInfo) => {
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
      body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body><div id="setup-fixture"></div><script type="module" src="/tests/smoke/setup-fixture.tsx"></script></body></html>`,
    }));
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(`${origin}/__setup-fixture`);
    await expect(page.getByRole('textbox', { name: 'Round 1 name', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Next: Players' }).click();
    await page.getByRole('button', { name: 'Paste a list' }).click();
    await page.getByLabel('One golfer per line').fill([
      'Fictional Player 5',
      'Fictional Newcomer, 9.9',
      'FictionalGolferWithAnUnbrokenDisplayNameForNarrowScreens NH',
      'Fictional Play 5, 12.0',
      'Fictional Unknown',
    ].join('\n'));
    await page.getByRole('button', { name: 'Check list' }).click();
    await expect(page.getByRole('heading', { name: 'Check the list' })).toBeFocused();
    await expect(page.getByRole('region', { name: 'Not added' })).toContainText('No saved golfer is named');
    // A close name waits for a choice; leaving it out is the default.
    const close = page.getByRole('group', { name: 'Line 4: Fictional Play 5' });
    await expect(close.getByRole('radio', { name: 'Leave out' })).toBeChecked();
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => {
        document.documentElement.setAttribute('data-theme', value);
        document.documentElement.style.fontSize = '125%';
      }, theme);
      // Compared with the fixed 320px: a mobile layout viewport widens to fit overflowing content.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= 320)).toBe(true);
      for (const control of await page.locator('.setup-paste-form .setup-new-golfer-actions button').all()) {
        expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
    }
    await page.getByRole('button', { name: 'Add 3 golfers' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Added 3 golfers.' })).toBeVisible();
    const chosen = page.getByRole('list', { name: 'In this event' });
    await expect(chosen.getByRole('button', { name: 'Remove Fictional Newcomer' })).toBeVisible();
    await expect(chosen.getByRole('button', { name: 'Remove Fictional Player 5' })).toBeVisible();
  } finally {
    await server.close();
  }
});
