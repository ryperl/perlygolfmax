import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { KpEntry } from '../../domain/kp';
import { KpGroupEntry } from './KpGroupEntry';
import type { KpSheetGolfer } from './kp-sheet-state';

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

const measured = (inches: number): KpEntry => ({ kind: 'measured', inches, onGreen: true, measurementId: 'fictional-measurement' });

/** A fictional group of three on hole 7, with optional saved KP values in playing order. */
function group(values: readonly (KpEntry | null | undefined)[] = [], editable = true): readonly KpSheetGolfer[] {
  return ['Fictional golfer 1', 'Fictional golfer 2', 'Fictional golfer 3'].map((name, index) => ({
    playerId: `p${String(index + 1)}`, name, value: values[index], unsaved: false, saved: values[index], editable,
  }));
}

function renderEntry(golfers: readonly KpSheetGolfer[], readOnly = false) {
  const change = vi.fn();
  const view = render(<KpGroupEntry holeNumber={7} golfers={golfers} disabled={false} readOnly={readOnly} onChange={change} />);
  return { change, view };
}

function openSheet() {
  fireEvent.click(screen.getByRole('button', { name: /^KP · / }));
  return within(screen.getByRole('dialog', { name: 'KP · hole 7' }));
}

describe('group KP entry', () => {
  it('shows one KP for the group: who holds it and how close, or not entered', () => {
    const { view, change } = renderEntry(group());
    expect(screen.getByRole('button', { name: 'KP · Not entered' })).toBeVisible();
    view.rerender(<KpGroupEntry holeNumber={7} golfers={group([undefined, measured(148)])} disabled={false} onChange={change} />);
    expect(screen.getByRole('button', { name: 'KP · Fictional golfer 2 · 12 ft 4 in' })).toBeVisible();
  });
  it('opens on its heading without a keyboard, with no checkbox or No measurement action', () => {
    renderEntry(group());
    const sheet = openSheet();
    expect(sheet.getByRole('heading')).toHaveFocus();
    expect(sheet.getAllByRole('radio')).toHaveLength(3);
    expect(sheet.queryByRole('checkbox')).toBeNull();
    expect(sheet.queryByRole('button', { name: 'No measurement' })).toBeNull();
  });
  it('saves the chosen golfer and feet alone as a whole-foot on-green measurement', async () => {
    const { change } = renderEntry(group());
    const sheet = openSheet();
    const user = userEvent.setup();
    await user.click(sheet.getByRole('radio', { name: 'Fictional golfer 2' }));
    await user.type(sheet.getByLabelText('Feet'), '12');
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenCalledExactlyOnceWith('p2', expect.objectContaining({ kind: 'measured', inches: 144, onGreen: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /^KP · / })).toHaveFocus();
  });
  it('moves the KP to a closer golfer and removes the previous holder', async () => {
    const { change } = renderEntry(group([measured(200)]));
    const sheet = openSheet();
    const user = userEvent.setup();
    expect(sheet.getByRole('radio', { name: 'Fictional golfer 1' })).toBeChecked();
    expect(sheet.getByLabelText('Feet')).toHaveValue('16');
    await user.click(sheet.getByRole('radio', { name: 'Fictional golfer 3' }));
    await user.clear(sheet.getByLabelText('Feet'));
    await user.type(sheet.getByLabelText('Feet'), '9');
    await user.clear(sheet.getByLabelText('Inches'));
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenNthCalledWith(1, 'p3', expect.objectContaining({ inches: 108 }));
    expect(change).toHaveBeenNthCalledWith(2, 'p1', null);
  });
  it('records a hole-in-one as an explicit zero', () => {
    const { change } = renderEntry(group());
    const sheet = openSheet();
    fireEvent.click(sheet.getByRole('radio', { name: 'Fictional golfer 1' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Hole-in-one' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenCalledWith('p1', expect.objectContaining({ inches: 0 }));
  });
  it('removes the group KP only on Save, and Cancel stages nothing', () => {
    const { change } = renderEntry(group([undefined, measured(30)]));
    let sheet = openSheet();
    fireEvent.click(sheet.getByRole('button', { name: 'Remove' }));
    expect(sheet.queryByRole('button', { name: 'Remove' })).toBeNull();
    fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
    expect(change).not.toHaveBeenCalled();
    sheet = openSheet();
    fireEvent.click(sheet.getByRole('button', { name: 'Remove' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenCalledExactlyOnceWith('p2', null);
  });
  it('offers Remove for an older No measurement entry and removes it on Save', () => {
    const { change } = renderEntry(group([undefined, { kind: 'no-measurement' }]));
    const sheet = openSheet();
    fireEvent.click(sheet.getByRole('button', { name: 'Remove' }));
    expect(sheet.queryByRole('button', { name: 'Remove' })).toBeNull();
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenCalledExactlyOnceWith('p2', null);
  });
  it('hides Remove when the group has nothing to remove', () => {
    renderEntry(group());
    expect(openSheet().queryByRole('button', { name: 'Remove' })).toBeNull();
  });
  it('keeps the sheet open and explains what is missing instead of guessing', async () => {
    const { change } = renderEntry(group());
    const sheet = openSheet();
    const user = userEvent.setup();
    await user.type(sheet.getByLabelText('Feet'), '9');
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    expect(sheet.getByRole('alert')).toHaveTextContent("Choose who's closest.");
    await user.click(sheet.getByRole('radio', { name: 'Fictional golfer 1' }));
    expect(sheet.queryByRole('alert')).toBeNull();
    await user.type(sheet.getByLabelText('Inches'), '14');
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    expect(sheet.getByRole('alert')).toHaveTextContent('inches from 0 to 11');
    expect(change).not.toHaveBeenCalled();
  });
  it('lists older extra entries and saves without change as nothing', () => {
    const { change } = renderEntry(group([measured(200), measured(90)]));
    const sheet = openSheet();
    expect(sheet.getByRole('radio', { name: 'Fictional golfer 2' })).toBeChecked();
    expect(sheet.getByText(/Also entered: Fictional golfer 1 \(16 ft 8 in\)/)).toBeVisible();
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
    expect(change).not.toHaveBeenCalled();
  });
  it('warns on the KP button when another scorer left a second KP saved for the group', () => {
    renderEntry(group([measured(200), measured(90)]));
    expect(screen.getByRole('button', { name: /^KP · / })).toHaveTextContent('KP · Fictional golfer 2 · 7 ft 6 in · 2 KPs saved');
  });
  it('shows the group KP as text when entry is read-only', () => {
    renderEntry(group([measured(0)]), true);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Hole-in-one · 0 ft 0 in')).toBeVisible();
  });
  it('keeps an open sheet and its typing when entry becomes read-only, blocks Save, and returns focus to the value', () => {
    const { view, change } = renderEntry(group());
    const sheet = openSheet();
    fireEvent.change(sheet.getByLabelText('Feet'), { target: { value: '2' } });
    view.rerender(<KpGroupEntry holeNumber={7} golfers={group()} disabled={false} readOnly onChange={change} />);
    expect(sheet.getByLabelText('Feet')).toHaveValue('2');
    expect(sheet.getByRole('status')).toHaveTextContent('now read-only');
    expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Not entered').closest('p')).toHaveFocus();
    expect(change).not.toHaveBeenCalled();
  });
});
