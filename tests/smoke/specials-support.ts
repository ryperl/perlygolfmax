import type { Locator, Page } from '@playwright/test';
import { expect } from './test';

/** The number button on a special's chip, whatever value it shows. */
export function specialUnitsButton(scope: Locator, label: string): Locator {
  return scope.getByRole('button', { name: new RegExp(`^Change ${label} dots, now \\d+$`, 'u') });
}

/** Waits until a special's chip shows these units. */
export async function expectSpecialUnits(scope: Locator, label: string, units: number) {
  await expect(scope.getByRole('button', { name: `Change ${label} dots, now ${String(units)}`, exact: true }))
    .toBeVisible();
}

/** Sets a special's units through its value sheet: open it from the number, type the value and apply it. */
export async function setSpecialUnits(page: Page, scope: Locator, label: string, units: string) {
  await specialUnitsButton(scope, label).click();
  const sheet = page.getByRole('dialog', { name: `${label} pays`, exact: true });
  await sheet.getByLabel(`${label} dots`, { exact: true }).fill(units);
  await sheet.getByRole('button', { name: /^(Use|Turn on) / }).click();
  await expect(sheet).toBeHidden();
}
