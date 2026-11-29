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
 * True when every word in `short` starts a different word in `long`, in any order. Tries every
 * pairing, so "Jo John" matches "John Jones" even though "jo" also starts "john". Names have a
 * handful of words, so the search stays tiny.
 */
function wordsStartWords(short: readonly string[], long: readonly string[]): boolean {
  if (short.length === 0 || short.length > long.length) return false;
  return pairRemaining(short, long, new Set());
}

function pairRemaining(short: readonly string[], long: readonly string[], used: ReadonlySet<number>): boolean {
  const word = short[used.size];
  if (word === undefined) return true;
  for (let index = 0; index < long.length; index++) {
    const candidate = long[index];
    if (used.has(index) || candidate === undefined || !candidate.startsWith(word)) continue;
    if (pairRemaining(short, long, new Set([...used, index]))) return true;
  }
  return false;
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

/** The same words in any order, so "Fictional, Bo" and "Bo Fictional" share a key. */
function duplicateKey(displayName: string): string {
  return [...nameWords(displayName)].sort().join(' ');
}

/** Groups of two or more saved players with the same name, for the organizer to review. */
export function duplicateNameGroups<T extends NamedPlayer>(players: readonly T[]): readonly (readonly T[])[] {
  const groups = new Map<string, T[]>();
  for (const player of players) {
    const key = duplicateKey(player.displayName);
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
