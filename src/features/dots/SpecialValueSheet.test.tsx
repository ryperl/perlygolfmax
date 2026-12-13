import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import { SpecialValueSheet } from './SpecialValueSheet';
import type { SpecialValueSheetProps } from './SpecialValueSheet';
import { stubModalDialogs } from './specials.test-support';

stubModalDialogs();

/** Opens the sheet for Birdie at 2 dots, starting at 2, from a number button that should get focus back. */
function renderSheet(props: Partial<SpecialValueSheetProps> = {}, container?: HTMLElement) {
  const onApply = vi.fn<SpecialValueSheetProps['onApply']>();
  const onClose = vi.fn();
  const opener = document.createElement('button');
  document.body.append(opener);
  const view = render(<SpecialValueSheet label="Birdie" units={2} defaultUnits={2} on returnFocusTo={opener}
    onApply={onApply} onClose={onClose} {...props} />, container ? { container } : {});
  const sheet = screen.getByRole('dialog', { name: 'Birdie pays' });
  return { onApply, onClose, opener, view, sheet, number: within(sheet).getByLabelText('Birdie dots') };
}

describe('special value sheet', () => {
  it('opens as a dialog titled for the special, with its current value', () => {
    const { number } = renderSheet({ units: 3 });
    expect(number).toHaveValue('3');
    expect(screen.getByRole('heading', { name: 'Birdie pays' })).toHaveFocus();
  });

  it('steps with − and +, never below 1', async () => {
    const user = setupUser();
    const { sheet, number } = renderSheet({ units: 2 });
    const fewer = within(sheet).getByRole('button', { name: 'One dot fewer' });
    await user.click(fewer);
    expect(number).toHaveValue('1');
    expect(fewer).toBeDisabled();
    await user.click(within(sheet).getByRole('button', { name: 'One dot more' }));
    expect(number).toHaveValue('2');
  });

  it('applies a quick value only when the main button is pressed', async () => {
    const user = setupUser();
    const { sheet, onApply } = renderSheet();
    await user.click(within(sheet).getByRole('button', { name: '5' }));
    expect(within(sheet).getByRole('button', { name: '5' })).toHaveAttribute('aria-pressed', 'true');
    expect(onApply).not.toHaveBeenCalled();
    await user.click(within(sheet).getByRole('button', { name: 'Use 5 dots for Birdie' }));
    expect(onApply).toHaveBeenCalledWith(5);
  });

  it('offers to switch on a special that is off', () => {
    const { sheet } = renderSheet({ on: false, units: 1, defaultUnits: 1 });
    expect(within(sheet).getByRole('button', { name: 'Turn on Birdie at 1 dot' })).toBeVisible();
  });

  it('resets to the starting value', async () => {
    const user = setupUser();
    const { sheet, number } = renderSheet({ units: 7, defaultUnits: 2 });
    await user.click(within(sheet).getByRole('button', { name: 'Reset to 2' }));
    expect(number).toHaveValue('2');
  });

  it('refuses a value saving would refuse, and explains why', async () => {
    const user = setupUser();
    const { sheet, number, onApply } = renderSheet();
    await user.clear(number);
    await user.type(number, '0');
    await user.click(within(sheet).getByRole('button', { name: 'Use these dots for Birdie' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(within(sheet).getByRole('alert')).toHaveTextContent('Enter a whole number of dots, 1 or more.');
    expect(number).toHaveAttribute('aria-invalid', 'true');
  });

  it('applies the typed value on Enter instead of submitting the form behind it', async () => {
    const user = setupUser();
    const onSubmit = vi.fn((event: Event) => { event.preventDefault(); });
    const form = document.createElement('form');
    form.addEventListener('submit', onSubmit);
    document.body.append(form);
    const { number, onApply } = renderSheet({}, form);
    await user.clear(number);
    await user.type(number, '4{Enter}');
    expect(onApply).toHaveBeenCalledWith(4);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('closes on Esc without applying the draft', async () => {
    const user = setupUser();
    const { sheet, number, onApply, onClose } = renderSheet();
    await user.type(number, '9');
    // jsdom does not turn Esc into the dialog's cancel event, so send the event a browser would.
    fireEvent(sheet, new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('returns focus to the number that opened it', () => {
    const { opener, view } = renderSheet();
    view.unmount();
    expect(opener).toHaveFocus();
  });

  it('keeps Tab and Shift+Tab inside the sheet', async () => {
    const user = setupUser();
    const { sheet } = renderSheet();
    const cancel = within(sheet).getByRole('button', { name: 'Cancel' });
    const reset = within(sheet).getByRole('button', { name: 'Reset to 2' });
    reset.focus();
    await user.tab();
    expect(cancel).toHaveFocus();
    await user.tab({ shift: true });
    expect(reset).toHaveFocus();
  });

  it('moves Tab from the number box to + rather than out of the sheet', async () => {
    const user = setupUser();
    const { sheet, number } = renderSheet();
    number.focus();
    await user.tab();
    expect(within(sheet).getByRole('button', { name: 'One dot more' })).toHaveFocus();
  });

  it('starts Tab at the first control after opening on the heading', async () => {
    const user = setupUser();
    const { sheet } = renderSheet();
    await user.tab();
    expect(within(sheet).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });
});
