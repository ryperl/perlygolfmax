import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import type { RoundScores } from '../../domain/scoring';
import { calculateGameResults } from '../../domain/stableford';
import { strokeGamesRound } from '../../domain/stroke-games.test-support';
import { turnPressNassau } from '../nassau/turn-press.test-support';
import { OwnerScoresView } from './OwnerScoresView';
import { memoryScores } from './scoring.test-support';

/** A two-golfer round with a $5 turn-press Nassau, scored through the turn with golfer 2 exactly 1 down. */
function fixture(): { round: RoundScores; gameId: string } {
  const f = turnPressNassau();
  const base = strokeGamesRound();
  const games = [f.game];
  const round: RoundScores = { ...base, setupLocked: true, nassauTurnPress: true,
    supportedGameKinds: ['nassau'], groups: f.snapshot.groups, cards: f.cards,
    layout: f.snapshot.teeProfile.holes,
    games: { configuration: { eventId: base.eventId, roundId: base.roundId, etag: 'fictional-games-v1', games },
      results: calculateGameResults(games, f.snapshot, f.cards) } };
  return { round, gameId: f.game.id };
}

describe('Nassau turn press in the scoring workflow', () => {
  it('stages the chip after the group\'s scores and saves it with hole 10 on the group-first card', async () => {
    const { round, gameId } = fixture();
    const store = memoryScores(round);
    const user = setupUser();
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '10');
    await user.click(screen.getByRole('button', { name: 'Par for blanks' }));
    // The group enters every score first, then the after-hole step holds the match choices.
    expect(screen.queryByRole('button', { name: /Press the back/ })).not.toBeInTheDocument();
    // A press can be declared on this hole, so Next keeps the lead over Save & Next Hole.
    await user.click(screen.getByRole('button', { name: 'Next: game choices' }));
    await user.click(await screen.findByRole('button', { name: 'Press the back: $5.00 → $10.00' }));
    expect(screen.getByText(/Not saved yet/)).toBeInTheDocument();
    expect(store.client.save).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('form', { name: 'Group 1 hole 11 entry' });
    const calls = vi.mocked(store.client.save).mock.calls;
    const first = calls[0];
    expect(first?.[2]).toBe(round.cards[0]?.playerId);
    expect(first?.[3]).toBe(10);
    const record = first?.[4].nassau?.[0];
    expect(record).toMatchObject({ number: 10, gameId,
      turnPresses: [{ pressingSide: 'b', startHole: 10, declaredAfterHole: 9 }] });
    expect(record?.turnPresses?.[0]?.betId).toMatch(/:back$/);
    expect(calls.slice(1).every((call) => call[4].nassau === undefined)).toBe(true);
  });
});
