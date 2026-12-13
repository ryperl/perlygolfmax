import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import type { TestUser } from '../../test/user-event';
import { dotsFixture } from '../dots/dots.test-support';
import { stubModalDialogs } from '../dots/specials.test-support';
import { OwnerScoresView } from './OwnerScoresView';
import { backToScores, memoryScores, openGolferSpecials } from './scoring.test-support';

stubModalDialogs();

/** Individual Dots on unplayed holes, opened on hole 1's entry. */
async function openEntry(user: TestUser) {
  const f = dotsFixture();
  const round = { ...f.round, cards: f.round.cards.map((card) => ({ ...card,
    holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'unplayed' as const } })) })) };
  const store = memoryScores(round);
  render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
  await screen.findByRole('heading', { name: 'Round scorecard' });
  await user.click(screen.getByRole('button', { name: 'Enter scores' }));
  await user.click(screen.getByRole('button', { name: 'Par for blanks' }));
  const golfer = round.cards[0]?.displayName;
  if (golfer === undefined) throw new Error('Missing fictional golfer.');
  return { store, golfer };
}

describe('Undo on the specials step', () => {
  it('takes back chip changes one at a time, newest first, without saving', async () => {
    const user = setupUser();
    const { store, golfer } = await openEntry(user);
    await openGolferSpecials(user, golfer);
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: `Dime for ${golfer}` }));
    await user.click(screen.getByRole('button', { name: `Increase Sandy for ${golfer}` }));
    expect(screen.getByRole('checkbox', { name: `Dime for ${golfer}` })).toBeChecked();
    expect(screen.getByRole('spinbutton', { name: `Sandy count · ${golfer}` })).toHaveValue(1);
    await user.click(undo);
    expect(screen.getByRole('spinbutton', { name: `Sandy count · ${golfer}` })).toHaveValue(0);
    expect(screen.getByRole('checkbox', { name: `Dime for ${golfer}` })).toBeChecked();
    await user.click(undo);
    expect(screen.getByRole('checkbox', { name: `Dime for ${golfer}` })).not.toBeChecked();
    expect(undo).toBeDisabled();
    expect(store.client.save).not.toHaveBeenCalled();
  });

  it('starts over when entry goes back to the scores, so a score change is never undone', async () => {
    const user = setupUser();
    const { golfer } = await openEntry(user);
    await openGolferSpecials(user, golfer);
    await user.click(screen.getByRole('checkbox', { name: `Dime for ${golfer}` }));
    await backToScores(user);
    await openGolferSpecials(user, golfer);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: `Dime for ${golfer}` })).toBeChecked();
  });
});
