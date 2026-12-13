import { screen } from '@testing-library/react';

/**
 * Refresh saved round sits in the scoring top row on every screen, and score entry repeats it below
 * Save & Next. The last match is that lower one during entry, and the only one elsewhere.
 */
export function refreshButton(): HTMLElement {
  const button = screen.getAllByRole('button', { name: 'Refresh saved round' }).at(-1);
  if (!button) throw new Error('Missing Refresh saved round.');
  return button;
}
