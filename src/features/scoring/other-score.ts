import type { HoleScore } from '../../domain/scoring';
import { maximumExactHoleStrokes } from '../../domain/scoring';

// The quick buttons cover Birdie to Double; Other opens one past them, at a triple bogey.
const firstOtherOffset = 3;

const namesByOffset: ReadonlyMap<number, string> = new Map([
  [-3, 'Albatross'],
  [-2, 'Eagle'],
  [-1, 'Birdie'],
  [0, 'Par'],
  [1, 'Bogey'],
  [2, 'Double bogey'],
  [3, 'Triple bogey'],
]);

/** The strokes the Other sheet opens with: the golfer's number when there is one, else a triple bogey. */
export function initialOtherStrokes(score: HoleScore | null, par: number): number {
  if (score?.kind === 'strokes') return score.strokes;
  if (score?.kind === 'picked-up' && score.reportedStrokes !== undefined) return score.reportedStrokes;
  return par + firstOtherOffset;
}

/** Whether the sheet opens with the pickup switch on: only for a golfer already marked as a pickup. */
export function initialPickedUp(score: HoleScore | null): boolean {
  return score?.kind === 'picked-up';
}

/** A typed stroke count, or null when it is not a whole number the scorecard accepts. */
export function parseOtherStrokes(text: string): number | null {
  const value = text.trim();
  if (!/^\d+$/.test(value)) return null;
  const strokes = Number(value);
  if (strokes < 1 || strokes > maximumExactHoleStrokes) return null;
  return strokes;
}

/**
 * The entry text the sheet writes. A pickup keeps its reported number (X7): it counts in recorded totals but is
 * never a completed numeric score. The sheet never writes DNF.
 */
export function otherScoreText(strokes: number, pickedUp: boolean): string {
  if (pickedUp) return `X${String(strokes)}`;
  return String(strokes);
}

/** The score's name against par, such as "Triple bogey · +3 on a par 4". */
export function otherScoreDescription(strokes: number, par: number): string {
  const offset = strokes - par;
  const name = namesByOffset.get(offset) ?? `${String(Math.abs(offset))} ${offset > 0 ? 'over' : 'under'}`;
  return `${name} · ${relativeToPar(offset)} on a par ${String(par)}`;
}

function relativeToPar(offset: number): string {
  if (offset === 0) return 'E';
  if (offset > 0) return `+${String(offset)}`;
  return String(offset);
}

