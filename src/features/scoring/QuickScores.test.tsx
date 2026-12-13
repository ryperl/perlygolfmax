import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import { QuickScores } from './QuickScores';

describe('quick scores', () => {
  it('offers Birdie, Par, Bogey and Double against the golfer’s own par and marks the chosen one', async () => {
    const onPick = vi.fn();
    render(<QuickScores displayName="Fictional golfer" par={3} score={{ kind: 'strokes', strokes: 3 }} disabled={false}
      onPick={onPick} />);
    const group = within(screen.getByLabelText('Quick scores for Fictional golfer'));
    const buttons = group.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['2Birdie', '3Par', '4Bogey', '5Double']);
    expect(group.getByRole('button', { name: 'Par: 3 strokes for Fictional golfer' })).toHaveAttribute('aria-pressed', 'true');
    expect(group.getByRole('button', { name: 'Bogey: 4 strokes for Fictional golfer' })).toHaveAttribute('aria-pressed', 'false');
    await setupUser().click(group.getByRole('button', { name: 'Double: 5 strokes for Fictional golfer' }));
    expect(onPick).toHaveBeenCalledWith('5');
  });

  it('keeps a pickup a pickup and leaves blanks unchosen', async () => {
    const onPick = vi.fn();
    const { rerender } = render(<QuickScores displayName="Fictional golfer" par={4} score={{ kind: 'picked-up' }}
      disabled={false} onPick={onPick} />);
    await setupUser().click(screen.getByRole('button', { name: 'Double: X6 pickup for Fictional golfer' }));
    expect(onPick).toHaveBeenCalledWith('X6');
    rerender(<QuickScores displayName="Fictional golfer" par={4} score={{ kind: 'unplayed' }} disabled={false}
      onPick={onPick} />);
    for (const button of screen.getAllByRole('button')) expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  it('disables every choice while entry is read-only', () => {
    render(<QuickScores displayName="Fictional golfer" par={4} score={null} disabled={true} onPick={vi.fn()} />);
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
  });
});
