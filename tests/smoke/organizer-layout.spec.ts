import { expect, test } from './test';
import { renderComponentFixture } from './render-fixture';
import { contrastRatio } from './contrast';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const events = [
  { id: id(1), name: 'Fictional Spring Classic', createdAt: '2026-01-01T00:00:00Z', role: 'owner', status: 'active', etag: 'a', startDate: '2026-04-10' },
  { id: id(2), name: 'Fictionalunbrokeneventnamethatkeepsgoing', createdAt: '2026-01-02T00:00:00Z', role: 'owner', status: 'active', etag: 'b' },
];

test('organizer events list fits 320px with 125% text: segmented lists, pill links and 3:1 edges', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/#events');
  await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
  const stylesheets = await page.locator('link[rel="stylesheet"]').evaluateAll((links) =>
    links.map((link) => link.getAttribute('href')).filter((href): href is string => href !== null));
  const html = await renderComponentFixture('/src/features/events/EventsView.tsx', 'EventsView', {
    state: { kind: 'ready', page: { events }, capabilities: { canCreateEvents: true, canManageCatalog: true } },
    busy: false, notice: '', view: 'active',
    onReload: () => undefined, onCreate: () => Promise.resolve(true), onViewChange: () => undefined, onStatusChange: () => undefined,
  });
  await page.setContent(`<html><head><meta name="viewport" content="width=device-width, initial-scale=1">${stylesheets.map((href) => `<link rel="stylesheet" href="${href}">`).join('')}</head>
    <body><div class="app"><main>${html}</main></div></body></html>`);
  await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    // Active / Archived share one row of equal 44px segments.
    const segments = await page.getByRole('group', { name: 'Event lists' }).getByRole('button').evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect()).map((box) => ({ top: Math.round(box.top), width: Math.round(box.width), height: box.height })));
    expect(new Set(segments.map((segment) => segment.top)).size).toBe(1);
    expect(new Set(segments.map((segment) => segment.width)).size).toBe(1);
    for (const segment of segments) expect(segment.height).toBeGreaterThanOrEqual(44);
    for (const link of await page.locator('.pill-link').all()) {
      const box = await link.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box ? box.x + box.width : 0).toBeLessThanOrEqual(320);
      const edge = await link.evaluate((element) => {
        let surface: Element | null = element.parentElement;
        while (surface && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') surface = surface.parentElement;
        return {
          border: getComputedStyle(element).borderTopColor,
          background: surface ? getComputedStyle(surface).backgroundColor : 'rgb(255, 255, 255)',
        };
      });
      expect(contrastRatio(edge.border, edge.background), `${theme} pill edge`).toBeGreaterThanOrEqual(3);
    }
    // Event cards sit 12px apart: tighter than other round lists.
    expect(await page.locator('.event-list').evaluate((list) => getComputedStyle(list).rowGap)).toBe('12px');
    const archive = page.getByRole('button', { name: 'Archive Fictional Spring Classic', exact: true });
    expect((await archive.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
});
