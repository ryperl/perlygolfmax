import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { TiltEventInput } from '../../domain/tilt-standings';
import type { TiltScore } from '../../domain/tilt';
import { TiltEventView } from './TiltEventView';

/** Par-4 holes; each number is strokes relative to par, missing holes are unplayed. */
function holes(toPar: readonly number[]) {
  return Array.from({ length: 18 }, (_, index) => {
    const result = toPar[index];
    const score: TiltScore = result === undefined ? { kind: 'unplayed' } : { kind: 'strokes', strokes: 4 + result };
    return { number: index + 1, par: 4, strokeIndex: index + 1, score };
  });
}

// Acceptance test 1 for Alex (16 points, waiting at 1x); Blake has only birdied hole 1 and is on 2x TILT.
const event: TiltEventInput = {
  roster: [{ playerId: 'alex', displayName: 'Alex Fairway' }, { playerId: 'blake', displayName: 'Blake Birdie' }],
  rounds: [{
    roundId: 'r1', name: 'Round 1: Fictional Links', players: [
      { playerId: 'alex', courseHandicap: 0, holes: holes([0, -1, -1, 2, -2, 0]) },
      { playerId: 'blake', courseHandicap: 0, holes: holes([-1]) },
    ],
  }],
};

describe('TiltEventView', () => {
  it('shows each golfer’s multiplier for the next hole and points per hole', () => {
    render(<TiltEventView event={event} />);
    const scorecard = screen.getByRole('region', { name: 'Round 1: Fictional Links Tilt scorecard' });
    const blake = within(scorecard).getByRole('row', { name: /Blake Birdie/ });
    expect(within(blake).getByText('2x TILT')).toBeVisible();
    const alex = within(scorecard).getByRole('row', { name: /Alex Fairway/ });
    expect(within(alex).getByLabelText('Hole 4: double bogey or worse at 3x, -12 points')).toBeVisible();
    expect(within(alex).getByLabelText('Hole 7: not played yet')).toBeInTheDocument();
  });

  it('ranks the event leaderboard and labels the payout projected while rounds are unfinished', () => {
    render(<TiltEventView event={event} />);
    const leaderboard = screen.getByRole('table', { name: 'Event leaderboard, payouts projected' });
    const rows = within(leaderboard).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('1Alex Fairway+161/1$250.00');
    expect(rows[2]).toHaveTextContent('2Blake Birdie+41/1$150.00');
    expect(screen.getByText('Not yet allocated: $100.00')).toBeVisible();
  });

  it('recalculates when a setting changes', async () => {
    const user = userEvent.setup();
    render(<TiltEventView event={event} exploreSettings />);
    await user.click(screen.getByText('Organizer settings'));
    await user.click(screen.getByRole('radio', { name: 'Off: 0' }));
    const leaderboard = screen.getByRole('table', { name: /^Event leaderboard/ });
    expect(within(leaderboard).getByText('+28')).toBeVisible();
  });

  it('locks scoring rules once a score is saved, but keeps payout editable', async () => {
    const user = userEvent.setup();
    render(<TiltEventView event={event} />);
    await user.click(screen.getByText('Organizer settings'));
    expect(screen.getByRole('group', { name: 'Scoring' })).toBeDisabled();
    expect(screen.getByRole('group', { name: 'Payout' })).toBeEnabled();
  });

  it('lets the demo explore scoring rules after scores exist', async () => {
    const user = userEvent.setup();
    render(<TiltEventView event={event} exploreSettings />);
    await user.click(screen.getByText('Organizer settings'));
    expect(screen.getByRole('group', { name: 'Scoring' })).toBeEnabled();
    expect(screen.getByText(/In a real\s+event they lock/)).toBeVisible();
  });
});
