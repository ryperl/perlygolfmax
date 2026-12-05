import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TiltPlayerRound } from '../../domain/tilt';
import { TiltRoundLeaderboard } from './TiltLeaderboard';

function round(status: TiltPlayerRound['status'], points: number | null, holesCounted: number): TiltPlayerRound {
  return { roundId: 'r1', playerId: 'p', status, startingMultiplier: 1, currentMultiplier: 1, points, holesCounted,
    totalHoles: 18, birdiesOrBetter: 0, backNinePoints: 0, holes: [] };
}

describe('TiltRoundLeaderboard', () => {
  it('shows F for a finished round, holes counted otherwise, and no rank before a score', () => {
    const rows = [
      { playerId: 'a', displayName: 'Alex', place: 1, round: round('complete', 40, 18) },
      { playerId: 'b', displayName: 'Blake', place: 2, round: round('in-progress', 12, 7) },
      { playerId: 'c', displayName: 'Casey', place: null, round: round('not-started', null, 0) },
    ];
    render(<TiltRoundLeaderboard roundName="Round 1" rows={rows} />);
    const body = within(screen.getByRole('table', { name: 'Round 1 leaderboard' })).getAllByRole('row').slice(1);
    expect(body.map((row) => row.textContent)).toEqual(['1Alex+40F', '2Blake+127', '–CaseyNot started0']);
  });

  it('labels unavailable and waiting rounds differently from a round without scores', () => {
    const rows = [
      { playerId: 'd', displayName: 'Devon', place: null, round: round('unavailable', null, 0) },
      { playerId: 'e', displayName: 'Ellis', place: null, round: round('waiting', null, 0) },
    ];
    render(<TiltRoundLeaderboard roundName="Round 2" rows={rows} />);
    const body = within(screen.getByRole('table', { name: 'Round 2 leaderboard' })).getAllByRole('row').slice(1);
    expect(body.map((row) => row.textContent)).toEqual(['–DevonUnavailable–', '–EllisWaiting0']);
  });
});
