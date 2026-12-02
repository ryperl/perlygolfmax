import type { NassauResults } from '../../domain/nassau';

function count(result: NassauResults, code: 'superseded-outcome' | 'superseded-press'): number {
  return result.issues.filter((issue) => issue.code === code).length;
}

function plural(amount: number, one: string, many: string): string {
  return `${String(amount)} ${amount === 1 ? one : many}`;
}

/** Saved presses that block the game: stale ones, not those kept for review after the sides changed. */
export function blockingStalePressCount(result: NassauResults): number {
  return result.stalePresses.length - count(result, 'superseded-press');
}

/**
 * Says which hole decisions and presses were saved for sides that have since changed, or null when there are
 * none. They stay on the cards but are not counted, so the scorer can decide whether to enter them again.
 */
export function earlierSidesReview(result: NassauResults): string | null {
  const decisions = count(result, 'superseded-outcome');
  const presses = count(result, 'superseded-press');
  if (decisions === 0 && presses === 0) return null;
  const parts: string[] = [];
  if (decisions > 0) parts.push(plural(decisions, 'hole with a concession or halve', 'holes with concessions or halves'));
  if (presses > 0) parts.push(plural(presses, 'manual press', 'manual presses'));
  return `Needs review: ${parts.join(' and ')} saved for earlier sides. Kept on the cards, not counted.`;
}
