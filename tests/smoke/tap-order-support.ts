import type { Locator, Page } from '@playwright/test';

/** Every tap-order picker is a group named "Golfers in … order". */
export function orderPicker(scope: Page | Locator): Locator {
  return scope.getByRole('group', { name: /^Golfers in .* order$/ });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A golfer's button in the picker: its name is "Golfer" or, once chosen, "Golfer, Closest approach". */
export function golferButton(scope: Page | Locator, displayName: string): Locator {
  return orderPicker(scope).getByRole('button', { name: new RegExp(`^${escapeRegExp(displayName)}(, .*)?$`) });
}

/** Taps golfers one after another, the way a scorer fills the order. */
export async function tapGolfers(scope: Page | Locator, displayNames: readonly string[]): Promise<void> {
  for (const displayName of displayNames) await golferButton(scope, displayName).click();
}

/** Display names for player IDs, looked up on the fixture's cards. */
export function namesOf(cards: readonly { readonly playerId: string; readonly displayName: string }[],
  playerIds: readonly (string | undefined)[]): string[] {
  return playerIds.map((playerId) => {
    const card = cards.find((entry) => entry.playerId === playerId);
    if (!card) throw new Error('Missing fictional golfer');
    return card.displayName;
  });
}
