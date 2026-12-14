import { test, expect } from './test';
import { createServer } from 'vite';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { controlStyle } from './control-style';
import { contrastRatio } from './contrast';
import { backToScores, openSpecialsStep } from './specials-support';

// KP runs as two tests: entering measurements, then closure, purse and the tie split from a seeded fixture that
// already holds those measurements. As one flow it neared the 30s limit on CI, where WebKit paints in software.

/** Opens the fictional KP fixture at 320px and 125% text; "measured" starts with the entry test's KPs saved. */
async function openKpFixture(page: Page, testInfo: TestInfo, seed?: 'measured') {
  const server = await createServer({
    configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    logLevel: 'error',
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') { await server.close(); throw new Error('Fictional KP server unavailable'); }
  const origin = `http://127.0.0.1:${String(address.port)}`;
  await page.route(`${origin}/__kp*`, (route) => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="kp-fixture"></div><script type="module" src="/tests/smoke/kp-fixture.tsx"></script></body></html>',
  }));
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${origin}/__kp${seed ? `?seed=${seed}` : ''}`);
  await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
  await page.getByRole('button', { name: 'KP Competition', exact: true }).click();
  return server;
}

type PickerStyles = readonly { readonly theme: string; readonly styles: readonly ReturnType<typeof controlStyle>[] }[];

async function checkPicker(picker: Locator) {
  expect(await picker.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  expect(await picker.evaluate((element) => element.getBoundingClientRect().width
    <= (element.parentElement?.getBoundingClientRect().width ?? 0) + 1)).toBe(true);
  expect(await picker.evaluate((element) => getComputedStyle(element).contain)).toContain('layout');
  await picker.focus();
  await expect(picker).toBeFocused();
  expect(await picker.evaluate((element) => getComputedStyle(element).outlineWidth)).toBe('3px');
}

/** The KP panel's hole and group pickers' styles in each theme; with check, each also gets the size and focus checks. */
async function kpPickerStyles(page: Page, check: boolean): Promise<PickerStyles> {
  const pickerStyles: { readonly theme: string; readonly styles: readonly ReturnType<typeof controlStyle>[] }[] = [];
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    const styles: ReturnType<typeof controlStyle>[] = [];
    for (const picker of await page.locator('.kp-panel select').all()) {
      if (check) await checkPicker(picker);
      styles.push(await picker.evaluate(controlStyle));
    }
    expect(styles).toHaveLength(2);
    pickerStyles.push({ theme, styles });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  return pickerStyles;
}

test('KP during/afterward entry, group switching and tied contenders at 320px / 125% text', async ({ page }, testInfo) => {
  const server = await openKpFixture(page, testInfo);
  try {
    await page.getByRole('button', { name: 'Configure KP Competition' }).click();
    await expect(page.getByText(/Entries open/)).toBeVisible();
    await kpPickerStyles(page, true);
    const entryGroup = page.getByRole('article', { name: 'KP entry group', exact: true });
    const groupKp = entryGroup.getByRole('button', { name: /^KP · / });
    await expect(groupKp).toHaveText('KP · Not entered');
    await expect(entryGroup.getByRole('button', { name: 'Save KP entries', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
    await page.getByRole('textbox', { name: 'Fictional golfer 1 score', exact: true }).fill('3');

    /** Opens the visible group KP, chooses the closest golfer and saves their distance into the drafts. */
    async function measure(name: string, feet = '1', inches = '0') {
      const trigger = page.getByRole('button', { name: /^KP · / });
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: /^KP · hole \d+$/ });
      await expect(dialog.getByRole('heading')).toBeFocused();
      await expect(dialog.getByRole('checkbox')).toHaveCount(0);
      await dialog.getByRole('radio', { name, exact: true }).check();
      await dialog.getByLabel('Feet', { exact: true }).fill(feet);
      await dialog.getByLabel('Inches', { exact: true }).fill(inches);
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      for (const target of await dialog.locator('button, input:not([type=radio]), label:has(input[type=radio])').all()) {
        expect(await target.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
      }
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(trigger).toBeFocused();
      await expect(trigger).toContainText('unsaved');
    }
    // Hole entry keeps KP on its specials step; the KP Competition view shows it directly.
    await openSpecialsStep(page);
    await measure('Fictional golfer 1', '0', '0');
    await backToScores(page);
    await page.getByRole('button', { name: 'Next hole', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hole 1', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Save & Next Hole' }).click();
    await expect(page.getByRole('heading', { name: 'Hole 2', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'KP Competition', exact: true }).click();
    await measure('Fictional golfer 1');
    await expect(entryGroup.getByRole('button', { name: 'Save KP entries', exact: true })).toBeEnabled();
    await expect(page.getByRole('combobox', { name: 'KP hole', exact: true })).toBeDisabled();
    await expect(page.getByRole('combobox', { name: 'KP group', exact: true })).toBeDisabled();
    const measuredLabel = groupKp.locator('.kp-entry-value');
    expect(await measuredLabel.evaluate((element) => element.getBoundingClientRect().height <= Number.parseFloat(getComputedStyle(element).lineHeight) + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await entryGroup.screenshot({ path: testInfo.outputPath('kp-entry-open-group.png') });
    await page.getByRole('button', { name: 'Save KP entries' }).click();
    await expect(entryGroup.getByRole('button', { name: 'Save KP entries', exact: true })).toHaveCount(0);
    // Changing group returns to that group's starting hole.
    await page.getByRole('combobox', { name: 'KP group', exact: true }).selectOption('2');
    await page.getByRole('combobox', { name: 'KP hole', exact: true }).selectOption('2');
    await measure('Fictional golfer 2');
    await page.getByRole('button', { name: 'Save KP entries' }).click();
    await expect(entryGroup.getByRole('button', { name: 'Save KP entries', exact: true })).toHaveCount(0);
    const second = page.getByRole('article', { name: 'KP hole 2 results' });
    await expect(second).toContainText('Tied leaders');
    const expand = second.locator('.kp-ticket-details > summary');
    await expect(expand).toContainText('View contenders');
    await expect(expand).toContainText('(2)');
    expect(await expand.locator('.kp-contender-count').evaluate((element) => getComputedStyle(element).borderWidth)).toBe('0px');
    expect(await expand.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(48);
    await expand.focus();
    await page.keyboard.press('Enter');
    await expect(expand).toContainText('Hide contenders');
    await expect(second.getByRole('table', { name: 'Hole 2 measured contenders' })).toBeVisible();
    expect(await second.locator('.kp-contenders caption').evaluate((element) => getComputedStyle(element).clipPath)).toBe('inset(50%)');
    await page.keyboard.press('Enter');
    await expect(expand).toContainText('View contenders');
    await page.getByRole('combobox', { name: 'KP hole', exact: true }).selectOption('3');
    await measure('Fictional golfer 2');
    await page.getByRole('button', { name: 'Save KP entries' }).click();
    await expect(page.getByRole('article', { name: 'KP hole 3 results' })).toContainText('1 ft 0 in');
    // The closure test starts from a seeded copy of these measurements; it must match what was entered here.
    expect(await page.evaluate(() => (window as unknown as { kpMatchesSeed: () => boolean }).kpMatchesSeed())).toBe(true);
  } finally {
    await server.close();
  }
});

test('KP exact tied purse, closure and reopen at 320px / 125% text', async ({ page }, testInfo) => {
  const server = await openKpFixture(page, testInfo, 'measured');
  try {
    await expect(page.getByText(/Entries open/)).toBeVisible();
    await expect(page.getByRole('article', { name: 'KP hole 3 results' })).toContainText('1 ft 0 in');
    const pickerStyles = await kpPickerStyles(page, false);
    const entryGroup = page.getByRole('article', { name: 'KP entry group', exact: true });
    await page.getByRole('button', { name: 'Fictional purse' }).click();
    await page.getByRole('button', { name: 'Edit purse', exact: true }).click();
    await page.getByRole('button', { name: 'Add award pool' }).click();
    await page.getByLabel('Pool 2 name', { exact: true }).fill('Fictional daily KP');
    const source = page.getByRole('combobox', { name: 'Pool 2 source', exact: true });
    for (const { theme, styles } of pickerStyles) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      const reference = await source.evaluate(controlStyle);
      for (const style of styles) expect(style).toEqual(reference);
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    const option = source.getByRole('option', { name: /KP Competition/ });
    await source.selectOption(await option.getAttribute('value') ?? '');
    await expect(page.getByLabel('Pool 2 total pot amount')).toHaveValue('100.00');
    await page.getByLabel('Planned budget amount').fill('102.00');
    await page.getByRole('button', { name: 'Save purse', exact: true }).click();
    await expect(page.getByText('Purse settings saved.')).toBeVisible();
    await page.getByRole('button', { name: 'Fictional round' }).click();
    await page.getByRole('button', { name: 'KP Competition', exact: true }).click();
    await page.getByRole('button', { name: 'Close KP entries' }).click();
    const confirmation = page.getByRole('group', { name: 'Close KP for every group?' });
    await expect(confirmation.getByRole('button', { name: 'Keep KP open' })).toBeFocused();
    await confirmation.getByRole('button', { name: 'Close KP for every group' }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Entries closed$/ })).toBeVisible();
    await expect(entryGroup.getByRole('button')).toHaveCount(0);
    await page.getByRole('combobox', { name: 'KP group', exact: true }).selectOption('1');
    await page.getByRole('combobox', { name: 'KP hole', exact: true }).selectOption('1');
    await expect(entryGroup).toContainText('KP · Fictional golfer 1 · Hole-in-one · 0 ft 0 in');
    await page.getByRole('combobox', { name: 'KP hole', exact: true }).selectOption('2');
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      const colors = await entryGroup.evaluate((element) => {
        const summary = element.querySelector('.kp-entry-readonly');
        const distance = element.querySelector('.kp-entry-value[data-measured]');
        if (!summary || !distance) throw new Error('Missing selected group KP values');
        return { background: getComputedStyle(element).backgroundColor, name: getComputedStyle(summary).color, distance: getComputedStyle(distance).color };
      });
      expect(contrastRatio(colors.name, colors.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.distance, colors.background)).toBeGreaterThanOrEqual(4.5);
      expect(await entryGroup.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
    await entryGroup.screenshot({ path: testInfo.outputPath('kp-entry-closed-group.png') });
    await expect(page.getByText(/Closest on-green ball on each|ordinary golf scoring remains open|Round pot:/)).toHaveCount(0);
    await expect(page.getByRole('article', { name: 'KP hole 1 results' })).toContainText('$33.34');
    await expect(page.getByRole('article', { name: 'KP hole 4 results' })).toContainText('No qualifying measurement');
    const tie = page.getByRole('article', { name: 'KP hole 2 results' });
    const winner = tie.getByRole('combobox', { name: 'Chosen winner', exact: true });
    for (const { theme, styles } of pickerStyles) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      await checkPicker(winner);
      expect(await winner.evaluate(controlStyle)).toEqual(styles[0]);
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await expect(tie.getByRole('button', { name: 'Split tied hole prize' })).toBeDisabled();
    await tie.getByRole('checkbox', { name: 'Extra cent: Fictional golfer 1' }).check();
    await tie.getByRole('button', { name: 'Split tied hole prize' }).click();
    await expect(tie).toContainText('Tie resolved · Split');
    const awards = tie.locator('.kp-ticket-awards');
    await expect(awards).toContainText('Allocated award');
    await expect(awards.getByText('Fictional golfer 1', { exact: true }).locator('..')).toContainText(/\$16.67/);
    await expect(awards.getByText('Fictional golfer 2', { exact: true }).locator('..')).toContainText(/\$16.66/);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      const colors = await tie.evaluate((element) => {
        const style = getComputedStyle(element);
        const heading = element.querySelector('h4');
        const control = element.querySelector('.kp-ticket-details > summary');
        if (!heading || !control) throw new Error('Missing KP ticket elements');
        const button = getComputedStyle(control);
        return { background: style.backgroundColor, text: getComputedStyle(heading).color,
          buttonText: button.color, buttonBackground: button.backgroundColor };
      });
      expect(contrastRatio(colors.text, colors.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.buttonText, colors.buttonBackground)).toBeGreaterThanOrEqual(4.5);
      expect(await tie.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await tie.screenshot({ path: testInfo.outputPath('compact-kp-ticket.png') });
    await expect(page.getByText(/Fully allocated planned awards/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Fictional purse' }).click();
    const pool = page.getByText('Fictional daily KP · calculated', { exact: true });
    await expect(pool).toBeVisible();
    await pool.click();
    await expect(page.getByText('Total pot: $100.00.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Fictional round' }).click();
    await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
    await openSpecialsStep(page);
    await expect(page.getByRole('button', { name: /^KP · / })).toBeDisabled();
    await backToScores(page);
    await page.getByRole('textbox', { name: 'Fictional golfer 1 score', exact: true }).fill('4');
    await page.getByRole('button', { name: 'Save & Next Hole' }).click();
    await expect(page.getByRole('heading', { name: 'Hole 2', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'KP Competition', exact: true }).click();
    await page.getByRole('button', { name: 'Reopen KP entries' }).click();
    await expect(page.getByText(/Entries open/)).toBeVisible();
    await page.getByRole('button', { name: /^KP · / }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'Save KP entries' }).click();
    await expect(page.getByRole('button', { name: /^KP · / })).toHaveText('KP · Not entered');
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Round games', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Fictional game', exact: true })).toBeVisible();
    for (const select of await page.getByRole('combobox').all()) {
      expect(await select.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await server.close(); }
});
