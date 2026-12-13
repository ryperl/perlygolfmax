import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TiltPayoutSummary } from './TiltPayoutSummary';

const award = (playerId: string, place: number, tied: boolean, amountMinor: number) =>
  ({ playerId, displayName: playerId, place, tied, amountMinor });

describe('TiltPayoutSummary', () => {
  it('test 5: lists the winner and both golfers tied for 2nd at $125', () => {
    const payout = { awards: [award('Alex', 1, false, 250_00), award('Blake', 2, true, 125_00),
      award('Casey', 2, true, 125_00)], unallocatedMinor: 0, projected: false };
    render(<TiltPayoutSummary title="Payout" payout={payout} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('1Alex$250.00');
    expect(items[1]).toHaveTextContent('T2Blake$125.00Tied for 2nd, place money split');
    expect(screen.queryByText(/projected/)).not.toBeInTheDocument();
  });

  it('marks each prize as money won, so it reads green', () => {
    render(<TiltPayoutSummary title="Payout" payout={{ awards: [award('Alex', 1, false, 250_00)], unallocatedMinor: 0,
      projected: false }} />);
    expect(screen.getByText('$250.00')).toHaveAttribute('data-money', 'due');
  });

  it('says when no one is in the money and labels pending shares projected', () => {
    render(<TiltPayoutSummary title="Daily prize" payout={{ awards: [], unallocatedMinor: 50_00, projected: true }} />);
    expect(screen.getByRole('heading', { name: 'Daily prize (projected)' })).toBeVisible();
    expect(screen.getByText('No one is in the money yet.')).toBeVisible();
    expect(screen.getByText('Not yet allocated: $50.00')).toBeVisible();
  });
});
