import { fireEvent, screen, within } from '@testing-library/react';

/** The Dots mode choice for a value: 'individual', 'fixed', 'linked', 'rotating-3' or 'rotating-6'. */
export function dotsModeRadio(value: string, container: HTMLElement = document.body): HTMLInputElement {
  const group = within(container).getByRole('radiogroup', { name: 'Dots mode' });
  const radio = within(group).getAllByRole<HTMLInputElement>('radio').find((entry) => entry.value === value);
  if (!radio) throw new Error(`No Dots mode choice for ${value}.`);
  return radio;
}

/** Picks a Dots mode, as a tap on its choice would; a disabled choice changes nothing. */
export function chooseDotsMode(value: string): void {
  fireEvent.click(dotsModeRadio(value));
}

/** The radio group itself, for checks on every choice at once. */
export function dotsModeGroup(): HTMLElement {
  return screen.getByRole('radiogroup', { name: 'Dots mode' });
}
