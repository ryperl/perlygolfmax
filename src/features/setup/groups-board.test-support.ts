import { screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

type User = ReturnType<typeof userEvent.setup>;

function escapeForPattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The groups board on screen. Other rounds' boards and other setup steps stay mounted under `[hidden]`, and a
 * role query over the whole setup form is slow (it timed out tests on CI), so board queries start here.
 */
function visibleBoard(): HTMLElement {
  const boards = [...document.querySelectorAll<HTMLElement>('.group-board')];
  const board = boards.find((element) => element.closest('[hidden]') === null);
  if (!board) throw new Error('No visible groups board.');
  return board;
}

/** The golfer's button on the visible groups board. */
export function golferOnBoard(name: string): HTMLElement {
  return within(visibleBoard()).getByRole('button', { name });
}

/** Moves a golfer on the visible groups board the way an organizer does: tap the golfer, then tap Place. */
export async function placeOnBoard(user: User, name: string, target: number | 'new' | 'none') {
  await user.click(golferOnBoard(name));
  if (target === 'none') {
    await user.click(within(visibleBoard()).getByRole('button', { name: new RegExp(`^Take ${escapeForPattern(name)} out of Group`) }));
    return;
  }
  if (target === 'new') {
    await user.click(within(visibleBoard()).getByRole('button', { name: new RegExp(`^Place ${escapeForPattern(name)} in new Group`) }));
    return;
  }
  await user.click(within(visibleBoard()).getByRole('button', { name: `Place ${name} in Group ${String(target)}` }));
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
