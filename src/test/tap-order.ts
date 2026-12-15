import { screen, within } from '@testing-library/react';
import type { TestUser } from './user-event';

/** Every tap-order picker is a group named "Golfers in … order". */
const anyPicker = /^Golfers in .* order$/;

/** Finds the one tap-order picker on screen, or the one with this name. */
export function orderPicker(name: string | RegExp = anyPicker): HTMLElement {
  return screen.getByRole('group', { name });
}

export function queryOrderPicker(name: string | RegExp = anyPicker): HTMLElement | null {
  return screen.queryByRole('group', { name });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A golfer's button, chosen or not: its name is "Golfer" or "Golfer, Closest approach". */
export function golferButton(displayName: string, picker: HTMLElement = orderPicker()): HTMLElement {
  return within(picker).getByRole('button', { name: new RegExp(`^${escapeRegExp(displayName)}(, .*)?$`) });
}

/** Taps golfers one after another, the way a scorer fills the order. */
export async function tapGolfers(user: TestUser, displayNames: readonly string[],
  picker: HTMLElement = orderPicker()): Promise<void> {
  for (const displayName of displayNames) await user.click(golferButton(displayName, picker));
}
