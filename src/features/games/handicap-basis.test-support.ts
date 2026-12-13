import { fireEvent, screen, within } from '@testing-library/react';
import type { TestUser } from '../../test/user-event';

/** The button labels of the Net or gross card. */
export type BasisLabel = 'Gross' | 'Full handicap' | 'Strokes off low' | 'Saved net rule' | 'Net';

/** The Net or gross card's row of buttons. */
export function basisGroup(): HTMLElement {
  return screen.getByRole('radiogroup', { name: 'Net or gross?' });
}

/** One button of the Net or gross card. */
export function basisChoice(label: BasisLabel): HTMLInputElement {
  const radio = within(basisGroup()).getByRole<HTMLInputElement>('radio', { name: label });
  return radio;
}

/** The label of the chosen button, or null when none is chosen. */
export function chosenBasis(): string | null {
  const checked = within(basisGroup()).getAllByRole<HTMLInputElement>('radio').find((radio) => radio.checked);
  return checked?.closest('label')?.textContent ?? null;
}

/** The labels of the buttons the card shows, in order. */
export function basisLabels(): readonly string[] {
  return within(basisGroup()).getAllByRole('radio').map((radio) => radio.closest('label')?.textContent ?? '');
}

/** Chooses a basis as a golfer would, by tapping its button. */
export async function chooseBasis(user: TestUser, label: BasisLabel): Promise<void> {
  await user.click(basisChoice(label));
}

/** Chooses a basis in tests that drive the form with fireEvent. */
export function pickBasis(label: BasisLabel): void {
  fireEvent.click(basisChoice(label));
}
