import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import type { TestUser } from '../../test/user-event';
import { dotsFixture } from '../dots/dots.test-support';
import { fictionalKpRound } from '../kp/kp.test-support';
import { stubModalDialogs } from '../dots/specials.test-support';
import { OwnerScoresView } from './OwnerScoresView';
import { backToScores, memoryScores, openGolferSpecials, openSpecialsStep } from './scoring.test-support';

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

/** Opens the group's KP sheet on the specials step, picks the closest golfer and stages whole feet. */
async function stageKpFeet(user: TestUser, name: string, feet: string) {
  await openSpecialsStep(user);
  await user.click(screen.getByRole('button', { name: /^KP · / }));
  const sheet = within(screen.getByRole('dialog'));
  await user.click(sheet.getByRole('radio', { name }));
  await user.clear(sheet.getByLabelText('Feet'));
  await user.type(sheet.getByLabelText('Feet'), feet);
  await user.click(sheet.getByRole('button', { name: 'Save' }));
}

describe('Undo after a KP holder change', () => {
  it('gives the KP back to the previous holder in one step', async () => {
    const round = fictionalKpRound();
    const [first, second] = round.cards;
    if (!first || !second) throw new Error('Missing fictional golfers.');
    const store = memoryScores(round);
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId}
      onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await stageKpFeet(user, first.displayName, '6');
    // Choosing the second golfer stages their KP and removes the first golfer's: two drafts from one pick.
    await stageKpFeet(user, second.displayName, '4');
    expect(screen.getByRole('button', { name: /^KP · / })).toHaveTextContent(`KP · ${second.displayName} · 4 ft 0 in`);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: /^KP · / })).toHaveTextContent(`KP · ${first.displayName} · 6 ft 0 in`);
    expect(store.client.save).not.toHaveBeenCalled();
  });
});
