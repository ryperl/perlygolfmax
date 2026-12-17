import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { InternalGameSettlement, InternalSettlementPlayer } from '../../domain/dot-settlement';
import { InternalSettlement } from './InternalSettlement';

function player(playerId: string, displayName: string, totalDots: number): InternalSettlementPlayer {
  return { playerId, displayName, baseDots: 0, specialDots: totalDots, totalDots, netMinor: null };
}

/** Two fictional golfers share a name; the second saved one has more dots, so it ranks first. */
function settlement(): InternalGameSettlement {
  return { version: 1, groupNumber: 1, gameIds: ['fictional-dots'], currency: 'USD', stakeMinor: null,
    status: 'points-only', totalToSettleMinor: null, pairwise: [],
    players: [player('a', 'Rory Pine', 1), player('b', 'Rory Pine', 5), player('c', 'Alex Quill', 3)] };
}

function shownInitials(container: HTMLElement): (string | undefined)[] {
  return [...container.querySelectorAll<HTMLElement>('[data-initials]')].map((element) => element.dataset.initials);
}

describe('internal settlement names', () => {
  it('numbers golfers with identical names in the ranked order shown', () => {
    const { container } = render(<InternalSettlement settlement={settlement()} ranked />);
    expect(shownInitials(container)).toEqual(['RPine1', 'AQ', 'RPine2']);
  });

  it('numbers them in saved order when the list is not ranked', () => {
    const { container } = render(<InternalSettlement settlement={settlement()} />);
    expect(shownInitials(container)).toEqual(['RPine1', 'RPine2', 'AQ']);
  });
});

describe('internal settlement counts', () => {
  it('says "1 dot" for exactly one, and "dots" for zero, several or unavailable totals', () => {
    const counts = { ...settlement(), players: [player('a', 'Rory Pine', 1), player('b', 'Alex Quill', 0),
      player('c', 'Sam Reed', 3), { ...player('d', 'Jo Vale', 0), totalDots: null }] };
    const { container } = render(<InternalSettlement settlement={counts} />);
    const shown = [...container.querySelectorAll('.internal-settlement-points')].map((element) => element.textContent);
    expect(shown).toEqual(['1 dot', '0 dots', '3 dots', '—']);
  });

  it('uses "1 point" for points games', () => {
    const { container } = render(<InternalSettlement settlement={settlement()} unit="points" />);
    expect(container.querySelector('.internal-settlement-points')?.textContent).toBe('1 point');
  });
});

/**
 * Two fictional golfers at $1.00 per dot: Alex Quill earned 4 dots, Rory Pine 2,
 * so Rory owes Alex $2.00 head to head and the net totals match.
 */
function pairSettlement(): InternalGameSettlement {
  const alex = { ...player('alex', 'Alex Quill', 4), netMinor: 200 };
  const rory = { ...player('rory', 'Rory Pine', 2), netMinor: -200 };
  return { version: 1, groupNumber: 1, gameIds: ['fictional-dots'], currency: 'USD', stakeMinor: 100,
    status: 'complete', totalToSettleMinor: 200, players: [alex, rory],
    pairwise: [{ fromPlayerId: 'rory', toPlayerId: 'alex', amountMinor: 200 }] };
}

function playerRow(name: string): HTMLElement {
  const row = screen.getAllByRole('listitem').find((item) => item.querySelector('summary')?.textContent.includes(name));
  if (!row) throw new Error(`No settlement row for ${name}`);
  return row;
}

describe('internal settlement money wording', () => {
  it('says who owes whom in each head-to-head comparison, using dollar signs', () => {
    render(<InternalSettlement settlement={pairSettlement()} />);
    const rory = within(playerRow('Rory Pine'));
    expect(rory.getByText('−$2.00', { selector: 'strong' })).toBeInTheDocument();
    expect(rory.getByText('Owes Alex Quill $2.00')).toBeInTheDocument();
    const alex = within(playerRow('Alex Quill'));
    expect(alex.getByText('+$2.00', { selector: 'strong' })).toBeInTheDocument();
    expect(alex.getByText('Due $2.00 from Rory Pine')).toBeInTheDocument();
  });

  it('marks paying amounts as owes and collecting ones as due, so pages color them red and green', () => {
    render(<InternalSettlement settlement={pairSettlement()} />);
    const rory = within(playerRow('Rory Pine'));
    expect(rory.getByText('−$2.00', { selector: 'strong' })).toHaveAttribute('data-money', 'owes');
    expect(rory.getByText('Owes Alex Quill $2.00')).toHaveAttribute('data-money', 'owes');
    const alex = within(playerRow('Alex Quill'));
    expect(alex.getByText('+$2.00', { selector: 'strong' })).toHaveAttribute('data-money', 'due');
    expect(alex.getByText('Due $2.00 from Rory Pine')).toHaveAttribute('data-money', 'due');
  });

  it('shows the rate and total without the USD code', () => {
    const { container } = render(<InternalSettlement settlement={pairSettlement()} />);
    expect(screen.getByText('$1.00 per dot difference against each other golfer.')).toBeInTheDocument();
    expect(screen.getByText(/^Total to settle: \$2\.00/)).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/USD|Ahead|Behind/);
  });
});
