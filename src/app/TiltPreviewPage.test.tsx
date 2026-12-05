import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TiltPreviewPage } from './TiltPreviewPage';

describe('TiltPreviewPage', () => {
  it('shows the fictional Tilt event with its leaderboard and payout', () => {
    render(<TiltPreviewPage />);
    expect(screen.getByRole('heading', { name: 'Tilt', level: 1 })).toBeVisible();
    expect(screen.getByRole('table', { name: 'Event leaderboard, payouts projected' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Payout (projected)' })).toBeVisible();
  });
});
