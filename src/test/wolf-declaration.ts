import { screen, within } from '@testing-library/react';

/** The Wolf declaration chips, as one group named "Wolf declaration". */
export function wolfDeclaration(): HTMLElement {
  return screen.getByRole('group', { name: 'Wolf declaration' });
}

/** A declaration chip: a partner's name, "Blind ×2" or "PIG ×3". */
export function declarationChip(name: string): HTMLElement {
  return within(wolfDeclaration()).getByRole('button', { name: new RegExp(`^${name}(,|$)`) });
}

/** The chip shown as chosen, or null when nothing is declared. */
export function pickedDeclarationChip(): HTMLElement | null {
  return within(wolfDeclaration()).queryByRole('button', { pressed: true });
}
