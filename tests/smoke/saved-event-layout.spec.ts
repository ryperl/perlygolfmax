import { expect, test } from './test';
import type { EventWorkspace } from '../../src/domain/setup';
import type { EventEntryProgress } from '../../src/features/event-trip/entry-progress';
import { renderComponentFixture } from './render-fixture';
import { stablefordPoints } from '../../src/domain/stableford';
import { contrastRatio } from './contrast';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const players = Array.from({ length: 8 }, (_, index) => ({
  playerId: id(index + 1), displayName: `Fictional golfer ${String(index + 1)}`,
  handicapIndexValue: index === 0 ? '10.5' : index === 1 ? '+2' : null,
}));
const workspace: EventWorkspace = {
  event: { id: id(50), name: 'Fictional Coastal Event', startDate: '2024-02-29', endDate: '2024-03-04', role: 'owner', status: 'active', etag: 'fictional-v1', createdAt: '2026-01-01' },
  location: 'Fictional County', roster: players, etag: 'fictional-v1',
  overallCompetition: { kind: 'stableford', credit: 'team', roundGames: [
    { roundId: id(71), gameId: id(81) }, { roundId: id(72), gameId: id(82) },
  ] },
  rounds: [1, 2].map((number) => ({
    id: id(70 + number), name: `Fictional round ${String(number)}`, courseId: 'ghin:301:302', courseVersionId: 'a'.repeat(64),
    teeTime: number === 1 ? '08:30' : '13:00',
    startDate: number === 1 ? '2026-11-08' : '2026-11-07',
    course: {
      provider: 'usga-ghin', sourceId: 302, name: 'Fictional Dunes', status: 'Active', number: null, city: 'Fictional City', state: 'Fictional State',
      facility: { id: 301, name: 'Fictional Club', status: 'Active', number: null, golfAssociationId: 303, address: 'Fictional address', longitude: 0, latitude: 0 },
      season: { name: 'All year', start: '01/01', end: '12/31', allYear: true },
    },
    teeProfile: {
      id: 901, name: 'Fictional Gold', category: 'Fictional category', holeCount: 9, totalYardage: 900, totalMeters: 823,
      totalPar: 36, strokeAllocation: true, shorter: false, eligibleSides: 'All',
      ratings: [{ type: 'Total', course: number === 1 ? 36 : 37, slope: 100, bogey: 45 }, { type: 'Front', course: 36, slope: 100, bogey: 45 }, { type: 'Back', course: 36, slope: 100, bogey: 45 }],
      holes: Array.from({ length: 9 }, (_, index) => ({ number: index + 1, sourceId: 400 + index, length: 100, par: 4, allocation: index + 1 })),
    },
    groups: [{ number: 1, playerIds: players.slice(0, 4).map((player) => player.playerId) }, { number: 2, playerIds: players.slice(4).map((player) => player.playerId) }],
    players, scoringStarted: number === 1,
  })),
};
const progress: EventEntryProgress = Object.fromEntries(workspace.rounds.map((round, index) => [round.id, {
  kind: 'ready',
  summary: {
    selectedGameName: index === 0 ? 'Fictional Better Ball' : 'Fictional Individual',
    selectedGame: index === 0 ? {
      id: id(81), name: 'Fictional Better Ball', preset: 'standard', basis: 'net', handicapAllowancePercent: 100,
      format: 'two-net-better-ball', points: stablefordPoints('standard'),
      teams: [0, 1, 2, 3].map((team) => ({ id: id(90 + team), name: `Fictional team ${String(team + 1)}`,
        playerIds: players.slice(team * 2, team * 2 + 2).map((player) => player.playerId) })),
    } : { id: id(82), name: 'Fictional Individual', preset: 'standard', basis: 'gross',
      handicapAllowancePercent: 95, points: stablefordPoints('standard') },
    status: index === 0 ? 'In progress' : 'No scores yet', entered: index === 0 ? 56 : 0,
    total: 72, completeHoles: index === 0 ? 5 : 0, totalHoles: 9,
    groups: [1, 2].map((number) => ({
      number, status: index !== 0 ? 'No scores yet' : number === 1 ? 'Entries complete' : 'In progress',
      entered: index !== 0 ? 0 : number === 1 ? 36 : 20, total: 36,
      completeHoles: index !== 0 ? 0 : number === 1 ? 9 : 5, totalHoles: 9,
    })),
  },
}]));

for (const view of ['overview', 'rounds', 'group'] as const) {
  test(`saved event ${view} remains readable and event-specific on narrow screens`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/#events');
    await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
    const stylesheets = await page.locator('link[rel="stylesheet"]').evaluateAll((links) =>
      links.map((link) => link.getAttribute('href')).filter((href): href is string => href !== null));
    const html = await renderComponentFixture('/src/features/event-trip/EventTripView.tsx', 'EventTripView', { workspace, view, progress });
    await page.setContent(`<html><head><meta name="viewport" content="width=device-width, initial-scale=1">${stylesheets.map((href) => `<link rel="stylesheet" href="${href}">`).join('')}</head>
      <body><div class="app"><main>${html}</main></div></body></html>`);
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(view === 'overview' ? workspace.event.name : view === 'rounds' ? 'Rounds' : 'The Group');
    await expect(page.getByText('8:30 AM (course local time)', { exact: true })).toBeVisible();
    await expect(page.getByText('1:00 PM (course local time)', { exact: true })).toBeVisible();
    await expect(page.getByText('Overall game: Fictional Better Ball', { exact: true })).toBeVisible();
    await expect(page.getByText('Overall game: Fictional Individual', { exact: true })).toBeVisible();
    if (view === 'overview') {
      await expect(page.locator('dt').filter({ hasText: /^Event Start$/ }).locator('..').locator('time')).toHaveAttribute('datetime', '2024-02-29');
      await expect(page.locator('dt').filter({ hasText: /^Event Start$/ }).locator('..').locator('time')).toHaveText('02/29/2024');
      await expect(page.locator('dt').filter({ hasText: /^Event End$/ }).locator('..').locator('time')).toHaveAttribute('datetime', '2024-03-04');
      await expect(page.locator('dt').filter({ hasText: /^Event End$/ }).locator('..').locator('time')).toHaveText('03/04/2024');
    }
    if (view === 'overview') {
      // Dates stay on one line inside their tiles at every phone width and text size; tiles stack instead.
      for (const size of ['100%', '125%']) {
        await page.evaluate((value) => { document.documentElement.style.fontSize = value; }, size);
        for (let width = 320; width <= 440; width += 10) {
          await page.setViewportSize({ width, height: 740 });
          const values = await page.locator('.event-trip-stats dd').evaluateAll((elements) => elements.map((element) => ({
            fits: element.scrollWidth <= element.clientWidth,
            oneLine: element.getBoundingClientRect().height < parseFloat(getComputedStyle(element).fontSize) * 1.6,
          })));
          for (const value of values) expect(value, `${size} at ${String(width)}px`).toEqual({ fits: true, oneLine: true });
        }
      }
      await page.setViewportSize({ width: 320, height: 740 });
    }
    // Event links are pill buttons with a 3:1 edge in both themes.
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      for (const link of await page.locator('.event-trip-links a').all()) {
        const box = await link.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box ? box.x + box.width : 0).toBeLessThanOrEqual(320);
        const edge = await link.evaluate((element) => {
          const panel = element.closest('.panel');
          return {
            border: getComputedStyle(element).borderTopColor,
            background: panel ? getComputedStyle(panel).backgroundColor : '',
          };
        });
        expect(contrastRatio(edge.border, edge.background), theme).toBeGreaterThanOrEqual(3);
      }
    }
    await page.evaluate(() => { delete document.documentElement.dataset.theme; });
    if (view !== 'overview') {
      await expect(page.getByRole('heading', { name: 'Groups', exact: true })).toHaveCount(2);
      await expect(page.getByRole('heading', { name: 'Fictional team 1', exact: true })).toBeVisible();
      await expect(page.getByText('Individual game — no competition teams.', { exact: true })).toBeVisible();
      const first = page.locator('.event-trip-round').filter({ has: page.getByRole('heading', { name: 'Fictional round 1', exact: true }) });
      const second = page.locator('.event-trip-round').filter({ has: page.getByRole('heading', { name: 'Fictional round 2', exact: true }) });
      await expect(first.getByLabel('Course handicap: 5', { exact: true })).toHaveCount(2);
      await expect(first.getByLabel('Course handicap: +1', { exact: true })).toHaveCount(2);
      await expect(second.getByLabel('Course handicap: 6', { exact: true })).toHaveText('6');
      await expect(first.getByText('HI 10.5', { exact: true })).toHaveCount(0);
    }
    if (view === 'group') {
      const roster = page.getByRole('region', { name: 'Event roster', exact: true });
      await expect(roster.getByLabel('Current Handicap Index: 10.5', { exact: true })).toHaveText('HI 10.5');
      await expect(roster.getByLabel('Current Handicap Index: +2', { exact: true })).toHaveText('HI +2');
    }
    await expect(page.getByText(view === 'overview' ? '02/29/2024' : 'February 29, 2024', { exact: true })).toHaveAttribute('datetime', '2024-02-29');
    await expect(page.getByText('November 7, 2026', { exact: true })).toHaveAttribute('datetime', '2026-11-07');
    await expect(page.locator('.event-trip-round h3')).toHaveText(['Fictional round 2', 'Fictional round 1']);
    const open = page.getByRole('link', { name: 'Open scorecard for Fictional round 1' });
    await expect(open).toHaveAttribute('href', `#organizer?event=${id(50)}&round=${id(71)}`);
    await open.focus();
    await expect(open).toBeFocused();
    await expect(open.locator('svg')).toHaveCount(1);
    await expect(open).toHaveText('Scorecard');
    await expect(page.locator(`a[href="#organizer?event=${id(50)}&round=${id(71)}"]`)).toHaveCount(1);
    const buttonSize = await open.boundingBox();
    expect(buttonSize?.height).toBeGreaterThanOrEqual(44);
    expect(buttonSize?.width).toBeGreaterThanOrEqual(44);
    await expect(page.getByText('In progress', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('Entries complete', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('No scores yet', { exact: false }).first()).toBeVisible();
    expect(await page.evaluate(() => window.innerWidth)).toBe(320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (view !== 'overview') {
      for (const theme of ['light', 'dark']) {
        await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
        for (const table of await page.locator('.event-trip-roster-table').all()) {
          expect(await table.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
          expect(await table.locator('caption').evaluate((element) => getComputedStyle(element).clipPath)).toBe('inset(50%)');
          await expect(table.getByRole('columnheader')).toHaveText(['Golfer', 'CH']);
          for (const cell of await table.locator('tbody td').all()) {
            expect(await cell.evaluate((element) => getComputedStyle(element).textAlign)).toBe('end');
          }
          const colors = await table.evaluate((element) => {
            const cell = element.querySelector('tbody th');
            const parent = element.closest('li');
            if (!cell || !parent) throw new Error('Missing roster card colors');
            return { text: getComputedStyle(cell).color, background: getComputedStyle(parent).backgroundColor };
          });
          expect(contrastRatio(colors.text, colors.background)).toBeGreaterThanOrEqual(4.5);
        }
      }
      await page.screenshot({ path: testInfo.outputPath(`aligned-${view}-cards.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByRole('link', { name: 'Configure event' })).toHaveAttribute('href', `#organizer?event=${id(50)}`);
  });
}
