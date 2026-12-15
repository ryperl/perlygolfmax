import { expect, test } from './test';

for (const theme of ['light', 'dark']) {
  test(`a screen file removed by a deployment offers Reload, not a blank app, at narrow ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/#preview');
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
      document.documentElement.style.fontSize = '125%';
    }, theme);

    // The open tab still names the old build's file, which the deployment has replaced.
    const removedFile = '**/assets/TiltPreviewPage-*';
    await page.route(removedFile, (route) => route.fulfill({ status: 404, body: '' }));
    const preview = page.getByRole('navigation', { name: 'Fictional preview' });
    await page.getByRole('link', { name: 'Demo Tilt' }).click();
    const failure = page.getByRole('alert');
    await expect(failure).toContainText('This screen could not open');
    const reload = failure.getByRole('button', { name: 'Reload' });
    expect((await reload.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // The rest of the app still works, and leaving the failed screen clears the message.
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Events' }).click();
    await expect(failure).toHaveCount(0);

    await page.goto('/#preview?view=tilt');
    await expect(failure).toContainText('This screen could not open');
    // Safari would reuse this failure after a plain reload, so Reload fetches the file again first.
    await page.unroute(removedFile);
    await failure.getByRole('button', { name: 'Reload' }).click();
    await expect(preview.getByRole('link', { name: 'Demo Tilt' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: /tilt/i }).first()).toBeVisible();
    await expect(failure).toHaveCount(0);
  });
}
