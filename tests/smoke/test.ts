import { expect, test as base } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/**
 * Screenshots are for people checking a layout locally; CI never uploads them. On CI WebKit paints in software at
 * 3x density, where one full-page screenshot can cost seconds, so there every page and element screenshot returns
 * an empty image at once. Nothing reads a screenshot's bytes, and every check that matters is its own assertion.
 */
function skipScreenshotsOnCi(page: Page) {
  if (!process.env.CI) return;
  const empty = () => Promise.resolve(Buffer.alloc(0));
  page.screenshot = empty;
  const locator = Object.getPrototypeOf(page.locator('html')) as Pick<Locator, 'screenshot'>;
  locator.screenshot = empty;
}

export const test = base.extend({
  page: async ({ page }, runFixture) => {
    skipScreenshotsOnCi(page);
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
        || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
      if (url.pathname.endsWith('/public/events') && route.request().method() === 'GET') {
        return route.fulfill({ json: { events: [] }, headers: { 'Access-Control-Allow-Origin': '*' } });
      }
      return route.abort('blockedbyclient');
    });
    await runFixture(page);
  },
});
export { expect };
