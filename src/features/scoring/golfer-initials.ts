/** The word's first character, whole even outside the basic plane, in capitals. */
function initialOf(word: string): string {
  const code = word.codePointAt(0);
  if (code === undefined) return '';
  return String.fromCodePoint(code).toUpperCase();
}

/**
 * Up to two initials for a golfer's avatar: the first letters of the first and last words ("Riley Park" → "RP").
 * A one-word name gives one letter. The avatar is decoration; the name always shows beside it.
 */
export function golferInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter((word) => word.length > 0);
  const first = words[0];
  if (first === undefined) return '';
  const last = words.at(-1);
  if (words.length === 1 || last === undefined) return initialOf(first);
  return initialOf(first) + initialOf(last);
}
