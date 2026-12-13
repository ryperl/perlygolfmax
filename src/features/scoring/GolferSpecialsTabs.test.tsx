import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { setupUser } from '../../test/user-event';
import { GolferSpecialsTabs } from './GolferSpecialsTabs';
import type { SpecialsTabGolfer } from './GolferSpecialsTabs';

const golfers: readonly SpecialsTabGolfer[] = [
  { playerId: 'fictional-1', name: 'Fictional Avery', scoreText: '4', specialsHeld: 2 },
  { playerId: 'fictional-2', name: 'Fictional Blake', scoreText: 'X7', specialsHeld: 0 },
  { playerId: 'fictional-3', name: 'Fictional Casey', scoreText: '' },
];

function Tabs() {
  const [selected, setSelected] = useState('fictional-1');
  return <GolferSpecialsTabs golfers={golfers} selectedId={selected} onSelect={setSelected}>
    <p>Specials for {selected}</p>
  </GolferSpecialsTabs>;
}

describe('golfer specials tabs', () => {
  it('names each golfer with their score and specials, and shows the chosen golfer’s panel', async () => {
    render(<Tabs />);
    const user = setupUser();
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-label'))).toEqual([
      'Fictional Avery · Score 4 · 2 specials', 'Fictional Blake · Score X7 · none yet', 'Fictional Casey · No score',
    ]);
    expect(screen.getByRole('tabpanel', { name: /^Fictional Avery/ })).toHaveTextContent('Specials for fictional-1');
    await user.click(screen.getByRole('tab', { name: /^Fictional Blake/ }));
    expect(screen.getByRole('tab', { name: /^Fictional Blake/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Specials for fictional-2');
  });

  it('shows the specials held as a number in a circle, marked only when the golfer holds one', () => {
    render(<Tabs />);
    const counts = screen.getAllByRole('tab').map((tab) => tab.querySelector('.specials-tab-count'));
    expect(counts.map((count) => count?.textContent)).toEqual(['2', '0', undefined]);
    expect(counts[0]).toHaveAttribute('aria-hidden', 'true');
    expect(counts[0]).toHaveAttribute('data-held', 'true');
    expect(counts[1]).not.toHaveAttribute('data-held');
    expect(screen.getByRole('tab', { name: /^Fictional Avery/ })).toHaveTextContent('Score 4');
    expect(screen.queryByText('2 specials')).not.toBeInTheDocument();
  });

  it('moves between golfers with arrows, Home and End, wrapping at both ends', async () => {
    render(<Tabs />);
    const user = setupUser();
    const first = screen.getByRole('tab', { name: /^Fictional Avery/ });
    first.focus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: /^Fictional Casey/ })).toHaveFocus();
    expect(screen.getByRole('tab', { name: /^Fictional Casey/ })).toHaveAttribute('tabindex', '0');
    await user.keyboard('{ArrowRight}');
    expect(first).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Specials for fictional-3');
    await user.keyboard('{Home}');
    expect(first).toHaveAttribute('aria-selected', 'true');
  });
});
