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

function ids(): readonly string[] {
  return fictionalRoundScores.cards.map((card) => card.playerId);
}

describe('specials step header and Undo', () => {
  it('shows the hole’s sides in the header pill, with names spoken in full', async () => {
    const [a, b, c, d] = ids();
    if (!a || !b || !c || !d) throw new Error('Missing fictional golfers');
    render(<GroupHoleEntry {...twoStep({ sides: [[a, d], [b, c]] })} />);
    await setupUser().click(screen.getByRole('button', { name: 'Next: specials' }));
    expect(screen.getByLabelText('Sides: Fictional Player 1 + Fictional Player 4 vs Fictional Player 2 + Fictional Player 3'))
      .toHaveTextContent('F1Fictional Player 1');
  });

  it('shows no sides pill when the sides are unknown', async () => {
    render(<GroupHoleEntry {...twoStep({ sides: null })} />);
    await setupUser().click(screen.getByRole('button', { name: 'Next: specials' }));
    expect(screen.queryByLabelText(/^Sides:/)).not.toBeInTheDocument();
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

  it('keeps Undo off while a save is running', async () => {
    const { rerender } = render(<GroupHoleEntry {...twoStep({ onUndo: vi.fn(), undoAvailable: true })} />);
    await setupUser().click(screen.getByRole('button', { name: 'Next: specials' }));
    rerender(<GroupHoleEntry {...twoStep({ onUndo: vi.fn(), undoAvailable: true, busy: true })} />);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  });
});

describe('Other score sheet', () => {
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
