import type { NassauResults } from '../../domain/nassau';

type ReviewCode = 'superseded-outcome' | 'superseded-press' | 'superseded-turn-press' | 'stale-turn-press';

function count(result: NassauResults, code: ReviewCode): number {
  return result.issues.filter((issue) => issue.code === code).length;
}

function plural(amount: number, one: string, many: string): string {
  return `${String(amount)} ${amount === 1 ? one : many}`;
}

/** Saved presses that block the game: stale ones, not those kept for review after the sides changed. */
export function blockingStalePressCount(result: NassauResults): number {
  return result.stalePresses.length - count(result, 'superseded-press');
}

/** Saved turn presses that no longer fit their first nine: kept, not counted, and holding the game's money. */
export function heldTurnPressCount(result: NassauResults): number {
  return count(result, 'stale-turn-press');
}

/** The IDs of matches whose saved turn press is held for review. */
export function heldTurnPressMatchIds(result: NassauResults): ReadonlySet<string> {
  const held = new Set(result.issues.filter((issue) => issue.code === 'stale-turn-press').map((issue) => issue.pressId));
  const presses = result.staleTurnPresses ?? [];
  return new Set(presses.filter((press) => held.has(press.id)).map((press) => press.matchId));
}

/** Says how many turn presses are held for review, or null when none are. */
export function heldTurnPressReview(result: NassauResults): string | null {
  const held = heldTurnPressCount(result);
  if (held === 0) return null;
  const what = plural(held, 'turn press no longer fits its', 'turn presses no longer fit their');
  return `Held for review: ${what} saved first nine. Kept on the card, not counted; `
    + 'the planned settlement waits until the first-nine scores are checked.';
}

/**
 * Says which hole decisions and presses were saved for sides that have since changed, or null when there are
 * none. They stay on the cards but are not counted, so the scorer can decide whether to enter them again.
 */
export function earlierSidesReview(result: NassauResults): string | null {
  const decisions = count(result, 'superseded-outcome');
  const presses = count(result, 'superseded-press');
  const turnPresses = count(result, 'superseded-turn-press');
  if (decisions === 0 && presses === 0 && turnPresses === 0) return null;
  const parts: string[] = [];
  if (decisions > 0) parts.push(plural(decisions, 'hole with a concession or halve', 'holes with concessions or halves'));
  if (presses > 0) parts.push(plural(presses, 'manual press', 'manual presses'));
  if (turnPresses > 0) parts.push(plural(turnPresses, 'turn press', 'turn presses'));
  return `Needs review: ${parts.join(' and ')} saved for earlier sides. Kept on the cards, not counted.`;
}
