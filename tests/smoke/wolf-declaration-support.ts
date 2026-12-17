import type { Locator } from '@playwright/test';

/** The Wolf declaration chips in a hole entry form. */
export function wolfDeclaration(form: Locator): Locator {
  return form.getByRole('group', { name: 'Wolf declaration', exact: true });
}

/** A declaration chip by its first line: a partner's name, "Blind ×2" or "PIG ×3". */
export function declarationChip(form: Locator, name: string): Locator {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return wolfDeclaration(form).getByRole('button', { name: new RegExp(`^${escaped}(,|$)`) });
}

/** The chip shown as chosen. */
export function pickedDeclarationChip(form: Locator): Locator {
  return wolfDeclaration(form).getByRole('button', { pressed: true });
}
