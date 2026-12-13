import { screen } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

type User = ReturnType<typeof userEvent.setup>;

function escapeForPattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The golfer's button on the visible groups board. */
export function golferOnBoard(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

/** Moves a golfer on the visible groups board the way an organizer does: tap the golfer, then tap Place. */
export async function placeOnBoard(user: User, name: string, target: number | 'new' | 'none') {
  await user.click(golferOnBoard(name));
  if (target === 'none') {
    await user.click(screen.getByRole('button', { name: new RegExp(`^Take ${escapeForPattern(name)} out of Group`) }));
    return;
  }
  if (target === 'new') {
    await user.click(screen.getByRole('button', { name: new RegExp(`^Place ${escapeForPattern(name)} in new Group`) }));
    return;
  }
  await user.click(screen.getByRole('button', { name: `Place ${name} in Group ${String(target)}` }));
}

/**
 * "Group 2" for a golfer in Group 2, or "none" while they are not in a group. Reads the round shown, or with
 * `anyRound` the first round's board even while its step is hidden.
 */
export function boardGroupOf(name: string, anyRound = false): string {
  const golfer = screen.getAllByText(name, { selector: '.group-golfer-name' })
    .find((element) => anyRound || element.closest('[hidden]') === null);
  const card = golfer?.closest('section[aria-label^="Group "]');
  return card?.getAttribute('aria-label') ?? 'none';
}
