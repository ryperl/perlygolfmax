import { fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll } from 'vitest';

/** The number button on a special's chip, whatever value it shows. */
export function specialUnitsButton(label: string): HTMLElement {
  return screen.getByLabelText(new RegExp(`^Change ${label} dots, now \\d+$`, 'u'));
}

/** The units a special's chip shows. */
export function specialUnits(label: string): number {
  const name = specialUnitsButton(label).getAttribute('aria-label') ?? '';
  return Number(name.slice(name.lastIndexOf(' ') + 1));
}

/** Sets a special's units through its value sheet: open it from the number, type the value and apply it. */
export function setSpecialUnits(label: string, units: string) {
  fireEvent.click(specialUnitsButton(label));
  const sheet = screen.getByRole('dialog');
  fireEvent.change(within(sheet).getByLabelText(`${label} dots`), { target: { value: units } });
  fireEvent.click(within(sheet).getByRole('button', { name: /^(Use|Turn on) / }));
}

/**
 * jsdom has no modal dialogs: these stubs open and close the value sheet by its `open` attribute.
 * Call once at the top of a test file that opens the sheet.
 */
export function stubModalDialogs() {
  beforeAll(() => {
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } },
      close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); } },
    });
  });
  afterAll(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });
}
