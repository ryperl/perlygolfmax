import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HoleStrokes } from './HoleStrokes';

describe('hole stroke indicator', () => {
  it('shows a dot per stroke with a spoken count', () => {
    render(<HoleStrokes value={{ kind: 'same', strokes: 2 }} />);
    const mark = screen.getByRole('img', { name: 'Receives 2 strokes on this hole' });
    expect(mark).toHaveTextContent('●●');
  });
  it('switches to a number when there are too many strokes for dots', () => {
    render(<HoleStrokes value={{ kind: 'same', strokes: 4 }} />);
    expect(screen.getByRole('img', { name: 'Receives 4 strokes on this hole' })).toHaveTextContent('●×4');
  });
  it('says a plus golfer gives strokes', () => {
    render(<HoleStrokes value={{ kind: 'same', strokes: -1 }} />);
    expect(screen.getByRole('img', { name: 'Gives 1 stroke on this hole' })).toHaveTextContent('Gives 1');
  });
  it('names each game when their strokes differ, keeping unavailable explicit', () => {
    render(<HoleStrokes value={{ kind: 'per-game', games: [
      { name: 'Fictional Skins', strokes: 1 }, { name: 'Fictional Nines', strokes: 0 }, { name: 'Fictional Wolf', strokes: null },
    ] }} />);
    expect(screen.getByText('Strokes this hole: Fictional Skins 1 · Fictional Nines 0 · Fictional Wolf unavailable')).toBeVisible();
  });
  it('renders nothing without a summary', () => {
    const { container } = render(<HoleStrokes value={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
