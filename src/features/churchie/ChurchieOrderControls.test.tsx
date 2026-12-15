import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { golferButton } from '../../test/tap-order';
import { ChurchieOrderControls } from './ChurchieOrderControls';

const players = ['A', 'B', 'C', 'D'].map((playerId) => ({ playerId, displayName: `Fictional golfer ${playerId}` }));
const circuit = [10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6, 7, 8, 9];

describe('Churchie starting order', () => {
  it('uses three approach choices and the remaining golfer, previewing the confirmed three-part rotation', () => {
    const onChange = vi.fn<(ids: readonly string[]) => void>();
    function Editor() {
      const [value, setValue] = useState<readonly string[]>([]);
      return <ChurchieOrderControls mode="approach" value={value} players={players} circuit={circuit} disabled={false}
        onChange={(ids) => { setValue(ids); onChange(ids); }} />;
    }
    render(<Editor />);
    expect(screen.getByRole('heading')).toHaveTextContent('after approaches on hole 10');
    expect(screen.getByText(/Partners pending/)).toBeVisible();
    expect(screen.getByText('Tap: Closest approach')).toBeVisible();
    fireEvent.click(golferButton('Fictional golfer A'));
    expect(screen.getByText('Tap: Farthest approach')).toBeVisible();
    fireEvent.click(golferButton('Fictional golfer D'));
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    // The third tap leaves one golfer, who becomes P2 without a fourth tap.
    fireEvent.click(golferButton('Fictional golfer C'));
    expect(onChange).toHaveBeenLastCalledWith(['A', 'B', 'C', 'D']);
    expect(golferButton('Fictional golfer B')).toHaveAccessibleName('Fictional golfer B, Remaining golfer');
    expect(golferButton('Fictional golfer B')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByText('Preview partner rotation'));
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Holes 10, 11, 12Fictional golfer A + Fictional golfer D vs Fictional golfer B + Fictional golfer C');
    expect(rows[1]).toHaveTextContent('Holes 13, 14, 15Fictional golfer A + Fictional golfer C vs Fictional golfer B + Fictional golfer D');
    expect(rows[2]).toHaveTextContent('Holes 16, 17, 18Fictional golfer A + Fictional golfer B vs Fictional golfer C + Fictional golfer D');
    fireEvent.click(screen.getByRole('button', { name: 'Clear order' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.getByText(/Partners pending/)).toBeVisible();
  });

  it('tapping a chosen golfer clears that position and every later one, so the order is redone from there', () => {
    const onChange = vi.fn();
    render(<ChurchieOrderControls mode="tee" value={['A', 'B', 'C', 'D']} players={players} circuit={circuit} disabled={false} onChange={onChange} />);
    fireEvent.click(golferButton('Fictional golfer C'));
    expect(onChange).toHaveBeenCalledWith(['A', 'B', '', '']);
  });

  it('undoing the only chosen golfer clears the order to empty, the same as Clear order', () => {
    const onChange = vi.fn();
    render(<ChurchieOrderControls mode="approach" value={['A', '', '', '']} players={players} circuit={circuit}
      disabled={false} onChange={onChange} />);
    fireEvent.click(golferButton('Fictional golfer A'));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('keeps a disabled setup editor readonly without changing the order', () => {
    const onChange = vi.fn();
    render(<ChurchieOrderControls mode="tee" value={['A', 'B', 'C', 'D']} players={players} circuit={circuit}
      disabled onChange={onChange} />);
    expect(golferButton('Fictional golfer D')).toBeDisabled();
    fireEvent.click(golferButton('Fictional golfer D'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
