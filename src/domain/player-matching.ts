import { comparePlayerNames } from './player-order.js';

interface NamedPlayer {
  readonly id: string;
  readonly displayName: string;
}

/** Fewer typed characters than this match too many golfers to be useful. */
const minimumSearchLength = 2;

/** Lowercase words without accents or punctuation, so "O'Neil, Bo" and "bo oneil" compare alike. */
export function nameWords(displayName: string): readonly string[] {
  const plain = displayName.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const joined = plain.replace(/['’.]/g, '');
  return joined.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0);
}

/**
 * True when every word in `short` starts a different word in `long`, in any order. Longer typed
 * words go first: two typed words either start the same saved words (one is a prefix of the
 * other) or none in common, so taking the most specific word first never blocks a valid
 * pairing. "Jo John" therefore matches "John Jones", with no backtracking.
 */
function wordsStartWords(short: readonly string[], long: readonly string[]): boolean {
  if (short.length === 0 || short.length > long.length) return false;
  const unused = [...long];
  const mostSpecificFirst = [...short].sort((left, right) => right.length - left.length);
  for (const word of mostSpecificFirst) {
    const match = unused.findIndex((candidate) => candidate.startsWith(word));
    if (match < 0) return false;
    unused.splice(match, 1);
  }
  return true;
}

/**
 * Saved players whose name could be the one being typed: "Bo Fict" finds "Bo Fictional", and
 * "Robert Fictional" finds "Rob Fictional". Used to offer existing golfers before creating one.
 */
export function similarPlayers<T extends NamedPlayer>(typed: string, players: readonly T[]): readonly T[] {
  const words = nameWords(typed);
  if (words.join('').length < minimumSearchLength) return [];
  const matches = players.filter((player) => {
    const saved = nameWords(player.displayName);
    return wordsStartWords(words, saved) || wordsStartWords(saved, words);
  });
  return [...matches].sort(comparePlayerNames);
}

/** The same words in any order, so "Fictional, Bo" and "Bo Fictional" share a key. Empty for a name with no words. */
export function sameNameKey(displayName: string): string {
  return [...nameWords(displayName)].sort().join(' ');
}

/** Groups of two or more saved players with the same name, for the organizer to review. */
export function duplicateNameGroups<T extends NamedPlayer>(players: readonly T[]): readonly (readonly T[])[] {
  const groups = new Map<string, T[]>();
  for (const player of players) {
    const key = sameNameKey(player.displayName);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), player]);
  }
  const repeated: { readonly first: T; readonly members: readonly T[] }[] = [];
  for (const group of groups.values()) {
    const members = [...group].sort(comparePlayerNames);
    const first = members[0];
    if (first && members.length > 1) repeated.push({ first, members });
  }
  repeated.sort((left, right) => comparePlayerNames(left.first, right.first));
  return repeated.map((group) => group.members);
}
