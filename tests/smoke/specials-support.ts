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

function pageOf(scope: Page | Locator): Page {
  if ('mouse' in scope) return scope;
  return scope.page();
}

/** Escapes text for a regular expression. */
function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The button that opens the step. A game choices step opens from Next on a hole where a press can be declared, and
 * from the quieter "Concede, halve or press" everywhere else.
 */
function openStepLabel(step: string): string | RegExp {
  if (step === 'game choices') return /^(Next: game choices|Concede, halve or press)$/u;
  return `Next: ${step}`;
}

/**
 * Moves hole entry to its specials step when it is still on the scores, waiting for either screen first so a
 * slow WebKit render never skips the move.
 */
export async function openSpecialsStep(form: Page | Locator, step = 'specials') {
  const next = form.getByRole('button', { name: openStepLabel(step), exact: true });
  const heading = pageOf(form).getByRole('heading', { name: new RegExp(` · ${step}$`, 'u') });
  await expect(next.or(heading)).toBeVisible();
  if (await next.isVisible()) await next.click();
  await expect(heading).toBeVisible();
}

/** Opens the specials step and selects a golfer's tab. */
export async function openGolferTab(form: Page | Locator, golfer: string) {
  await openSpecialsStep(form);
  const tab = form.getByRole('tab', { name: new RegExp(`^${escaped(golfer)} ·`, 'u') });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** Opens the specials step and a golfer's tab; returns that golfer's in-place Dots entry. */
export async function openGolferSpecials(form: Page | Locator, golfer: string): Promise<Locator> {
  await openGolferTab(form, golfer);
  return form.getByRole('group', { name: new RegExp(`^Dots · ${escaped(golfer)}( · |$)`, 'u') });
}

/** Moves hole entry from the specials step back to everyone's scores. */
export async function backToScores(form: Page | Locator) {
  await pageOf(form).getByRole('button', { name: 'Back to scores', exact: true }).click();
  // Back on the scores, either Next or the quieter Nassau and Match Play choices button opens the step again.
  await expect(form.getByRole('button', { name: /^(Next: .+|Concede, halve or press)$/u })).toBeVisible();
}

/**
 * A golfer's chip in a category contest's winner row ("KP · Closest") or second row ("KP · 2nd closest …").
 * A blocked chip's name also carries its reason ("Fictional golfer 1 · Sandy").
 */
export function contestChoice(scope: Page | Locator, label: string, place: '1st' | '2nd', golfer: string): Locator {
  const rank = place === '1st' ? '(Closest|Longest)$' : '2nd ';
  const row = scope.getByRole('group', { name: new RegExp(`^${escaped(label)} · ${rank}`, 'u') });
  return row.getByRole('button', { name: new RegExp(`^${escaped(golfer)}( · .+)?$`, 'u') });
}

/** A contest's "No one on the green · KP carries" choice. */
export function noQualifierChoice(scope: Page | Locator, label: string): Locator {
  return scope.getByRole('button', { name: new RegExp(`^No one .+ · ${escaped(label)} carries$`, 'u') });
}

/** Opens the specials grid in a Dots game form, where it waits behind "Change specials". */
export async function openSpecialsGrid(editor: Locator): Promise<void> {
  const fold = editor.locator('details', { has: editor.page().getByText(/^Change specials/u) });
  if (await fold.evaluate((details) => details.hasAttribute('open'))) return;
  await fold.getByText(/^Change specials/u).click();
}

/** Opens the grid and switches every special off, so a test counts only the specials it picks. */
export async function clearSpecials(editor: Locator): Promise<void> {
  await openSpecialsGrid(editor);
  await editor.getByRole('button', { name: 'Clear all', exact: true }).click();
}
