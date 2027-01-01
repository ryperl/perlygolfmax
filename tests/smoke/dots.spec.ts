import type { Locator, Page } from '@playwright/test';
import { expect, test } from './test';
import { contrastRatio } from './contrast';
import { dotsFixture, dotsPlayers, openDotsFixture, separateDotsGame } from './dots-fixture-data';
import { golferButton, namesOf, orderPicker, tapGolfers } from './tap-order-support';
import { declarationChip, pickedDeclarationChip, wolfDeclaration } from './wolf-declaration-support';
import {
  expectSpecialUnits, setSpecialUnits, specialUnitsButton, backToScores, contestChoice, noQualifierChoice, openGolferSpecials,
  openSpecialsStep, clearSpecials, openSpecialsGrid,
} from './specials-support';
import { dotsSpecialCatalog } from '../../src/domain/dots';

/** The Dots mode choice for a value: 'individual', 'fixed', 'linked', 'rotating-3' or 'rotating-6'. */
function dotsModeChoice(editor: Locator, value: string): Locator {
  return editor.getByRole('radiogroup', { name: 'Dots mode', exact: true }).locator(`input[value="${value}"]`);
}

async function chooseDotsMode(editor: Locator, value: string): Promise<void> {
  await dotsModeChoice(editor, value).check();
}

/** Measures every visible specials chip and the first grid's right edge. */
async function specialsGridLayout(scope: Locator) {
  const right = await scope.locator('.dots-specials-grid').first().evaluate((grid) => grid.getBoundingClientRect().right);
  const chips = await scope.locator('.dots-chip').evaluateAll((elements) => elements.map((chip) => {
    // Every line of the name sits inside the name's tap area: nothing is clipped or spills out.
    const labelInside = (label: Element, name: Element) => {
      const area = name.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(label);
      return [...range.getClientRects()].every((line) => line.top >= area.top - 0.5 && line.bottom <= area.bottom + 0.5);
    };
    const name = chip.querySelector('.dots-chip-name');
    const label = chip.querySelector('.dots-chip-label');
    const units = chip.querySelector('.dots-chip-units');
    if (!name || !label || !units) throw new Error('Missing specials chip parts.');
    const box = chip.getBoundingClientRect();
    return { text: label.textContent, left: box.left, right: box.right, width: box.width,
      height: box.height, labelFits: label.scrollWidth <= label.clientWidth + 0.5,
      labelShown: labelInside(label, name),
      name: { height: name.getBoundingClientRect().height },
      units: { width: units.getBoundingClientRect().width, height: units.getBoundingClientRect().height } };
  }));
  return { right, chips };
}

async function narrowControls(page: Page, scope: Locator) {
  for (const select of await scope.getByRole('combobox').all()) {
    const style = await select.evaluate((element) => {
      const computed = getComputedStyle(element), label = element.closest('label');
      return { height: element.getBoundingClientRect().height, color: computed.color, background: computed.backgroundColor,
        fits: label !== null && label.scrollWidth <= label.clientWidth, tag: element.tagName,
        label: label?.firstChild?.textContent, labelWidth: label?.clientWidth, labelScrollWidth: label?.scrollWidth };
    });
    expect(style.tag).toBe('SELECT');
    expect(style.height).toBeGreaterThanOrEqual(44);
    expect(style.fits, JSON.stringify(style)).toBe(true);
    expect(contrastRatio(style.color, style.background)).toBeGreaterThanOrEqual(4.5);
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

/** Stages Sandy and Paree calls for the first two golfers on the specials step, which it leaves open. */
async function stageSpecials(form: Locator) {
  const first = 'Fictional golfer 1';
  const second = 'Fictional golfer 2';
  let dialog = await openGolferSpecials(form, first);
  for (let count = 0; count < 3; count++) await dialog.getByRole('button', { name: `Increase Sandy for ${first}`, exact: true }).click();
  await dialog.getByRole('button', { name: `Call Paree · ${first}`, exact: true }).click();
  await dialog.getByRole('combobox', { name: `Paree call 1 · ${first}`, exact: true }).selectOption('success');
  dialog = await openGolferSpecials(form, second);
  await dialog.getByRole('button', { name: `Call Paree · ${second}`, exact: true }).click();
  await dialog.getByRole('combobox', { name: `Paree call 1 · ${second}`, exact: true }).selectOption('failure');
}

async function openGameStandings(page: Page, name: string) {
  const summary = page.getByText(`${name} · Game standings`, { exact: true });
  if (!await summary.evaluate((element) => {
    const details = element.closest('details');
    if (!details) throw new Error('Missing game standings disclosure');
    return details.open;
  })) await summary.click();
}

test('saved Dots results explain entered and calculated awards; setup no longer shows the rules', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'setup-v3');
  try {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Game settings', exact: true });
    await editor.getByRole('combobox', { name: 'Dots playing group', exact: true }).selectOption('1');
    await clearSpecials(editor);
    await chooseDotsMode(editor, 'rotating-3');
    for (const name of ['Long Drive', 'Blue Plate', 'Birdie · Automatic', 'Manual Sweep']) {
      await editor.getByRole('checkbox', { name, exact: true }).check();
    }
    // The rules moved out of setup (2026-12-14); they still show beside the saved game's standings.
    await expect(editor.getByText('How Dots works', { exact: true })).toHaveCount(0);
    await expect(editor.getByText('What each special means', { exact: true })).toHaveCount(0);
    await narrowControls(page, editor);
    await editor.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
    const gameName = fixture.counters().configurations[0]?.find((game) => game.kind === 'dots')?.name ?? 'Missing Dots';
    await openGameStandings(page, gameName);
    const results = page.getByRole('region', { name: `${gameName} results`, exact: true });
    const summary = results.getByText('How Dots works', { exact: true });
    const help = results.getByRole('region', { name: 'Dots game description', exact: true });
    await expect(help).toBeHidden();
    await summary.focus();
    await summary.press('Enter');
    await expect(help).toBeVisible();
    await expect(summary).toBeFocused();
    await expect(help).toContainText('Manual Sweep: A separate agreed bonus');
    await expect(help).toContainText('Birdie: Exactly one under personal gross par');
    await expect(help).toContainText('one extra dot for that golfer and each current teammate');
    await expect(help).toContainText('Carried dots and second qualifiers do not increase this bonus');
    await expect(help).toContainText('SO changes net comparisons, not Birdie or String');
    await expect(help.getByRole('button')).toHaveCount(0);
    await summary.press('Enter');
    await expect(help).toBeHidden();
    expect(fixture.counters().configWrites).toBe(1);
    expect(fixture.counters().writes).toBe(0);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

for (const size of [3, 6] as const) {
  test(`updated ${String(size)}-hole Dots setup explains team method, SO and separate sweeps before saving`, async ({ page }, testInfo) => {
    const fixture = await openDotsFixture(page, testInfo, 'setup-v3');
    try {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      await page.getByRole('button', { name: 'Add game', exact: true }).click();
      const editor = page.getByRole('form', { name: 'Game settings', exact: true });
      await editor.getByRole('combobox', { name: 'Dots playing group', exact: true }).selectOption('1');
      await clearSpecials(editor);
      await chooseDotsMode(editor, `rotating-${String(size)}`);
      await editor.getByRole('radio', { name: 'Approach rank', exact: true }).check();
      await editor.getByRole('checkbox', { name: 'Net High/Low', exact: true }).check();
      await editor.getByRole('radio', { name: 'Strokes off low', exact: true }).check();
      await editor.getByRole('checkbox', { name: 'Manual Sweep', exact: true }).check();
      await expect(editor.getByText(/High 1 \+ Low 1 \+ Sweep 1 = 3 each/)).toBeVisible();
      await expect(editor.getByText(/Manual Sweep is a separate agreed bonus/)).toBeVisible();
      await expect(editor.getByRole('region', { name: 'Review before saving', exact: true })).toContainText(`every ${String(size)} played holes`);
      await expect(orderPicker(editor)).toHaveCount(0);
      await narrowControls(page, editor);
      await editor.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      expect(fixture.counters().configurations[0]?.find((game) => game.kind === 'dots')).toMatchObject({
        version: 3, orderMode: 'approach', rotationHoles: size,
        highLow: { version: 2, handicapRule: 'group-low-v1' }, sweepRule: 'manual-v1',
      });
      await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
      await expect(page.getByText('Tap: Closest approach', { exact: true })).toBeVisible();
      expect(fixture.counters().writes).toBe(0);
      expect(fixture.counters().pageErrors).toEqual([]);
    } finally { await fixture.close(); }
  });
}

for (const scenario of ['rotating-v3-tee', 'rotating-v3-approach', 'rotating-v3-six'] as const) {
  test(`${scenario} acknowledges first-hole order and automatic High/Low Sweep without manual entry`, async ({ page }, testInfo) => {
    const fixture = await openDotsFixture(page, testInfo, scenario);
    try {
      await page.setViewportSize({ width: 390, height: 900 });
      const form = page.getByRole('form', { name: 'Group 1 hole 4 entry', exact: true });
      const approach = scenario === 'rotating-v3-approach';
      // Three taps in P1-P3 order; the last golfer fills P4.
      for (const name of namesOf(dotsFixture.cards, dotsPlayers.slice(0, 3))) {
        const choice = golferButton(form, name);
        expect((await choice.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await choice.click();
      }
      const winners = approach ? [dotsPlayers[0], dotsPlayers[3]] : dotsPlayers.slice(0, 2);
      for (const [index, id] of dotsPlayers.entries()) {
        await form.getByLabel(`Fictional golfer ${String(index + 1)} score`, { exact: true }).fill(winners.includes(id) ? '3' : '5');
      }
      // No golfer gets strokes on this hole, so no net line repeats the gross score.
      await expect(form.locator('.entry-net-score')).toHaveCount(0);
      await expect(form.getByRole('region', { name: 'Fictional updated Dots net comparison', exact: true })).toContainText('Preview High/Low');
      await expect(form.getByRole('region', { name: 'Fictional updated Dots net comparison', exact: true })).toContainText('Automatic High/Low Sweep');
      expect(fixture.counters().writes).toBe(0);
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect(page.getByRole('form', { name: 'Group 1 hole 5 entry', exact: true })).toBeVisible();
      const result = fixture.read().games?.results.find((game) => game.kind === 'dots');
      expect(result?.players.map((player) => player.totalPoints)).toEqual(approach ? [3, 0, 0, 3] : [3, 3, 0, 0]);
      expect(result?.dots?.players.map((player) => player.totalPoints)).toEqual([0, 0, 0, 0]);
      expect(result?.dotsHighLow?.awards.filter((award) => award.kind === 'high-low-sweep')).toHaveLength(1);
      await page.getByRole('combobox', { name: 'Jump to hole', exact: true }).selectOption(scenario === 'rotating-v3-six' ? '1' : '7');
      await expect(page.getByText('Saved teams · Fictional golfer 1 + Fictional golfer 3 vs Fictional golfer 2 + Fictional golfer 4', { exact: true })).toBeVisible();
      await expect(orderPicker(page)).toHaveCount(0);
      expect(fixture.counters().writes).toBe(4);
      expect(fixture.counters().pageErrors).toEqual([]);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    } finally { await fixture.close(); }
  });
}

test('Poley Murphy uses an explicit touch checkbox and saved personal gross score, retaining the call through raw correction', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'pully-targets');
  try {
    await page.setViewportSize({ width: 390, height: 900 });
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    for (const input of await form.locator('input[inputmode="numeric"]').all()) await input.fill('4');
    await openGolferSpecials(form, 'Fictional golfer 1');
    const dialog = form.getByRole('group', { name: /^Dots · / });
    const called = dialog.getByRole('checkbox', { name: 'Poley Murphy called · Fictional golfer 1', exact: true });
    await called.focus();
    await called.press('Space');
    await expect(called).toBeChecked();
    await expect(called).toBeFocused();
    expect(await called.evaluate((element) => element.closest('label')?.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await expect(dialog.getByText('Made · needs exact gross par 4', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('combobox')).toHaveCount(0);
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    const first = fixture.read().cards[0]?.holes[0]?.score.dots?.[0]?.players[0]?.calls[0];
    expect(first).toMatchObject({ kind: 'pully-murphy', result: 'pending', pullyMurphyTarget: 'par' });
    await page.getByRole('button', { name: 'Previous hole', exact: true }).click();
    await form.locator('input[inputmode="numeric"]').first().fill('5');
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    expect(fixture.read().cards[0]?.holes[0]?.score.dots?.[0]?.players[0]?.calls).toEqual([first]);
    expect(fixture.read().games?.results[0]?.dots?.awards.map((award) => award.recipientIds))
      .toEqual([[...dotsPlayers.slice(1)]]);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('same-source dot choices reject Chippy/Poley and Seve/KP/Long Drive while allowing Seve/Blue Plate/Gorilla', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'coexistence');
  try {
    await page.setViewportSize({ width: 320, height: 900 });
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    await openGolferSpecials(form, 'Fictional golfer 1');
    const dialog = form.getByRole('group', { name: 'Dots · Fictional golfer 1', exact: true });
    await dialog.getByRole('checkbox', { name: 'Chippy for Fictional golfer 1', exact: true }).check();
    await expect(dialog.getByRole('checkbox', { name: 'Poley for Fictional golfer 1', exact: true })).toBeDisabled();
    await dialog.getByRole('checkbox', { name: 'Chippy for Fictional golfer 1', exact: true }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Seve for Fictional golfer 1', exact: true }).check();
    await expect(dialog.getByRole('checkbox', { name: 'Gorilla for Fictional golfer 1', exact: true })).toBeEnabled();
    await dialog.getByRole('checkbox', { name: 'Gorilla for Fictional golfer 1', exact: true }).check();
    await expect(contestChoice(form, 'Long Drive', '1st', 'Fictional golfer 1')).toBeDisabled();
    await expect(contestChoice(form, 'Long Drive', '1st', 'Fictional golfer 1')).toHaveAccessibleName('Fictional golfer 1 · Seve');
    await expect(contestChoice(form, 'Blue Plate', '1st', 'Fictional golfer 1')).toBeEnabled();
    await contestChoice(form, 'Blue Plate', '1st', 'Fictional golfer 1').click();
    await contestChoice(form, 'Long Drive', '1st', 'Fictional golfer 2').click();
    await expect(contestChoice(form, 'Long Drive', '1st', 'Fictional golfer 2')).toHaveAttribute('aria-pressed', 'true');
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    const second = page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true });
    await expect(second).toBeVisible();
    const result = fixture.read().games?.results.find((game) => game.kind === 'dots')?.dots;
    expect(result?.awards.filter((award) => award.earnedBy === dotsPlayers[0]).map((award) => award.kind))
      .toEqual(expect.arrayContaining(['seve', 'gorilla', 'blue-plate']));
    await second.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    await openGolferSpecials(second, 'Fictional golfer 1');
    const nextDialog = second.getByRole('group', { name: 'Dots · Fictional golfer 1', exact: true });
    await nextDialog.getByRole('checkbox', { name: 'Seve for Fictional golfer 1', exact: true }).check();
    await expect(contestChoice(second, 'KP', '1st', 'Fictional golfer 1')).toBeDisabled();
    await openGolferSpecials(second, 'Fictional golfer 1');
    await nextDialog.getByRole('checkbox', { name: 'Seve for Fictional golfer 1', exact: true }).uncheck();
    await nextDialog.getByRole('button', { name: 'Increase Sandy for Fictional golfer 1', exact: true }).click();
    await expect(contestChoice(second, 'KP', '1st', 'Fictional golfer 1')).toHaveAccessibleName('Fictional golfer 1 · Sandy');
    await openGolferSpecials(second, 'Fictional golfer 1');
    await nextDialog.getByRole('button', { name: 'Decrease Sandy for Fictional golfer 1', exact: true }).click();
    await contestChoice(second, 'KP', '1st', 'Fictional golfer 1').click();
    await openGolferSpecials(second, 'Fictional golfer 1');
    await expect(nextDialog.getByRole('button', { name: 'Increase Sandy for Fictional golfer 1', exact: true })).toBeDisabled();
    expect(fixture.counters().writes).toBe(4);
    expect(fixture.counters().pageErrors).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await fixture.close(); }
});

/** Each golfer tab's box and its specials circle's size, rounded to whole pixels. */
async function specialsTabBoxes(form: Locator) {
  return form.getByRole('tab').evaluateAll((tabs) => tabs.map((tab) => {
    const box = tab.getBoundingClientRect();
    const circle = tab.querySelector('.specials-tab-count')?.getBoundingClientRect();
    return {
      tab: [box.x, box.y, box.width, box.height].map(Math.round),
      circle: circle ? [circle.width, circle.height].map(Math.round) : null,
    };
  }));
}

/**
 * In light and dark, every specials circle keeps at least 3:1 against its tab: the lime fill for a held count, the
 * ring for zero. Also checks that the circles share one size at 125% text.
 */
async function expectSpecialsCountsReadable(page: Page, form: Locator) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
      document.documentElement.style.fontSize = '125%';
    }, theme);
    const circles = await form.locator('.specials-tab-count').evaluateAll((elements) => elements.map((element) => {
      const style = getComputedStyle(element);
      const tab = element.closest('[role="tab"]');
      const held = element.hasAttribute('data-held');
      const box = element.getBoundingClientRect();
      return {
        held,
        // A held circle shows where its lime fill or its dark rim meets the tab; zero is a ring only.
        edges: held ? [style.backgroundColor, style.borderTopColor] : [style.borderTopColor],
        tabBackground: tab ? getComputedStyle(tab).backgroundColor : 'rgb(255, 255, 255)',
        size: `${String(Math.round(box.width))}x${String(Math.round(box.height))}`,
      };
    }));
    expect(circles.some((circle) => circle.held)).toBe(true);
    expect(circles.some((circle) => !circle.held)).toBe(true);
    for (const circle of circles) {
      const best = Math.max(...circle.edges.map((edge) => contrastRatio(edge, circle.tabBackground)));
      expect(best, `${theme} circle on ${circle.tabBackground}`).toBeGreaterThanOrEqual(3);
    }
    expect(new Set(circles.map((circle) => circle.size)).size).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }
  await page.evaluate(() => {
    delete document.documentElement.dataset.theme;
    document.documentElement.style.fontSize = '';
  });
}

test('two-step hole entry fits 320px: quick scores, golfer tabs and special chips keep touch targets', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'coexistence');
  try {
    await page.setViewportSize({ width: 320, height: 740 });
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await form.getByRole('button', { name: /^\w+: 4 strokes for Fictional golfer 1$/ }).click();
    await expect(form.getByLabel('Fictional golfer 1 score', { exact: true })).toHaveValue('4');
    await expectTouchTargets(form.locator('.quick-scores button'));
    // Skipping specials stays one tap away on the scores step.
    await expect(form.getByRole('button', { name: 'Save & Next Hole', exact: true })).toBeVisible();
    const specials = await openGolferSpecials(form, 'Fictional golfer 1');
    await expect(page.getByRole('heading', { name: 'Hole 1 · specials', exact: true })).toBeVisible();
    await expectTouchTargets(form.getByRole('tab'));
    await expectTouchTargets(specials.locator('.dots-special-choice'));
    const tabsBefore = await specialsTabBoxes(form);
    const seve = specials.getByRole('checkbox', { name: 'Seve for Fictional golfer 1', exact: true });
    await seve.check();
    await expect(form.getByRole('tab', { name: /^Fictional golfer 1 · Score 4 · 1 special$/ })).toBeVisible();
    await expect(form.getByRole('tab', { name: /^Fictional golfer 1 ·/ }).locator('.specials-tab-count')).toHaveText('1');
    // A count changing from 0 to 1 never moves or resizes a tab, and every circle keeps one size.
    expect(await specialsTabBoxes(form)).toEqual(tabsBefore);
    await expectSpecialsCountsReadable(page, form);
    // The same on a white tab: the held golfer's tab unselected.
    await form.getByRole('tab', { name: /^Fictional golfer 2 ·/ }).click();
    await expectSpecialsCountsReadable(page, form);
    await form.getByRole('tab', { name: /^Fictional golfer 1 ·/ }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await backToScores(form);
    await expect(form.getByLabel('Fictional golfer 1 score', { exact: true })).toHaveValue('4');
    await openSpecialsStep(form);
    await expect(seve).toBeChecked();
    expect(fixture.counters().writes).toBe(0);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('the contest picker takes 1st and 2nd at 320px, names an Assassin and blocks a Sandy golfer from KP', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'assassin');
  try {
    await page.setViewportSize({ width: 320, height: 740 });
    // Hole 1 is a par 5: Blue Plate and Long Drive. Golfers 1 + 2 play golfers 3 + 4.
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    await openSpecialsStep(form);
    await contestChoice(form, 'Blue Plate', '1st', 'Fictional golfer 1').click();
    await contestChoice(form, 'Blue Plate', '2nd', 'Fictional golfer 2').click();
    const bluePlate = form.getByRole('region', { name: 'Blue Plate', exact: true });
    await expect(bluePlate.getByRole('status')).toHaveText(
      'Assassin · Fictional golfer 1 + Fictional golfer 2Partners hold 1st and 2nd. Fictional golfer 1 also takes Blue Plate.');
    await noQualifierChoice(form, 'Long Drive').click();
    await expectTouchTargets(bluePlate.locator('.contest-choice'));
    await expectUniformChips(bluePlate.locator('.contest-choices').first().locator('.contest-choice'));
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    if (testInfo.project.name !== 'desktop-chromium') await page.screenshot({ path: testInfo.outputPath('contest-picker-320.png') });
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    const second = page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true });
    await expect(second).toBeVisible();
    const awards = fixture.read().games?.results.find((game) => game.kind === 'dots')?.dots?.awards ?? [];
    expect(awards.filter((award) => award.kind === 'assassin').map((award) => award.earnedBy)).toEqual([dotsPlayers[0]]);
    // Hole 2 is a par 3: a Sandy golfer cannot also take KP, and the chip says why.
    await second.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    const sandy = await openGolferSpecials(second, 'Fictional golfer 4');
    await sandy.getByRole('button', { name: 'Increase Sandy for Fictional golfer 4', exact: true }).click();
    await expect(contestChoice(second, 'KP', '1st', 'Fictional golfer 4')).toBeDisabled();
    await expect(contestChoice(second, 'KP', '1st', 'Fictional golfer 4')).toHaveAccessibleName('Fictional golfer 4 · Sandy');
    await contestChoice(second, 'KP', '1st', 'Fictional golfer 3').click();
    await contestChoice(second, 'KP', '2nd', 'Fictional golfer 1').click();
    await expect(second.getByRole('region', { name: 'KP', exact: true }).getByRole('status')).toHaveText(
      'KP · Fictional golfer 3No Assassin: Fictional golfer 1 plays on the other side.');
    expect(fixture.counters().writes).toBe(4);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

/** Every chip in one grid has the same width and height (the user's rule for chip grids). */
test('the specials step at 320px lines up mixed-length golfer names in the tiles and the sides box', async ({ page }, testInfo) => {
  // Fictional names of very different lengths: one short, one that runs past two lines in a tile, and one surname
  // wider than its column in the sides box.
  const longName = 'Bartholomew Quincy Featherstonehaughington';
  const fixture = await openDotsFixture(page, testInfo, 'assassin', ['Al Fox', longName, 'Cy Ng', 'Dee Morales']);
  try {
    await page.setViewportSize({ width: 320, height: 740 });
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    await openGolferSpecials(form, 'Al Fox');
    const sides = page.locator('.specials-sides');
    await expect(sides).toHaveText(new RegExp(`^Sides: .*Al Fox.* \\+ .*${longName}.*vs .*Cy Ng`, 'u'));
    // The long name stops at two lines in its tile, and the tab still says all of it.
    const longTab = form.getByRole('tab', { name: new RegExp(`^${longName} · `, 'u') });
    await expect(longTab).toBeVisible();
    const nameLines = await longTab.locator('.specials-tab-name > span').evaluate((name) =>
      Math.round(name.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(name).lineHeight)));
    expect(nameLines).toBeLessThanOrEqual(2);
    const tileRows = await form.getByRole('tab').evaluateAll((tabs) => tabs.map((tab) => ['.golfer-avatar',
      '.specials-tab-score', '.specials-tab-count'].map((part) => tab.querySelector(part)?.getBoundingClientRect().top ?? -1)));
    for (const row of tileRows) {
      for (const [index, top] of row.entries()) expect(Math.abs(top - (tileRows[0]?.[index] ?? -100))).toBeLessThanOrEqual(1);
    }
    // Each side's golfers share columns, and every name stays inside the box and clear of the next golfer.
    const layout = await sides.evaluate((box) => {
      const outer = box.getBoundingClientRect();
      return [...box.querySelectorAll('.specials-side')].map((side) => [...side.querySelectorAll('.specials-side-golfer')]
        .map((golfer) => {
          const avatar = golfer.querySelector('.golfer-avatar')?.getBoundingClientRect();
          const name = golfer.querySelector('.specials-side-name')?.getBoundingClientRect();
          return { left: avatar?.left ?? -1, nameRight: name?.right ?? Infinity, boxRight: outer.right,
            boxLeft: outer.left, nameLeft: name?.left ?? -1 };
        }));
    });
    for (const side of layout) {
      for (const [index, golfer] of side.entries()) {
        expect(Math.abs(golfer.left - (layout[0]?.[index]?.left ?? -100))).toBeLessThanOrEqual(1);
        expect(golfer.nameLeft).toBeGreaterThanOrEqual(golfer.boxLeft);
        expect(golfer.nameRight).toBeLessThanOrEqual(golfer.boxRight);
        const next = side[index + 1];
        if (next) expect(golfer.nameRight).toBeLessThanOrEqual(next.left);
      }
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    if (process.env.ROW10_SHOTS) await page.screenshot({ path: testInfo.outputPath('mixed-names.png') });
    expect(fixture.counters().writes).toBe(0);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test('the specials step at 320px shows the sides, chip headings and Undo; Other stages an X8 pickup', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'assassin');
  try {
    await page.setViewportSize({ width: 320, height: 740 });
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    // Other: a number with − and +, and the pickup switch keeps it as X8 (hole 1 is a par 5, so par is 5).
    const other = form.getByRole('button', { name: /^Other score for Fictional golfer 4/ });
    await expectTouchTargets(form.locator('.quick-scores button'));
    await other.click();
    const sheet = page.getByRole('dialog', { name: 'Fictional golfer 4 · hole 1', exact: true });
    for (let step = 0; step < 3; step++) await sheet.getByRole('button', { name: 'One stroke more', exact: true }).click();
    await expect(sheet.getByText('Triple bogey · +3 on a par 5', { exact: true })).toBeVisible();
    await sheet.getByRole('switch', { name: /^Picked up \/ didn.t finish/ }).check();
    await expectTouchTargets(sheet.locator('button'));
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    if (process.env.ROW10_SHOTS) await page.screenshot({ path: testInfo.outputPath('other-sheet.png') });
    await sheet.getByRole('button', { name: 'Use X8 for Fictional golfer 4', exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(form.getByLabel('Fictional golfer 4 score', { exact: true })).toHaveValue('X8');
    await expect(form.getByRole('button', { name: 'Other score for Fictional golfer 4, now X8', exact: true }))
      .toHaveAttribute('aria-pressed', 'true');
    if (process.env.ROW10_SHOTS) await page.screenshot({ path: testInfo.outputPath('scores.png'), fullPage: true });
    // Golfers 1 + 2 play golfers 3 + 4 all round.
    const specials = await openGolferSpecials(form, 'Fictional golfer 1');
    const sides = page.locator('.specials-sides');
    await expect(sides).toBeVisible();
    // Screen readers hear the names; the hidden words join them, and the initials avatars are left out.
    await expect(sides).toHaveText(/^Sides: .*Fictional golfer 1.* \+ .*Fictional golfer 2.*vs .*Fictional golfer 3/);
    await expect(sides.locator('.golfer-avatar').first()).toHaveAttribute('aria-hidden', 'true');
    // Every golfer tile puts its avatar, score and count at the same height, however its name wraps, and each
    // side's golfers line up in shared columns under each other.
    const tileRows = await form.getByRole('tab').evaluateAll((tabs) => tabs.map((tab) => ['.golfer-avatar',
      '.specials-tab-score', '.specials-tab-count'].map((part) => tab.querySelector(part)?.getBoundingClientRect().top ?? -1)));
    for (const row of tileRows) {
      for (const [index, top] of row.entries()) expect(Math.abs(top - (tileRows[0]?.[index] ?? -100))).toBeLessThanOrEqual(1);
    }
    const sideColumns = await sides.locator('.specials-side').evaluateAll((rows) => rows.map((row) =>
      [...row.querySelectorAll('.golfer-avatar')].map((avatar) => avatar.getBoundingClientRect().left)));
    for (const row of sideColumns) {
      for (const [index, left] of row.entries()) expect(Math.abs(left - (sideColumns[0]?.[index] ?? -100))).toBeLessThanOrEqual(1);
    }
    const undo = form.getByRole('button', { name: 'Undo', exact: true });
    await expect(undo).toBeDisabled();
    await expect(specials.getByRole('group', { name: 'More than once', exact: true })).toBeVisible();
    await specials.getByRole('button', { name: 'Increase Sandy for Fictional golfer 1', exact: true }).click();
    await contestChoice(form, 'Blue Plate', '1st', 'Fictional golfer 3').click();
    const bluePlate = form.getByRole('region', { name: 'Blue Plate', exact: true });
    await expect(bluePlate.getByRole('status')).toContainText('Fictional golfer 3');
    await undo.click();
    await expect(bluePlate.getByRole('status')).not.toContainText('Fictional golfer 3');
    await expect(specials.getByLabel('Sandy count · Fictional golfer 1', { exact: true })).toHaveValue('1');
    await undo.click();
    await expect(specials.getByLabel('Sandy count · Fictional golfer 1', { exact: true })).toHaveValue('0');
    await expect(undo).toBeDisabled();
    await expectTouchTargets(undo);
    await specials.getByRole('button', { name: 'Increase Sandy for Fictional golfer 1', exact: true }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    if (process.env.ROW10_SHOTS) await page.screenshot({ path: testInfo.outputPath('specials.png'), fullPage: true });
    expect(fixture.counters().writes).toBe(0);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

async function expectUniformChips(chips: Locator) {
  const boxes = await Promise.all((await chips.all()).map((chip) => chip.boundingBox()));
  expect(boxes.length).toBeGreaterThan(1);
  expect(new Set(boxes.map((box) => Math.round(box?.width ?? 0))).size).toBe(1);
  expect(new Set(boxes.map((box) => Math.round(box?.height ?? 0))).size).toBe(1);
}

/** Every matched control is at least a 44px square touch target. */
async function expectTouchTargets(controls: Locator) {
  expect(await controls.count()).toBeGreaterThan(0);
  for (const control of await controls.all()) {
    const box = await control.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
}

test('a changed score cannot leave its saved Hogan invalid and partial-save repair retains the intended hole', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'coexistence');
  try {
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    await openGolferSpecials(form, 'Fictional golfer 1');
    const dialog = form.getByRole('group', { name: 'Dots · Fictional golfer 1', exact: true });
    await dialog.getByRole('checkbox', { name: 'Hogan for Fictional golfer 1', exact: true }).check();
    await noQualifierChoice(form, 'Blue Plate').click();
    await noQualifierChoice(form, 'Long Drive').click();
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: 'Jump to hole', exact: true }).selectOption('1');
    await form.getByLabel('Fictional golfer 1 score', { exact: true }).fill('6');
    await openGolferSpecials(form, 'Fictional golfer 1');
    await expect(dialog.getByRole('checkbox', { name: 'Hogan for Fictional golfer 1', exact: true })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: 'Hogan for Fictional golfer 1', exact: true })).toBeEnabled();
    await expect(dialog.getByRole('checkbox', { name: 'Poley for Fictional golfer 1', exact: true })).toBeDisabled();
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByText(/Review all entries|Check every intended entry|Nothing sent/).first()).toBeVisible();
    expect(fixture.counters().writes).toBe(4);
    await expect(form).toBeVisible();
    await openGolferSpecials(form, 'Fictional golfer 1');
    await dialog.getByRole('checkbox', { name: 'Hogan for Fictional golfer 1', exact: true }).uncheck();
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    expect(fixture.counters().writes).toBe(5);
    expect(fixture.read().games?.results.find((game) => game.kind === 'dots')?.dots?.issues).toEqual([]);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('a new Dots game starts on Dots common with manual Sweep, and picking it again resets custom units with Undo', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'setup-sweep');
  try {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const form = page.getByRole('form', { name: 'Game settings', exact: true });
    await expect(form.getByRole('combobox', { name: 'Dots playing group', exact: true })).toHaveValue('1');
    await openSpecialsGrid(form);
    await form.getByLabel('Sandy', { exact: true }).check();
    await setSpecialUnits(page, form, 'Sandy', '3');
    await form.getByRole('combobox', { name: 'Specials preset', exact: true }).selectOption('built-in:dots-common');
    const specials = form.getByRole('group', { name: 'Enabled specials and whole-dot units', exact: true });
    for (const checkbox of await specials.getByRole('checkbox').all()) {
      if (await checkbox.isEnabled()) await expect(checkbox).toBeChecked();
    }
    await expect(form.getByLabel('Manual Sweep', { exact: true })).toBeChecked();
    await expect(form.getByLabel('Sweep · Automatic', { exact: true })).toHaveCount(0);
    await expect(form.getByLabel('Assassin · Automatic', { exact: true })).not.toBeChecked();
    await expectSpecialUnits(form, 'Sandy', 1);
    await form.getByRole('button', { name: 'Undo', exact: true }).click();
    await expectSpecialUnits(form, 'Sandy', 3);
    await form.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
    const game = fixture.counters().configurations[0]?.find((game) => game.kind === 'dots');
    expect(game).toMatchObject({ mode: 'individual', sweepRule: 'manual-v1' });
    if (game?.kind !== 'dots') throw new Error('Missing fictional common Dots');
    expect(game.specials).toHaveLength(dotsSpecialCatalog.length - 1);
    expect(game.specials).toContainEqual({ kind: 'sandy', units: 3 });
    expect(fixture.counters().writes).toBe(0);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('manual Sweep stays independent of High/Low through save retries and raw-score corrections', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'manual-sweep');
  try {
    await page.setViewportSize({ width: 320, height: 900 });
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    const open = () => openGolferSpecials(form, 'Fictional golfer 2');
    await open();
    const dialog = page.getByRole('group', { name: 'Dots · Fictional golfer 2', exact: true });
    await dialog.getByRole('checkbox', { name: 'Manual Sweep for Fictional golfer 2', exact: true }).check();
    fixture.pauseNextFailure();
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect.poll(() => fixture.counters().requests.length).toBe(1);
    fixture.releaseFailure();
    await expect(form.getByRole('button', { name: 'Save & Next Hole', exact: true })).toBeEnabled();
    await open();
    await expect(dialog.getByRole('checkbox', { name: 'Manual Sweep for Fictional golfer 2', exact: true })).toBeChecked();
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    expect(fixture.counters().requests[1]).toEqual(fixture.counters().requests[0]);
    const result = () => fixture.read().games?.results.find((game) => game.kind === 'dots');
    expect(result()?.players.map((player) => player.totalPoints)).toEqual([0, 2, 0, 0]);
    const saved = fixture.read().cards[0]?.holes[0]?.score.dots;
    await page.getByRole('combobox', { name: 'Jump to hole', exact: true }).selectOption('1');
    await form.getByLabel('Fictional golfer 2 score', { exact: true }).fill('5');
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    expect(result()?.players.map((player) => player.totalPoints)).toEqual([0, 2, 0, 0]);
    expect(fixture.read().cards[0]?.holes[0]?.score.dots).toEqual(saved);
    expect(fixture.counters().writes).toBe(5);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('Wolf High/Low Sweep is opt-in and gives one extra dot to each winning teammate', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'setup-sweep');
  try {
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const form = page.getByRole('form', { name: 'Game settings', exact: true });
    await form.getByRole('combobox', { name: 'Game type', exact: true }).selectOption('wolf');
    const sweep = form.getByLabel('High/Low Sweep · +1 dot per winning teammate', { exact: true });
    await expect(sweep).not.toBeChecked();
    await sweep.check();
    await form.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
    expect(fixture.counters().configurations[0]?.find((game) => game.kind === 'wolf')).toMatchObject({ version: 2, highLowSweep: true });
    const wolfId = dotsPlayers[0];
    const partnerId = dotsPlayers.find((id) => id !== wolfId);
    if (!wolfId || !partnerId) throw new Error('Missing fictional winning side');
    const winning = new Set([wolfId, partnerId]);
    await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
    const entry = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await tapGolfers(entry, namesOf(dotsFixture.cards, dotsPlayers.slice(0, 3)));
    await declarationChip(entry, namesOf(dotsFixture.cards, [partnerId])[0] ?? '').click();
    for (const [index, playerId] of dotsPlayers.entries()) await entry.getByLabel(`Fictional golfer ${String(index + 1)} score`, { exact: true }).fill(winning.has(playerId) ? '3' : '4');
    await entry.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    const players = fixture.read().games?.results.find((game) => game.kind === 'wolf')?.players;
    expect(players).toHaveLength(4);
    expect(players?.map((player) => player.totalPoints)).toEqual(players?.map((player) => winning.has(player.playerId) ? 3 : 0));
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('existing Dots automatically shares one category sweep, removes split-partner bonuses and retains failed correction drafts', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'category-sweeps');
  try {
    await page.setViewportSize({ width: 320, height: 900 });
    const result = () => fixture.read().games?.results.find((game) => game.kind === 'dots');
    expect(result()?.players.map((player) => player.totalPoints)).toEqual([3, 3, 0, 0]);
    expect(result()?.dots?.awards.filter((award) => award.kind === 'category-sweep'))
      .toEqual([expect.objectContaining({ dots: 1, earnedBy: dotsPlayers[0], recipientIds: dotsPlayers.slice(0, 2) })]);
    const original = fixture.read().cards.map((card) => card.holes.map((hole) => hole.score.kind));
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await openSpecialsStep(form);
    await expect(contestChoice(form, 'Long Drive', '1st', 'Fictional golfer 1')).toHaveAttribute('aria-pressed', 'true');
    await contestChoice(form, 'Blue Plate', '1st', 'Fictional golfer 2').click();
    fixture.pauseNextFailure();
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect.poll(() => fixture.counters().requests.length).toBe(1);
    fixture.releaseFailure();
    await expect(form.getByRole('button', { name: 'Save & Next Hole', exact: true })).toBeEnabled();
    await expect(contestChoice(form, 'Blue Plate', '1st', 'Fictional golfer 2')).toHaveAttribute('aria-pressed', 'true');
    expect(result()?.players.slice(0, 2).map((player) => player.totalPoints)).toEqual([3, 3]);
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    expect(fixture.counters().requests[1]).toEqual(fixture.counters().requests[0]);
    expect(fixture.counters().writes).toBe(1);
    expect(result()?.players.slice(0, 2).map((player) => player.totalPoints)).toEqual([2, 2]);
    expect(result()?.dots?.awards.some((award) => award.kind === 'category-sweep')).toBe(false);
    expect(fixture.read().cards.map((card) => card.holes.map((hole) => hole.score.kind))).toEqual(original);
    await page.reload();
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await openGameStandings(page, 'Fictional current Dots');
    const ledger = page.getByRole('region', { name: 'Fictional current Dots results', exact: true });
    await expect(ledger.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Fictional golfer 1', exact: true }) })
      .getByRole('cell').first()).toHaveText('2');
    expect(fixture.counters().pageErrors).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await fixture.close(); }
});

test('existing Dots cards recalculate inclusive String and exclusive Birdie String, including later corrections', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'string-rules');
  try {
    await page.setViewportSize({ width: 320, height: 900 });
    const result = () => fixture.read().games?.results.find((game) => game.kind === 'dots');
    const third = result()?.dots?.holes.find((hole) => hole.number === 3);
    expect(third?.awards.filter((award) => award.earnedBy === dotsPlayers[0]).map((award) => award.kind)).toEqual(['string']);
    expect(third?.awards.filter((award) => award.earnedBy === dotsPlayers[1]).map((award) => award.kind))
      .toEqual(['eagle', 'birdy-string']);
    await page.getByRole('button', { name: 'Scorecards', exact: true }).click();
    const detail = page.getByRole('button', { name: 'Fictional golfer 1, hole 3 dots: 1. Show breakdown', exact: true });
    await expect(detail).toBeVisible();
    // On a narrow screen the scorecard shows initials while the row keeps the full name for screen readers.
    const nameCell = page.locator('.recap-score-row [data-initials]').first();
    await expect(nameCell).toHaveAttribute('data-initials', 'F1');
    expect(await nameCell.evaluate((element) => getComputedStyle(element, '::after').content)).toContain('F1');
    expect((await nameCell.locator('.player-name-full').boundingBox())?.width).toBeLessThanOrEqual(1);
    await expect(page.getByRole('rowheader', { name: /^Fictional golfer 1/ }).first()).toBeVisible();
    const readsBeforeDetail = fixture.counters().roundReads;
    const targetBounds = await detail.boundingBox();
    expect(targetBounds?.height).toBeGreaterThanOrEqual(44);
    await detail.click();
    const popup = page.getByRole('dialog', { name: 'Fictional golfer 1 · Hole 3 dots', exact: true });
    await expect(popup).toContainText('Base 0 · Specials 1 · Total 1');
    await expect(popup).toContainText('String');
    const bounds = await popup.boundingBox();
    const viewport = page.viewportSize();
    if (!bounds || !viewport) throw new Error('Missing dot breakdown viewport');
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
    await popup.getByRole('button', { name: 'Close dot breakdown', exact: true }).click();
    await expect(detail).toBeFocused();
    expect(fixture.counters().roundReads).toBe(readsBeforeDetail);
    expect(fixture.counters().writes).toBe(0);
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await openGameStandings(page, 'Fictional current Dots');
    const ledger = page.getByRole('region', { name: 'Fictional current Dots results', exact: true });
    const points = (name: string) => ledger.getByRole('row').filter({
      has: page.getByRole('rowheader', { name, exact: true }),
    }).getByRole('cell').first();
    await expect(points('Fictional golfer 1')).toHaveText('3');
    await expect(points('Fictional golfer 2')).toHaveText('11');
    await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
    await page.getByRole('combobox', { name: 'Jump to hole', exact: true }).selectOption('4');
    const fourth = page.getByRole('form', { name: 'Group 1 hole 4 entry', exact: true });
    await fourth.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    await fourth.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 5 entry', exact: true })).toBeVisible();
    expect(result()?.players.slice(0, 2).map((player) => player.totalPoints)).toEqual([4, 12]);
    expect(result()?.dots?.holes.find((hole) => hole.number === 4)?.awards
      .filter((award) => award.earnedBy === dotsPlayers[1]).map((award) => award.kind)).toEqual(['string']);
    await page.getByRole('combobox', { name: 'Jump to hole', exact: true }).selectOption('2');
    const correction = page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true });
    await correction.getByLabel('Fictional golfer 1 score', { exact: true }).fill('6');
    await correction.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 3 entry', exact: true })).toBeVisible();
    expect(result()?.players.slice(0, 2).map((player) => player.totalPoints)).toEqual([0, 12]);
    expect(fixture.counters().writes).toBe(5);
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await openGameStandings(page, 'Fictional current Dots');
    await expect(points('Fictional golfer 1')).toHaveText('0');
    expect(fixture.counters().pageErrors).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await fixture.close(); }
});

test('ordinary Dots shares called Paree/Murphy UX, birdie targets and presses without extra declaration saves', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'called-targets');
  try {
    await page.setViewportSize({ width: 320, height: 900 });
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    const open = () => openGolferSpecials(form, 'Fictional golfer 2');
    await open();
    const dialog = page.getByRole('group', { name: 'Dots · Fictional golfer 2', exact: true });
    await dialog.getByRole('checkbox', { name: 'Murphy called · Fictional golfer 2', exact: true }).check();
    await dialog.getByRole('checkbox', { name: 'Murphy for birdie · Fictional golfer 2', exact: true }).check();
    const increase = dialog.getByRole('button', { name: 'Increase Murphy stakes · Fictional golfer 2', exact: true });
    await increase.click(); await increase.click(); await expect(increase).toBeDisabled();
    await dialog.getByRole('checkbox', { name: 'Paree called · Fictional golfer 2', exact: true }).check();
    await dialog.getByRole('button', { name: 'Increase Sandy for Fictional golfer 2', exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'Poley for Fictional golfer 2', exact: true }).check();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    fixture.pauseNextFailure();
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect.poll(() => fixture.counters().requests.length).toBe(1);
    await expect(form.getByRole('button', { name: 'Save & Next Hole', exact: true })).toBeDisabled();
    fixture.releaseFailure();
    await expect(form.getByRole('button', { name: 'Save & Next Hole', exact: true })).toBeEnabled();
    expect(fixture.counters().writes).toBe(0);
    await open();
    await expect(dialog.getByRole('checkbox', { name: 'Murphy for birdie · Fictional golfer 2', exact: true })).toBeChecked();
    await expect(dialog.getByLabel('Murphy stakes · Fictional golfer 2', { exact: true })).toHaveText('×3');
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    expect(fixture.counters().requests[1]).toEqual(fixture.counters().requests[0]);
    const result = () => fixture.read().games?.results.find((game) => game.kind === 'dots');
    expect(result()?.players.map((player) => player.totalPoints)).toEqual([3, 3, 3, 3]);
    const canonical = fixture.read().cards[0]?.holes.find((hole) => hole.number === 1)?.score.dots;
    expect(canonical?.[0]?.players[0]?.calls).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'murphy', result: 'pending', murphyTarget: 'birdie', murphyPresses: 2 }),
      expect.objectContaining({ kind: 'paree', result: 'pending', pareeTarget: 'par' }),
    ]));
    await page.reload();
    await page.getByRole('combobox', { name: 'Jump to hole', exact: true }).selectOption('1');
    await open();
    await expect(dialog.getByRole('checkbox', { name: 'Paree called · Fictional golfer 2', exact: true })).toBeChecked();
    await expect(dialog.getByLabel('Murphy stakes · Fictional golfer 2', { exact: true })).toHaveText('×3');
    await backToScores(form);
    await form.getByLabel('Fictional golfer 2 score', { exact: true }).fill('3');
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    expect(result()?.players.map((player) => player.totalPoints)).toEqual([0, 6, 0, 0]);
    expect(fixture.read().cards[0]?.holes.find((hole) => hole.number === 1)?.score.dots).toEqual(canonical);
    expect(fixture.counters().writes).toBe(5);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

for (const count of [1, 2, 3] as const) {
  test(`individual Dots saves and scores ${String(count)} players without teams or imaginary opponents`, async ({ page }, testInfo) => {
    const scenario = count === 1 ? 'individual-1' : count === 2 ? 'individual-2' : 'individual-3';
    const fixture = await openDotsFixture(page, testInfo, scenario);
    try {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      await page.getByRole('button', { name: 'Add game', exact: true }).click();
      const editor = page.getByRole('form', { name: 'Game settings', exact: true });
      await editor.getByRole('combobox', { name: 'Dots playing group', exact: true }).selectOption('1');
      await clearSpecials(editor);
      await expect(dotsModeChoice(editor, 'individual')).toBeChecked();
      await expect(dotsModeChoice(editor, 'fixed')).toBeDisabled();
      await expect(dotsModeChoice(editor, 'linked')).toBeDisabled();
      await editor.getByLabel('Sandy', { exact: true }).check();
      if (count === 1) {
        await expect(editor.getByLabel('$ per dot difference', { exact: true })).toHaveCount(0);
        await expect(editor).toContainText('Solo stats only');
      } else {
        await editor.getByLabel('$ per dot difference', { exact: true }).fill('.50');
      }
      await editor.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      expect(fixture.counters().configurations[0]?.find((game) => game.kind === 'dots')).toMatchObject({
        mode: 'individual', playerIds: dotsPlayers.slice(0, count), stakeMinor: count === 1 ? null : 50,
      });
      await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
      const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
      await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
      await openGolferSpecials(form, 'Fictional golfer 1');
      const dialog = form.getByRole('group', { name: 'Dots · Fictional golfer 1', exact: true });
      await dialog.getByRole('button', { name: 'Increase Sandy for Fictional golfer 1', exact: true }).click();
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
      expect(fixture.counters().writes).toBe(count);
      const result = fixture.read().games?.results.find((game) => game.kind === 'dots');
      expect(result?.players.map((player) => player.totalPoints)).toEqual([1, ...Array.from({ length: count - 1 }, () => 0)]);
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      const settlement = page.getByRole('region', { name: 'Group 1 Dots · Individual internal settlement', exact: true });
      await expect(settlement.locator('.internal-settlement-list > li')).toHaveCount(count);
      if (count === 1) {
        await expect(settlement).toContainText('Solo stats only · No money');
        await expect(settlement.getByText('Rate and settlement method', { exact: true })).toHaveCount(0);
      } else {
        await expect(settlement.locator('.internal-settlement-list > li').first().locator('summary'))
          .toContainText(count === 2 ? '+$0.50' : '+$1.00');
      }
      for (const theme of ['light', 'dark']) {
        await page.evaluate((value) => { document.documentElement.dataset.theme = value; document.documentElement.style.fontSize = '125%'; }, theme);
        await narrowControls(page, settlement);
      }
      expect(fixture.counters().pageErrors).toEqual([]);
    } finally { await fixture.close(); }
  });
}

test('Dots setup stays compact and selects all compatible specials without losing custom units', async ({ page }, testInfo) => {
  test.setTimeout(30000);
  const fixture = await openDotsFixture(page, testInfo);
  try {
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Game settings', exact: true });
    await editor.getByRole('combobox', { name: 'Dots playing group', exact: true }).selectOption('1');
    await clearSpecials(editor);
    await editor.getByLabel('Sandy', { exact: true }).check();
    await setSpecialUnits(page, editor, 'Sandy', '3');
    await editor.getByRole('button', { name: 'Select all', exact: true }).click();
    await expect(editor.getByRole('button', { name: 'Select all', exact: true })).toBeDisabled();
    await expectSpecialUnits(editor, 'Sandy', 3);
    await expect(editor.getByLabel('Sweep · Automatic', { exact: true })).not.toBeChecked();
    await expect(editor.getByLabel('Assassin · Automatic', { exact: true })).not.toBeChecked();
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
        document.documentElement.style.fontSize = '125%';
      }, theme);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await narrowControls(page, editor);
        const grid = await specialsGridLayout(editor);
        for (const chip of grid.chips) {
          expect(chip.name.height).toBeGreaterThanOrEqual(44);
          expect(chip.units.width).toBeGreaterThanOrEqual(44);
          expect(chip.units.height).toBeGreaterThanOrEqual(44);
          expect(chip.labelFits, chip.text).toBe(true);
          expect(chip.right).toBeLessThanOrEqual(grid.right + 0.5);
        }
        // Three even columns at every width, and every chip the same size. Only enlarged text on the narrowest
        // screen may let a long name take a third line, and then the whole name still shows.
        expect(new Set(grid.chips.map((chip) => Math.round(chip.left))).size).toBe(3);
        expect(new Set(grid.chips.map((chip) => Math.round(chip.width))).size).toBe(1);
        for (const chip of grid.chips) expect(chip.labelShown, chip.text).toBe(true);
        if (width !== 320) expect(new Set(grid.chips.map((chip) => Math.round(chip.height))).size).toBe(1);
        if (testInfo.project.name === 'desktop-chromium' && width !== 320) {
          await editor.locator('.dots-settings').screenshot({
            path: `coverage/dots-setup-${theme}-${width === 390 ? 'phone' : 'desktop'}.png`,
          });
        }
      }
    }
    expect(fixture.counters().configWrites).toBe(0);
    await editor.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
    const game = fixture.counters().configurations[0]?.find((game) => game.kind === 'dots');
    expect(game?.specials.find((special) => special.kind === 'sandy')?.units).toBe(3);
    expect(fixture.counters().configWrites).toBe(1);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('the specials value sheet works from the keyboard at 320px and 125% text', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo);
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Game settings', exact: true });
    await editor.getByRole('combobox', { name: 'Dots playing group', exact: true }).selectOption('1');
    await clearSpecials(editor);
    await editor.getByLabel('Birdie · Automatic', { exact: true }).check();
    const number = specialUnitsButton(editor, 'Birdie');
    await number.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Birdie pays', exact: true });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: 'Birdie pays', exact: true })).toBeFocused();
    // Every sheet control is a 44px target and the sheet never widens the page.
    const sizes = await sheet.getByRole('button').evaluateAll((buttons) => buttons.map((button) => {
      const box = button.getBoundingClientRect();
      return { name: button.textContent, width: box.width, height: box.height, right: box.right };
    }));
    for (const size of sizes) {
      expect(size.height, size.name).toBeGreaterThanOrEqual(44);
      expect(size.width, size.name).toBeGreaterThanOrEqual(44);
      expect(size.right, size.name).toBeLessThanOrEqual(320);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    // Tab stays inside the sheet, and the focused control shows a ring.
    const reset = sheet.getByRole('button', { name: 'Reset to 2', exact: true });
    await reset.focus();
    await page.keyboard.press('Tab');
    const cancel = sheet.getByRole('button', { name: 'Cancel', exact: true });
    await expect(cancel).toBeFocused();
    expect(await cancel.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
    // The sheet moves Tab itself, so WebKit, which leaves buttons out of its own Tab order, still reaches +.
    await sheet.getByLabel('Birdie dots', { exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(sheet.getByRole('button', { name: 'One dot more', exact: true })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(sheet.getByLabel('Birdie dots', { exact: true })).toHaveValue('3');
    if (testInfo.project.name !== 'desktop-chromium') await page.screenshot({ path: testInfo.outputPath('specials-sheet-320.png') });
    // Esc leaves the value as it was and returns focus to the number.
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(number).toBeFocused();
    await expectSpecialUnits(editor, 'Birdie', 2);
    await setSpecialUnits(page, editor, 'Birdie', '3');
    await expectSpecialUnits(editor, 'Birdie', 3);
    // A very large but valid value stays inside its chip.
    await setSpecialUnits(page, editor, 'Birdie', '1000000');
    const chip = editor.locator('.dots-chip').filter({ has: page.getByRole('button', { name: /^Change Birdie dots/ }) });
    const fits = await chip.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const number = element.querySelector('.dots-chip-number')?.getBoundingClientRect();
      return number !== undefined && number.left >= box.left - 0.5 && number.right <= box.right + 0.5;
    });
    expect(fits).toBe(true);
    expect(fixture.counters().configWrites).toBe(0);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('the specials value sheet keeps the value and "dots" on one line inside the box at 320px and 125% text', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo);
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Game settings', exact: true });
    await editor.getByRole('combobox', { name: 'Dots playing group', exact: true }).selectOption('1');
    await clearSpecials(editor);
    await editor.getByLabel('Birdie · Automatic', { exact: true }).check();
    await specialUnitsButton(editor, 'Birdie').click();
    const sheet = page.getByRole('dialog', { name: 'Birdie pays', exact: true });
    await expect(sheet).toBeVisible();
    // Squeezed, "dots" once wrapped onto two lines as "dot" and "s".
    for (const value of ['5', '10']) {
      await sheet.getByRole('button', { name: value, exact: true }).click();
      const fit = await sheet.locator('.special-sheet-number').evaluate((label) => {
        const box = label.getBoundingClientRect();
        const unit = label.querySelector('span');
        const input = label.querySelector('input');
        return { unitRight: unit?.getBoundingClientRect().right ?? Infinity, inner: box.right - 3,
          unitLines: unit ? Math.round(unit.getBoundingClientRect().height / parseFloat(getComputedStyle(unit).lineHeight)) : 0,
          digitsFit: input ? input.scrollWidth <= input.clientWidth : false };
      });
      expect(fit.unitRight, value).toBeLessThanOrEqual(fit.inner);
      expect(fit.unitLines, value).toBe(1);
      expect(fit.digitsFit, value).toBe(true);
    }
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('3s explicitly selects SO for net High/Low while keeping touch setup and gross specials', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'setup-high-low');
  try {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await page.getByRole('button', { name: 'Add game', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Game settings', exact: true });
    await editor.getByRole('combobox', { name: 'Dots playing group', exact: true }).selectOption('1');
    await clearSpecials(editor);
    await chooseDotsMode(editor, 'rotating-3');
    const enabled = editor.getByRole('checkbox', { name: 'Net High/Low', exact: true });
    await enabled.focus();
    await enabled.press('Space');
    await expect(enabled).toBeChecked();
    await expect(enabled).toBeFocused();
    await expect(editor.getByRole('radio', { name: 'Full handicap', exact: true })).toBeChecked();
    await editor.getByRole('radio', { name: 'Strokes off low', exact: true }).check();
    await expect(editor.getByText(/Specials still use gross scores/)).toBeVisible();
    await narrowControls(page, editor);
    await editor.getByRole('button', { name: 'Save game', exact: true }).click();
    await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
    expect(fixture.counters().configurations[0]?.find((game) => game.kind === 'dots')).toMatchObject({
      version: 2, mode: 'rotating', rotationHoles: 3, highLow: { version: 1, handicapRule: 'group-low-v1' },
    });
    await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
    await expect(page.getByText('Tap: Dots P1', { exact: true })).toBeVisible();
    expect(fixture.counters().writes).toBe(0);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('3s saves first-tee order and net High/Low once with acknowledged combined standings', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'rotating-high-low');
  try {
    await page.setViewportSize({ width: 390, height: 900 });
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await tapGolfers(form, namesOf(dotsFixture.cards, dotsPlayers.slice(0, 3)));
    for (const index of dotsPlayers.keys()) {
      await form.getByLabel(`Fictional golfer ${String(index + 1)} score`, { exact: true }).fill(index < 2 ? '3' : '5');
    }
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })).toBeVisible();
    const result = fixture.read().games?.results.find((game) => game.kind === 'dots');
    expect(result?.dotsHighLow?.players.map((player) => player.totalPoints)).toEqual([2, 2, 0, 0]);
    expect(result?.dots?.players.map((player) => player.totalPoints)).toEqual([0, 0, 0, 0]);
    expect(result?.players.map((player) => player.totalPoints)).toEqual([2, 2, 0, 0]);
    expect(fixture.counters().writes).toBe(4);
    const reads = fixture.counters().roundReads;
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await openGameStandings(page, 'Fictional rotating Dots');
    await expect(page.getByRole('table', { name: 'Saved High/Low and special dots', exact: true })).toBeVisible();
    expect(fixture.counters().roundReads).toBe(reads);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('Wolf chooses named rotation on the first played tee before declaring, then keeps the saved order', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'wolf-first-tee');
  try {
    await page.setViewportSize({ width: 320, height: 900 });
    const form = page.getByRole('form', { name: 'Group 1 hole 5 entry', exact: true });
    await expect(form.getByText('Tap: First Wolf', { exact: true })).toBeVisible();
    await expect(declarationChip(form, 'Blind ×2')).toBeDisabled();
    const order = [...dotsPlayers].reverse();
    await tapGolfers(form, namesOf(dotsFixture.cards, order.slice(0, 3)));
    await expect(form.getByText('Wolf: Fictional golfer 4 · Tees last', { exact: true })).toBeVisible();
    await declarationChip(form, namesOf(dotsFixture.cards, [dotsPlayers[0] ?? ''])[0] ?? '').click();
    await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
    await narrowControls(page, form);
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    const next = page.getByRole('form', { name: 'Group 1 hole 6 entry', exact: true });
    await expect(next).toBeVisible();
    await expect(orderPicker(next)).toHaveCount(0);
    // Once saved, the order shows on the Games view, not on later holes.
    await expect(next.getByText(/Wolf order|Wolf rotation/)).toHaveCount(0);
    await expect(next.getByText('Wolf: Fictional golfer 3 · Tees last', { exact: true })).toBeVisible();
    expect(fixture.counters().requests[0]?.score.wolf?.[0]).toMatchObject({
      number: 5, order: { playerIds: order }, choice: { mode: 'partner', partnerId: dotsPlayers[0] },
    });
    expect(fixture.counters().writes).toBe(4);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

for (const rotationHoles of [3, 6] as const) {
  test(`new Dots setup offers the ${String(rotationHoles)}-hole rotating format with authoritative API support`, async ({ page }, testInfo) => {
    const fixture = await openDotsFixture(page, testInfo);
    try {
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      await page.getByRole('button', { name: 'Add game', exact: true }).click();
      const editor = page.getByRole('form', { name: 'Game settings', exact: true });
      await editor.getByRole('combobox', { name: 'Dots playing group', exact: true }).selectOption('1');
      await clearSpecials(editor);
      await chooseDotsMode(editor, `rotating-${String(rotationHoles)}`);
      await editor.getByLabel('Sandy', { exact: true }).check();
      await editor.getByLabel('$ per dot difference', { exact: true }).fill('.50');
      await editor.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      expect(fixture.counters().configurations[0]?.find((game) => game.kind === 'dots')).toMatchObject({
        version: 2, mode: 'rotating', rotationHoles, stakeMinor: 50,
      });
      await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
      await expect(page.getByText('Tap: Dots P1', { exact: true })).toBeVisible();
      expect(fixture.counters().writes).toBe(0);
    } finally { await fixture.close(); }
  });

  test(`first-hole order shares Dots with the saved partners and rotates every ${String(rotationHoles)} holes`, async ({ page }, testInfo) => {
    test.setTimeout(30000);
    const fixture = await openDotsFixture(page, testInfo, rotationHoles === 3 ? 'rotating-3' : 'rotating-6');
    try {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.style.fontSize = '125%';
      });
      let form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
      const initialOrder = await form.getByRole('region', { name: 'Fictional rotating Dots partner rotation', exact: true }).boundingBox();
      const scoreFields = await form.getByLabel('Fictional golfer 1 score', { exact: true }).boundingBox();
      if (!initialOrder || !scoreFields) throw new Error('Missing fictional initial team controls');
      expect(initialOrder.y + initialOrder.height).toBeLessThanOrEqual(scoreFields.y);
      const order = [dotsPlayers[0], dotsPlayers[2], dotsPlayers[1], dotsPlayers[3]];
      await tapGolfers(form, namesOf(dotsFixture.cards, order.slice(0, 3)));
      const stageSandy = async (target: Locator) => {
        await openGolferSpecials(target, 'Fictional golfer 1');
        const dialog = target.getByRole('group', { name: 'Dots · Fictional golfer 1', exact: true });
        await expect(dialog.getByRole('checkbox', { name: /Birdie|Eagle|String|Assassin|Sweep/ })).toHaveCount(0);
        expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        expect((await dialog.locator('.dots-count-control > span').boundingBox())?.height).toBeLessThanOrEqual(32);
        for (const choice of await dialog.locator('.dots-special-choice').all()) {
          expect((await choice.boundingBox())?.height).toBeGreaterThanOrEqual(44);
          expect(await choice.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        }
        await dialog.getByRole('button', { name: 'Increase Sandy for Fictional golfer 1', exact: true }).click();
        if (testInfo.project.name === 'desktop-chromium' && rotationHoles === 3 && fixture.counters().writes === 0) {
          await dialog.screenshot({ path: 'coverage/dots-quick-entry-dark-phone.png' });
        }
      };
      await stageSandy(form);
      await backToScores(form);
      await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
      expect(fixture.counters().writes).toBe(0);
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Hole 2', exact: true })).toBeVisible();
      expect(fixture.counters().writes).toBe(4);
      expect(fixture.counters().requests[0]?.score.dots?.[0]?.rotation?.playerIds).toEqual(order);
      let result = fixture.read().games?.results.find((result) => result.gameId === '00000000-0000-4000-8000-000000000962')?.dots;
      expect(result?.players.map((player) => player.totalPoints)).toEqual([1, 0, 1, 0]);
      await page.getByRole('combobox', { name: 'Jump to hole', exact: true }).selectOption(String(rotationHoles + 1));
      form = page.getByRole('form', { name: `Group 1 hole ${String(rotationHoles + 1)} entry`, exact: true });
      await expect(orderPicker(form)).toHaveCount(0);
      await expect(form.getByText('Saved teams · Fictional golfer 1 + Fictional golfer 2 vs Fictional golfer 3 + Fictional golfer 4', { exact: true })).toBeVisible();
      await expect(form.getByText('Preview partner cycle', { exact: true })).toHaveCount(0);
      await expect(form.getByText(/Cycle starts on hole/)).toHaveCount(0);
      await stageSandy(form);
      await backToScores(form);
      await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect(page.getByRole('heading', { name: `Hole ${String(rotationHoles + 2)}`, exact: true })).toBeVisible();
      result = fixture.read().games?.results.find((result) => result.gameId === '00000000-0000-4000-8000-000000000962')?.dots;
      expect(result?.players.map((player) => player.totalPoints)).toEqual([2, 1, 1, 0]);
      expect(result?.holes.find((hole) => hole.number === 1)?.points.map((player) => player.dots)).toEqual([1, 0, 1, 0]);
      await narrowControls(page, page.getByRole('form', {
        name: `Group 1 hole ${String(rotationHoles + 2)} entry`, exact: true,
      }));
      expect(fixture.counters().pageErrors).toEqual([]);
    } finally { await fixture.close(); }
  });
}

test('per-golfer special choices prevent hard conflicts but allow Walk with a warning', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'rotating-3');
  try {
    await openGolferSpecials(page, 'Fictional golfer 1');
    const dialog = page.getByRole('group', { name: 'Dots · Fictional golfer 1', exact: true });
    await dialog.getByRole('checkbox', { name: 'Hogan for Fictional golfer 1', exact: true }).check();
    await expect(dialog.getByRole('checkbox', { name: 'Seve for Fictional golfer 1', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('checkbox', { name: 'Chippy for Fictional golfer 1', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Call Murphy · Fictional golfer 1', exact: true })).toBeDisabled();
    await dialog.getByRole('checkbox', { name: 'Walk for Fictional golfer 1', exact: true }).check();
    await expect(dialog.getByRole('note')).toContainText('This combination is allowed.');
    await dialog.getByRole('checkbox', { name: 'Hogan for Fictional golfer 1', exact: true }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Poley for Fictional golfer 1', exact: true }).check();
    await expect(dialog.getByRole('checkbox', { name: 'Dime for Fictional golfer 1', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('checkbox', { name: 'Super Dime for Fictional golfer 1', exact: true })).toBeDisabled();
    expect(fixture.counters().writes).toBe(0);
  } finally { await fixture.close(); }
});

for (const [theme, mode] of [['light', 'individual'], ['dark', 'fixed']] as const) {
  // Split in two so neither half runs near the WebKit limit on a slow CI runner: this one saves the game, the next
  // starts from the same saved game for the staged retry and settlement.
  test(`separate Dots ${mode} setup saves at narrow ${theme}`, async ({ page }, testInfo) => {
    const fixture = await openDotsFixture(page, testInfo);
    try {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; document.documentElement.style.fontSize = '125%'; }, theme);
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Edit Fictional Skins', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Add game', exact: true }).click();
      const editor = page.getByRole('form', { name: 'Game settings', exact: true });
      await expect(editor.getByRole('combobox', { name: 'Game type', exact: true })).toHaveValue('dots');
      await expect(editor.locator('option[value="skins"]')).toHaveCount(0);
      await editor.getByRole('combobox', { name: 'Dots playing group', exact: true }).selectOption('1');
      await clearSpecials(editor);
      await chooseDotsMode(editor, mode);
      // A new Dots game's default name follows its mode.
      const modeName = mode === 'fixed' ? 'Dots · Fixed partners' : 'Dots · Individual';
      await editor.getByLabel('$ per dot difference', { exact: true }).fill('.50');
      await editor.getByLabel('Sandy', { exact: true }).check();
      await editor.getByLabel('Paree', { exact: true }).check();
      await expect(editor.getByLabel('Sweep · Automatic', { exact: true })).toBeDisabled();
      if (mode === 'individual') await expect(editor.getByLabel('Assassin · Automatic', { exact: true })).toBeDisabled();
      else {
        await expect(editor.getByRole('combobox', { name: 'Team 1 golfer 1', exact: true })).toHaveValue(dotsPlayers[0] ?? '');
        await expect(editor.getByRole('combobox', { name: 'Team 2 golfer 1', exact: true })).toHaveValue(dotsPlayers[2] ?? '');
      }
      await narrowControls(page, editor);
      await editor.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      expect(fixture.counters().configWrites).toBe(1);
      const configured = fixture.counters().configurations[0]?.find((game) => game.kind === 'dots');
      expect(configured).toMatchObject({ kind: 'dots', mode, stakeMinor: 50 });
      // The settlement test starts from this exact game, so setup must save every field of it: specials, units,
      // players and partner order.
      expect(configured).toEqual(separateDotsGame(mode, configured?.id ?? ''));
      const results = page.getByRole('region', { name: `${modeName} results`, exact: true });
      await openGameStandings(page, modeName);
      await expect(results.getByRole('row', { name: /Fictional golfer 1/ }).getByRole('cell').first()).toHaveText('—');
      expect(fixture.counters().pageErrors).toEqual([]);
    } finally { await fixture.close(); }
  });

  test(`separate Dots ${mode} staged retry and saved settlement at narrow ${theme}`, async ({ page }, testInfo) => {
    const fixture = await openDotsFixture(page, testInfo, mode === 'fixed' ? 'separate-fixed' : 'separate-individual');
    try {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; document.documentElement.style.fontSize = '125%'; }, theme);
      const modeName = mode === 'fixed' ? 'Dots · Fixed partners' : 'Dots · Individual';
      const results = page.getByRole('region', { name: `${modeName} results`, exact: true });
      const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
      const controls = form.locator(':scope > div > .round-game-hole-controls');
      expect(await form.evaluate((element) => element.querySelector('form'))).toBeNull();
      // Specials wait for the second step: the scores step has no Dots buttons or group choices.
      await expect(form.locator('.dots-entry')).toHaveCount(0);
      await expect(controls).toHaveCount(0);
      await expect(form.locator('button[type="submit"], button:not([type])')).toHaveCount(1);
      await stageSpecials(form);
      await expect(form.locator('.group-entry-rows')).toHaveCount(0);
      await narrowControls(page, controls);
      expect(fixture.counters().writes).toBe(0);
      await backToScores(form);
      await page.getByRole('button', { name: 'Next hole', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Hole 1', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      await openGameStandings(page, modeName);
      await expect(results.getByRole('row', { name: /Fictional golfer 1/ }).getByRole('cell').first()).toHaveText('—');
      await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
      const rawScores = form.locator('.entry-value input');
      await expect(rawScores).toHaveCount(4);
      await form.getByRole('button', { name: 'Par for blanks', exact: true }).click();
      for (const input of await rawScores.all()) await expect(input).toHaveValue('4');
      fixture.pauseNextFailure();
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect.poll(() => fixture.counters().requests.length).toBe(1);
      await expect(form.getByRole('button', { name: 'Save & Next Hole', exact: true })).toBeDisabled();
      await expect(form.getByRole('button', { name: 'Next: specials', exact: true })).toBeDisabled();
      expect(fixture.counters().writes).toBe(0);
      await expect(page.getByRole('heading', { name: 'Hole 1', exact: true })).toBeVisible();
      fixture.releaseFailure();
      await expect(form.getByRole('button', { name: 'Save & Next Hole', exact: true })).toBeEnabled();
      await openGolferSpecials(form, 'Fictional golfer 1');
      const dialog = form.getByRole('group', { name: 'Dots · Fictional golfer 1', exact: true });
      await expect(dialog.getByLabel('Sandy count · Fictional golfer 1', { exact: true })).toHaveValue('3');
      const failed = fixture.counters().requests[0];
      expect(failed?.score.dots?.[0]?.players.flatMap((player) => player.calls.map((call) => call.result))).toEqual(['success', 'failure']);
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Hole 2', exact: true })).toBeVisible();
      expect(fixture.counters().writes).toBe(4);
      expect(fixture.counters().requests[1]).toEqual(failed);
      expect(fixture.counters().requests[0]?.playerId).toBe(dotsPlayers[0]);
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      await openGameStandings(page, modeName);
      await expect(results.getByRole('row', { name: /Fictional golfer 1/ }).getByRole('cell').first()).toHaveText(mode === 'individual' ? '5' : '4');
      const settlement = page.getByRole('region', { name: `Group 1 ${modeName} internal settlement`, exact: true });
      await expect(settlement).toContainText('Provisional settlement · Not paid');
      await expect(settlement.locator('.internal-settlement-list > li').filter({ has: page.getByText('Fictional golfer 1', { exact: true }) }).locator('summary'))
        .toContainText(mode === 'individual' ? '+$6.50' : '+$3.00');
      await expect(settlement.getByText('Rate and settlement method').locator('..')).not.toHaveAttribute('open', '');
      await settlement.getByText('Rate and settlement method').click();
      await expect(settlement).toContainText(mode === 'individual' ? 'Total to settle: $6.50' : 'Total to settle: $6.00');
      await expect(results.getByText('Saved award explanations and score evidence', { exact: true })).toHaveCount(0);
      for (const record of failed?.score.dots ?? []) for (const player of record.players) for (const call of player.calls) {
        await expect(results).not.toContainText(call.id);
      }
      await narrowControls(page, page.getByRole('region', { name: 'Round games', exact: true }));
      expect(fixture.counters().pageErrors).toEqual([]);
    } finally { await fixture.close(); }
  });
}

test('a picked partner can decline the Wolf and play alone for double', async ({ page }, testInfo) => {
  const fixture = await openDotsFixture(page, testInfo, 'linked');
  try {
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    const declined = declarationChip(form, 'Solo ×2');
    await expect(declined).toHaveCount(0);
    await declarationChip(form, 'Fictional golfer 2').click();
    await declined.click();
    await expect(pickedDeclarationChip(form)).toHaveAccessibleName('Solo ×2, declined');
    await expect(wolfDeclaration(form)).toContainText(
      'Fictional golfer 2 alone vs Fictional golfer 1, Fictional golfer 3, Fictional golfer 4 · ×2');
    // Every chip keeps the same size, also the one that appears after a partner is picked.
    const sizes = await wolfDeclaration(form).getByRole('button').evaluateAll((chips) =>
      chips.map((chip) => [Math.round(chip.getBoundingClientRect().width), Math.round(chip.getBoundingClientRect().height)].join('x')));
    expect(new Set(sizes).size).toBe(1);
    const clipped = await wolfDeclaration(form).locator('.wolf-declaration-chip > span').evaluateAll((lines) =>
      lines.filter((line) => line.scrollHeight > line.clientHeight + 1 || line.scrollWidth > line.clientWidth + 1)
        .map((line) => line.textContent));
    expect(clipped).toEqual([]);
    await wolfDeclaration(form).screenshot({ path: testInfo.outputPath('declined.png') });

    await stageSpecials(form);
    await backToScores(form);
    for (const input of await form.locator('.group-entry-rows input[inputmode="numeric"]').all()) await input.fill('4');
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hole 2', exact: true })).toBeVisible();
    // The decliner took a solo turn; the Wolf still owes one.
    const turns = page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true }).getByLabel('Saved solo Wolf turns');
    await expect(turns).not.toContainText('Fictional golfer 2');
    await expect(turns).toContainText('Fictional golfer 1');
    expect(fixture.counters().requests[0]?.score.wolf).toMatchObject([{ choice: { mode: 'declined', partnerId: dotsPlayers[1] } }]);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('linked earned Wolf and Dots retain separate ledgers and one individual settlement', async ({ page }, testInfo) => {
  test.setTimeout(30000);
  const fixture = await openDotsFixture(page, testInfo, 'linked');
  try {
    expect(fixture.counters().roundReads).toBe(1);
    expect(fixture.counters().roundReadFormats).toEqual(['lean']);
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    const declaration = wolfDeclaration(form);
    const declarationBox = await declaration.boundingBox();
    const scoreBox = await form.locator('.entry-value input').first().boundingBox();
    expect(declarationBox && scoreBox && declarationBox.y < scoreBox.y).toBe(true);
    await expect(declaration.getByRole('button', { name: 'Fictional golfer 2', exact: true })).toHaveCount(1);
    await expect(declaration.getByRole('button', { name: /Partner:|immediately after/ })).toHaveCount(0);
    await expect(form.getByLabel('Saved solo Wolf turns')).toContainText('Fictional golfer 1');
    await declarationChip(form, 'PIG ×3').click();
    await expect(form.getByLabel('Saved solo Wolf turns')).toContainText('Fictional golfer 1');
    await expect(form.getByRole('combobox', { name: 'Wolf match outcome', exact: true })).toHaveCount(0);
    await stageSpecials(form);
    await backToScores(form);
    for (const input of await form.locator('.group-entry-rows input[inputmode="numeric"]').all()) await input.fill('4');
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hole 2', exact: true })).toBeVisible();
    await expect(page.getByRole('form', { name: 'Group 1 hole 2 entry', exact: true })
      .getByLabel('Saved solo Wolf turns')).not.toContainText('Fictional golfer 1');
    expect(fixture.counters().requests[0]?.score).toMatchObject({ dots: [{ players: [{ counts: { sandy: 3 } }, {}] }], wolf: [{ choice: { mode: 'pig' } }] });
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await openGameStandings(page, 'Fictional earned Wolf');
    await openGameStandings(page, 'Fictional linked specials');
    await expect(page.getByRole('region', { name: 'Fictional earned Wolf results', exact: true }).getByRole('columnheader', { name: 'Earned dots', exact: true })).toBeVisible();
    const results = page.getByRole('region', { name: 'Fictional linked specials results', exact: true });
    await expect(results.getByRole('row', { name: /Fictional golfer 1/ }).getByRole('cell').first()).toHaveText('15');
    const settlement = page.getByRole('region', { name: 'Group 1 Fictional earned Wolf + Fictional linked specials internal settlement', exact: true });
    await expect(settlement).toHaveCount(1);
    await expect(settlement.locator('.internal-settlement-list > li').filter({ has: page.getByText('Fictional golfer 1', { exact: true }) }).locator('summary'))
      .toContainText('+$22.50');
    expect(fixture.read().internalSettlements).toHaveLength(1);
    expect(fixture.read().internalSettlements?.[0]?.gameIds).toHaveLength(2);
    await page.getByRole('button', { name: 'Leaderboard', exact: true }).click();
    const leaderboard = page.getByRole('region', { name: 'Round leaderboard', exact: true });
    const leaderboardGame = leaderboard.getByRole('combobox', { name: 'Leaderboard game' });
    await leaderboardGame.selectOption({ label: 'Fictional earned Wolf + Fictional linked specials · Group 1 · Combined' });
    await expect(leaderboardGame).toHaveValue(/^combined:/);
    const combined = leaderboard.getByRole('list', { name: 'Combined standings', exact: true });
    await expect(combined.locator(':scope > li')).toHaveCount(4);
    await expect(combined.locator(':scope > li').first()).toContainText('+$22.50');
    await narrowControls(page, leaderboard);
    if (testInfo.project.name === 'iphone-16-pro-webkit') await leaderboard.screenshot({ path: 'coverage/mobile-combined-leaderboard.png' });
    // The scorecard opens on the same combined total as the Board.
    await page.getByRole('button', { name: 'Scorecards', exact: true }).click();
    const scorecards = page.getByRole('region', { name: 'Round scorecards', exact: true });
    await expect(scorecards.getByRole('combobox', { name: 'Game', exact: true })).toHaveValue(/^combined:/);
    await expect(scorecards.getByRole('row', { name: 'Fictional golfer 1 · Fictional earned Wolf + Fictional linked specials dots' }).first()
      .getByRole('cell').first()).toHaveText('15');
    await narrowControls(page, scorecards);
    await scorecards.screenshot({ path: testInfo.outputPath('combined-scorecard.png') });
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});

test('older API capabilities keep Dots and earned Wolf readonly without disabling ordinary raw entry', async ({ page }, testInfo) => {
  test.setTimeout(30000);
  const fixture = await openDotsFixture(page, testInfo, 'old-api');
  try {
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await expect(declarationChip(form, 'Blind ×2')).toBeDisabled();
    const linked = await openGolferSpecials(form, 'Fictional golfer 1');
    await expect(linked.getByRole('button', { name: 'Increase Sandy for Fictional golfer 1', exact: true })).toBeDisabled();
    await backToScores(form);
    await expect(form.getByLabel('Fictional golfer 1 score', { exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add game', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Edit Fictional/ })).toHaveCount(0);
    await expect(page.getByText('Editing this game is temporarily unavailable in this app version.', { exact: true })).toHaveCount(2);
    expect(fixture.counters().writes).toBe(0);
    expect(fixture.counters().configWrites).toBe(0);
    expect(fixture.counters().pageErrors).toEqual([]);
  } finally { await fixture.close(); }
});
