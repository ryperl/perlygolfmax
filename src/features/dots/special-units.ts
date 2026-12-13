/** One-tap values in the value sheet. */
export const quickUnits: readonly number[] = [1, 2, 3, 5, 10];

const wholeNumber = /^\d+$/u;

/**
 * The units typed in the value sheet, or null when they are not a whole number of 1 or more. This matches the
 * game save check, so the sheet never hands over a value that saving would refuse.
 */
export function parseUnits(draft: string): number | null {
  const trimmed = draft.trim();
  if (!wholeNumber.test(trimmed)) return null;
  const units = Number(trimmed);
  if (!Number.isSafeInteger(units) || units < 1) return null;
  return units;
}

/** One unit fewer, never below 1. A draft that is not a number starts again from 1. */
export function oneFewer(draft: string): number {
  const units = parseUnits(draft);
  if (units === null) return 1;
  return Math.max(1, units - 1);
}

/** One unit more. A draft that is not a number starts again from 1; the largest safe whole number stays put. */
export function oneMore(draft: string): number {
  const units = parseUnits(draft);
  if (units === null) return 1;
  if (units >= Number.MAX_SAFE_INTEGER) return units;
  return units + 1;
}
