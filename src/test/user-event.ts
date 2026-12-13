import userEvent from '@testing-library/user-event';

/** The session type `setupUser` returns, for helpers that take a user as a parameter. */
export type TestUser = ReturnType<typeof userEvent.setup>;

/**
 * Starts a user-event session that does not pause between keystrokes and pointer steps.
 *
 * user-event's default `delay: 0` still waits a timer tick after every key, which adds up to seconds in the long
 * score-entry flows. React updates still flush after each event because Testing Library wraps them in `act`. A test
 * that checks timing between events should call `userEvent.setup()` itself and say why.
 */
export function setupUser(): TestUser {
  return userEvent.setup({ delay: null });
}
