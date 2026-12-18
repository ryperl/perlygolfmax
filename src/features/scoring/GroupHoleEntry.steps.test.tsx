import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fictionalRoundScores } from '../../client/scoring.test-support';
import { setupUser } from '../../test/user-event';
import { DotsEntryButton } from '../dots';
import { GroupHoleEntry } from './GroupHoleEntry';
import type { GroupHoleEntryProps, GroupHoleEntryRow } from './GroupHoleEntry';

function props(): GroupHoleEntryProps {
  const hole = fictionalRoundScores.layout[0];
  if (!hole) throw new Error('Missing fictional source hole');
  const rows: GroupHoleEntryRow[] = fictionalRoundScores.cards.map((card, index) => ({
    playerId: card.playerId, displayName: card.displayName, saved: { kind: 'strokes', strokes: 4 + index },
    canReview: false, specialsHeld: index,
  }));
  return {
    groups: fictionalRoundScores.groups, groupNumber: 1, layout: fictionalRoundScores.layout, hole, rows,
    busy: false, readOnly: false, unsavedCount: 0,
    onGroupChange: vi.fn(), onHoleChange: vi.fn(), onEdit: vi.fn(), onReview: vi.fn(), onDiscard: vi.fn(),
    onDiscardAll: vi.fn(), onSave: vi.fn(), onRefresh: vi.fn(),
    // A golfer's Dots entry, as RoundGameHoleControls renders it on the scoring page.
    playerGameControls: (playerId) => <DotsEntryButton name={nameOf(rows, playerId)} gameName="Fictional Dots"
      disabled={false} staged={false}><p>Sandy and Poley for {nameOf(rows, playerId)}</p></DotsEntryButton>,
    gameControls: <p>Fictional contests</p>,
  };
}

function nameOf(rows: readonly GroupHoleEntryRow[], playerId: string): string {
  return rows.find((row) => row.playerId === playerId)?.displayName ?? 'Missing golfer';
}

/** Two-step entry for every golfer in the fictional group. */
function twoStep(): GroupHoleEntryProps {
  const input = props();
  return { ...input, afterHole: { title: 'Specials', golferIds: input.rows.map((row) => row.playerId) } };
}

describe('two-step group hole entry', () => {
  it('stays one step, with specials behind each golfer’s Dots button, when nothing is called after the hole', () => {
    render(<GroupHoleEntry {...props()} />);
    expect(screen.queryByRole('button', { name: 'Next: specials' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).toHaveClass('primary-score-action');
    expect(screen.getByRole('button', { name: 'Dots for Fictional Player 1 · Fictional Dots' })).toBeVisible();
    expect(screen.getByText('Fictional contests')).toBeVisible();
  });

  it('starts on everyone’s scores, with specials next and saving without them always possible', async () => {
    const input = twoStep();
    render(<GroupHoleEntry {...input} />);
    expect(screen.getAllByRole('textbox')).toHaveLength(4);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByText('Fictional contests')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Dots for/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next: specials' })).toHaveClass('primary-score-action');
    const skip = screen.getByRole('button', { name: 'Save & Next Hole' });
    expect(skip).toHaveClass('skip-specials-action');
    await setupUser().click(skip);
    expect(input.onSave).toHaveBeenCalledOnce();
  });

  it('shows one golfer’s specials in place, then saves or goes back to the scores', async () => {
    const input = twoStep();
    render(<GroupHoleEntry {...input} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Next: specials' }));
    expect(screen.getByRole('heading', { name: 'Hole 1 · specials' })).toHaveFocus();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Par for blanks' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Fictional Player 1 · Score 4 · none yet' })).toHaveAttribute('aria-selected', 'true');
    const panel = within(screen.getByRole('tabpanel'));
    expect(panel.getByRole('group', { name: 'Dots · Fictional Player 1' })).toHaveTextContent('Sandy and Poley for Fictional Player 1');
    expect(panel.queryByRole('button', { name: /^Dots for/ })).not.toBeInTheDocument();
    expect(screen.getByText('Fictional contests')).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Fictional Player 2 · Score 5 · 1 special' }));
    expect(within(screen.getByRole('tabpanel')).getByText('Sandy and Poley for Fictional Player 2')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(input.onSave).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Back to scores' }));
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toHaveFocus();
    expect(screen.getAllByRole('textbox')).toHaveLength(4);
  });

  it('starts every other hole on its scores, including a return to this one', async () => {
    const input = twoStep();
    const { rerender } = render(<GroupHoleEntry {...input} />);
    await setupUser().click(screen.getByRole('button', { name: 'Next: specials' }));
    const second = fictionalRoundScores.layout[1];
    if (!second) throw new Error('Missing fictional second hole');
    rerender(<GroupHoleEntry {...input} hole={second} />);
    expect(screen.getByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next: specials' })).toBeVisible();
    rerender(<GroupHoleEntry {...input} />);
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
  });

  it('returns to the scores for a conflict and stays there once it is reviewed', async () => {
    const input = twoStep();
    const { rerender } = render(<GroupHoleEntry {...input} />);
    await setupUser().click(screen.getByRole('button', { name: 'Next: specials' }));
    const conflicted = input.rows.map((row, index) => index !== 0 ? row
      : { ...row, draft: { text: '6', baseEtag: null, status: 'conflict' as const } });
    rerender(<GroupHoleEntry {...input} rows={conflicted} />);
    expect(screen.getByRole('button', { name: 'Use saved value for Fictional Player 1' })).toBeVisible();
    // Next would only bounce back to the scores until the conflict is reviewed.
    expect(screen.getByRole('button', { name: 'Next: specials' })).toBeDisabled();
    rerender(<GroupHoleEntry {...input} />);
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('brings the specials heading to the top of the screen after a long scores step', async () => {
    const scrolled: Element[] = [];
    const scrollIntoView = vi.fn(function record(this: Element) { scrolled.push(this); });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    try {
      render(<GroupHoleEntry {...twoStep()} />);
      await setupUser().click(screen.getByRole('button', { name: 'Next: specials' }));
      const stepHeading = screen.getByRole('heading', { name: 'Hole 1 · specials' });
      expect(scrolled).toContain(stepHeading);
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'start', behavior: 'instant' });
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });

  it('opens a step with group choices only, such as Nassau, when no golfer has personal specials', async () => {
    const input = props();
    render(<GroupHoleEntry {...input} afterHole={{ title: 'Game choices', golferIds: [] }} />);
    await setupUser().click(screen.getByRole('button', { name: 'Concede, halve or press' }));
    expect(screen.getByRole('heading', { name: 'Hole 1 · game choices' })).toHaveFocus();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText('Fictional contests')).toBeVisible();
  });

  it('leads with Save & Next Hole when the hole offers only Nassau game choices', () => {
    render(<GroupHoleEntry {...props()} afterHole={{ title: 'Game choices', golferIds: [] }} />);
    const save = screen.getByRole('button', { name: 'Save & Next Hole' });
    expect(save).toHaveClass('primary-score-action');
    expect(screen.getByRole('button', { name: 'Concede, halve or press' })).not.toHaveClass('primary-score-action');
    expect(screen.queryByRole('button', { name: 'Next: game choices' })).not.toBeInTheDocument();
  });

  it('keeps Next leading when the hole has specials to call', () => {
    render(<GroupHoleEntry {...twoStep()} />);
    expect(screen.getByRole('button', { name: 'Next: specials' })).toHaveClass('primary-score-action');
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).not.toHaveClass('primary-score-action');
    expect(screen.queryByRole('button', { name: 'Concede, halve or press' })).not.toBeInTheDocument();
  });

  it('keeps Next leading on a Nassau hole where a press can be declared', () => {
    render(<GroupHoleEntry {...props()} afterHole={{ title: 'Game choices', golferIds: [], pressOffered: true }} />);
    expect(screen.getByRole('button', { name: 'Next: game choices' })).toHaveClass('primary-score-action');
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).not.toHaveClass('primary-score-action');
    expect(screen.queryByRole('button', { name: 'Concede, halve or press' })).not.toBeInTheDocument();
  });
});
