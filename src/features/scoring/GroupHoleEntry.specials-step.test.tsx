import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fictionalRoundScores } from '../../client/scoring.test-support';
import { setupUser } from '../../test/user-event';
import { stubModalDialogs } from '../dots/specials.test-support';
import { GroupHoleEntry } from './GroupHoleEntry';
import type { GroupHoleEntryProps, GroupHoleEntryRow } from './GroupHoleEntry';

stubModalDialogs();

function rowsFor(): GroupHoleEntryRow[] {
  return fictionalRoundScores.cards.map((card, index) => ({
    playerId: card.playerId, displayName: card.displayName, saved: { kind: 'strokes', strokes: 4 + index },
    canReview: false,
  }));
}

/** Two-step entry on the fictional round's first hole (par 4), every golfer with a specials tab. */
function twoStep(overrides: Partial<GroupHoleEntryProps> = {}): GroupHoleEntryProps {
  const hole = fictionalRoundScores.layout[0];
  if (!hole) throw new Error('Missing fictional source hole');
  const rows = rowsFor();
  return {
    groups: fictionalRoundScores.groups, groupNumber: 1, layout: fictionalRoundScores.layout, hole, rows,
    busy: false, readOnly: false, unsavedCount: 0,
    onGroupChange: vi.fn(), onHoleChange: vi.fn(), onEdit: vi.fn(), onReview: vi.fn(), onDiscard: vi.fn(),
    onDiscardAll: vi.fn(), onSave: vi.fn(), onRefresh: vi.fn(),
    afterHole: { title: 'Specials', golferIds: rows.map((row) => row.playerId) },
    ...overrides,
  };
}

/** The text a screen reader reads: everything except aria-hidden parts, with spacing collapsed. */
function spokenText(element: HTMLElement): string {
  const copy = element.cloneNode(true);
  if (!(copy instanceof HTMLElement)) throw new Error('Expected an element');
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent.replace(/\s+/g, ' ').trim();
}

function ids(): readonly string[] {
  return fictionalRoundScores.cards.map((card) => card.playerId);
}

describe('specials step header and Undo', () => {
  it('shows the hole’s sides in the header pill, with names spoken in full', async () => {
    const [a, b, c, d] = ids();
    if (!a || !b || !c || !d) throw new Error('Missing fictional golfers');
    render(<GroupHoleEntry {...twoStep({ sides: [[a, d], [b, c]] })} />);
    await setupUser().click(screen.getByRole('button', { name: 'Next: specials' }));
    const pill = screen.getByText(/^Sides:/).closest('p');
    if (!pill) throw new Error('Missing sides pill');
    expect(spokenText(pill)).toBe('Sides: Fictional Player 1 + Fictional Player 4 vs Fictional Player 2 + Fictional Player 3');
    expect(within(pill).getByText('F1')).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows no sides pill when the sides are unknown', async () => {
    render(<GroupHoleEntry {...twoStep({ sides: null })} />);
    await setupUser().click(screen.getByRole('button', { name: 'Next: specials' }));
    expect(screen.queryByText(/^Sides:/)).not.toBeInTheDocument();
  });

  it('offers Undo only on the specials step, and only while there is a change to undo', async () => {
    const onUndo = vi.fn();
    const onStepChange = vi.fn();
    const { rerender } = render(<GroupHoleEntry {...twoStep({ onUndo, onStepChange })} />);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Next: specials' }));
    expect(onStepChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    rerender(<GroupHoleEntry {...twoStep({ onUndo, onStepChange, undoAvailable: true })} />);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Back to scores' }));
    expect(onStepChange).toHaveBeenLastCalledWith(false);
  });

  it('moves focus to Save when the last Undo disables its button', async () => {
    const onUndo = vi.fn();
    const { rerender } = render(<GroupHoleEntry {...twoStep({ onUndo, undoAvailable: true })} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Next: specials' }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    rerender(<GroupHoleEntry {...twoStep({ onUndo, undoAvailable: false })} />);
    expect(screen.getByRole('button', { name: /^Save/ })).toHaveFocus();
  });

  it('leaves focus alone after an Undo that leaves more to undo, even on the way back to scores', async () => {
    const onUndo = vi.fn();
    const { rerender } = render(<GroupHoleEntry {...twoStep({ onUndo, undoAvailable: true })} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Next: specials' }));
    const undo = screen.getByRole('button', { name: 'Undo' });
    await user.click(undo);
    expect(undo).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Back to scores' }));
    // The view clears the Undo history when entry goes back to the scores.
    rerender(<GroupHoleEntry {...twoStep({ onUndo, undoAvailable: false })} />);
    expect(screen.getByRole('button', { name: 'Next: specials' })).not.toHaveFocus();
  });

  it('keeps Undo off while a save is running', async () => {
    const { rerender } = render(<GroupHoleEntry {...twoStep({ onUndo: vi.fn(), undoAvailable: true })} />);
    await setupUser().click(screen.getByRole('button', { name: 'Next: specials' }));
    rerender(<GroupHoleEntry {...twoStep({ onUndo: vi.fn(), undoAvailable: true, busy: true })} />);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  });
});

describe('Other score sheet', () => {
  it('reports the open sheet’s golfer, then null when it closes', async () => {
    const onOtherOpenChange = vi.fn();
    render(<GroupHoleEntry {...twoStep({ onOtherOpenChange })} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Other score for Fictional Player 2' }));
    expect(onOtherOpenChange).toHaveBeenLastCalledWith(ids()[1]);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOtherOpenChange).toHaveBeenLastCalledWith(null);
  });

  it('releases the read hold when a refresh moves the sheet’s golfer out of the group', async () => {
    const onOtherOpenChange = vi.fn();
    const input = twoStep({ onOtherOpenChange });
    const { rerender } = render(<GroupHoleEntry {...input} />);
    await setupUser().click(screen.getByRole('button', { name: 'Other score for Fictional Player 2' }));
    rerender(<GroupHoleEntry {...input} rows={input.rows.filter((row) => row.playerId !== ids()[1])} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onOtherOpenChange).toHaveBeenLastCalledWith(null);
  });

  it('offers Clear for an invalid typed draft', async () => {
    const invalidDraft = { text: '0', baseEtag: null, status: 'draft' as const };
    const rows = rowsFor().map((row, index) => (index === 0 ? { ...row, draft: invalidDraft } : row));
    render(<GroupHoleEntry {...twoStep({ rows })} />);
    await setupUser().click(screen.getByRole('button', { name: /^Other score for Fictional Player 1/ }));
    expect(screen.getByRole('button', { name: "Clear Fictional Player 1's score" })).toBeEnabled();
  });

  it('keeps the typed number when the group turns read-only, and cannot apply it', async () => {
    const input = twoStep();
    const { rerender } = render(<GroupHoleEntry {...input} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Other score for Fictional Player 1' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Fictional Player 1 · hole 1' }));
    await user.click(sheet.getByRole('button', { name: 'One stroke more' }));
    rerender(<GroupHoleEntry {...input} readOnly />);
    expect(sheet.getByRole('textbox', { name: 'Strokes for Fictional Player 1' })).toHaveValue('5');
    expect(sheet.getByRole('status')).toHaveTextContent('Your number stays here until you cancel.');
    expect(sheet.getByRole('button', { name: 'Use 5 for Fictional Player 1' })).toBeDisabled();
    expect(sheet.getByRole('button', { name: "Clear Fictional Player 1's score" })).toBeDisabled();
    await user.type(sheet.getByRole('textbox', { name: 'Strokes for Fictional Player 1' }), '{Enter}');
    expect(input.onEdit).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('stages a pickup with its number (X7) and returns focus to Other', async () => {
    const input = twoStep();
    render(<GroupHoleEntry {...input} />);
    const user = setupUser();
    const other = screen.getByRole('button', { name: 'Other score for Fictional Player 1' });
    await user.click(other);
    const sheet = within(screen.getByRole('dialog', { name: 'Fictional Player 1 · hole 1' }));
    // Fictional Player 1 has a 4; Other opens on that number.
    expect(sheet.getByRole('textbox', { name: 'Strokes for Fictional Player 1' })).toHaveValue('4');
    await user.click(sheet.getByRole('button', { name: 'One stroke more' }));
    await user.click(sheet.getByRole('button', { name: 'One stroke more' }));
    await user.click(sheet.getByRole('button', { name: 'One stroke more' }));
    expect(sheet.getByText('Triple bogey · +3 on a par 4')).toBeVisible();
    await user.click(sheet.getByRole('switch', { name: /Picked up \/ didn.t finish/ }));
    await user.click(sheet.getByRole('button', { name: 'Use X7 for Fictional Player 1' }));
    expect(input.onEdit).toHaveBeenCalledWith(fictionalRoundScores.cards[0]?.playerId, 'X7');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(other).toHaveFocus();
  });

  it('cancels without changing the score, and clears it only when asked', async () => {
    const input = twoStep();
    render(<GroupHoleEntry {...input} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Other score for Fictional Player 2' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(input.onEdit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Other score for Fictional Player 2' }));
    await user.click(screen.getByRole('button', { name: "Clear Fictional Player 2's score" }));
    expect(input.onEdit).toHaveBeenCalledWith(fictionalRoundScores.cards[1]?.playerId, '');
  });

  it('marks Other as the golfer’s score when none of the four buttons shows it', () => {
    const rows = rowsFor().map((row, index) => index === 0 ? { ...row, saved: { kind: 'picked-up' as const, reportedStrokes: 7 } } : row);
    render(<GroupHoleEntry {...twoStep({ rows })} />);
    const other = screen.getByRole('button', { name: 'Other score for Fictional Player 1, now X7' });
    expect(other).toHaveAttribute('aria-pressed', 'true');
    expect(other).toHaveTextContent('X7');
  });
});
