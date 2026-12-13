import { boundedText, isHandicapIndex } from '../../contracts/catalog';
import type { PlayerProfile } from '../../domain/catalog';
import { sameNameKey, similarPlayers } from '../../domain/player-matching';

/** One paste reads at most this many golfers, the most an event roster is expected to hold. */
export const maximumPastedLines = 120;

/** Typing "NH" says the golfer has no Handicap Index. It is explicit, never a guess and never zero. */
const noHandicapWord = /^n\/?h$/i;

/** "1. Sam", "2) Sam", "- Sam", "* Sam" or "• Sam": list markers copied from a message or a note. */
const listMarker = /^(?:\d{1,3}[.)]|[-*•])\s+/;

/** A last word that starts like a number, so "Sam Ortiz 12.45" is read as a bad index, not part of the name. */
const looksLikeNumber = /^[+−-]?\.?\d/;

/** What a line says about the golfer's Handicap Index. */
export type PastedIndex =
  | { readonly kind: 'index'; readonly value: string }
  | { readonly kind: 'no-handicap' }
  | { readonly kind: 'not-given' };

/** A line read as a name and an index, or the reason it could not be read. */
export type ReadLine =
  | { readonly kind: 'read'; readonly name: string; readonly index: PastedIndex }
  | { readonly kind: 'unreadable'; readonly reason: string };

/** A golfer the paste adds by creating them: an HI, or null for NH. */
export interface NewGolferEntry {
  readonly name: string;
  readonly index: string | null;
}

interface LineBase {
  /** Line number in the pasted text, counted from 1, so the organizer can find it. */
  readonly line: number;
  readonly text: string;
}

/** A line whose name is exactly one saved golfer. */
export interface MatchedLine extends LineBase {
  readonly kind: 'matched';
  readonly player: PlayerProfile;
  readonly alreadyInEvent: boolean;
  /** The pasted HI or NH when it differs from the saved one. Paste never changes a saved index. */
  readonly differentIndex?: PastedIndex;
}

/** A line for a golfer who is not saved yet. */
export interface NewLine extends LineBase {
  readonly kind: 'new';
  readonly golfer: NewGolferEntry;
}

/** A line close to saved golfers' names: the organizer picks one, a new golfer, or leaves it out. */
export interface SimilarLine extends LineBase {
  readonly kind: 'similar';
  readonly name: string;
  readonly candidates: readonly PlayerProfile[];
  /** Set when the line has an HI or NH, so it may also become a new golfer. */
  readonly golfer?: NewGolferEntry;
}

/** A line the paste leaves out, and why. */
export interface ProblemLine extends LineBase {
  readonly kind: 'problem';
  readonly reason: string;
}

export type PastedLine = MatchedLine | NewLine | SimilarLine | ProblemLine;

export interface PastePreview {
  readonly lines: readonly PastedLine[];
  /** Non-blank lines past `maximumPastedLines`, which were not read. */
  readonly linesNotRead: number;
}

const indexHelp = 'Use an HI such as 12.4 or +1.2, or NH for no handicap.';

function readIndex(token: string): PastedIndex | string {
  if (token === '') return { kind: 'not-given' };
  if (noHandicapWord.test(token)) return { kind: 'no-handicap' };
  if (isHandicapIndex(token)) return { kind: 'index', value: token };
  return badIndexReason(token);
}

/** Why a token is not an index. A leading minus is most likely a plus index written the other way. */
function badIndexReason(token: string): string {
  if (/^[-−]\d/.test(token)) return `“${token}” is not a Handicap Index. Write a plus index as +${token.slice(1)}.`;
  return `“${token}” is not a Handicap Index. ${indexHelp}`;
}

function isIndexWord(word: string): boolean {
  return noHandicapWord.test(word) || looksLikeNumber.test(word);
}

/**
 * Splits "Name, HI", "Name<tab>HI" or "Name HI". Text after the last comma or tab that is not index-like stays
 * part of the name, so "Ortiz, Sam" is a name and "Ortiz, Sam, 8.4" a name and an index.
 */
function splitNameAndIndex(line: string): { readonly name: string; readonly indexToken: string } {
  const separator = Math.max(line.lastIndexOf(','), line.lastIndexOf('\t'));
  const afterSeparator = line.slice(separator + 1).trim();
  if (separator >= 0 && (afterSeparator === '' || isIndexWord(afterSeparator))) {
    return { name: line.slice(0, separator).trim(), indexToken: afterSeparator };
  }
  const spaced = line.replace(/\t/g, ' ');
  const lastSpace = spaced.lastIndexOf(' ');
  const lastWord = spaced.slice(lastSpace + 1);
  if (lastSpace < 0 || !isIndexWord(lastWord)) return { name: spaced, indexToken: '' };
  return { name: spaced.slice(0, lastSpace).trim(), indexToken: lastWord };
}

/** One space or tab between words, and no list marker. */
function cleanLine(raw: string): string {
  return raw.replace(/\s+/g, (space) => (space.includes('\t') ? '\t' : ' ')).trim().replace(listMarker, '');
}

/** Reads one pasted line, such as "Sam Ortiz, 8.4", "Riley Park NH" or "3. Jamie Chen". */
export function readPastedLine(raw: string): ReadLine {
  const line = cleanLine(raw);
  const { name: rawName, indexToken } = splitNameAndIndex(line);
  const name = rawName.replace(/\s+/g, ' ');
  if (!/\p{L}/u.test(name)) return { kind: 'unreadable', reason: 'No name on this line.' };
  if (!boundedText(name)) return { kind: 'unreadable', reason: 'Use a name of up to 100 characters.' };
  const index = readIndex(indexToken);
  if (typeof index === 'string') return { kind: 'unreadable', reason: index };
  return { kind: 'read', name, index };
}

function sameIndex(pasted: PastedIndex, player: PlayerProfile): boolean {
  const saved = player.currentIndex?.value;
  if (pasted.kind === 'not-given') return true;
  if (pasted.kind === 'no-handicap') return saved === undefined;
  return pasted.value === saved;
}

function newGolferEntry(name: string, index: PastedIndex): NewGolferEntry | undefined {
  if (index.kind === 'index') return { name, index: index.value };
  if (index.kind === 'no-handicap') return { name, index: null };
  return undefined;
}

function matchedLine(base: LineBase, player: PlayerProfile, index: PastedIndex,
  selectedIds: readonly string[]): MatchedLine {
  const line = { ...base, kind: 'matched' as const, player, alreadyInEvent: selectedIds.includes(player.id) };
  if (sameIndex(index, player)) return line;
  return { ...line, differentIndex: index };
}

/** Sorts a read line by the saved golfers it names: exactly one, several, similar ones, or none. */
function classify(base: LineBase, name: string, index: PastedIndex, players: readonly PlayerProfile[],
  selectedIds: readonly string[]): PastedLine {
  const key = sameNameKey(name);
  const exact = players.filter((player) => sameNameKey(player.displayName) === key);
  const [onlyMatch] = exact;
  if (onlyMatch && exact.length === 1) return matchedLine(base, onlyMatch, index, selectedIds);
  if (exact.length > 1) {
    const reason = `${String(exact.length)} saved golfers are named ${name}. Add the right one from your golfers.`;
    return { ...base, kind: 'problem', reason };
  }
  const golfer = newGolferEntry(name, index);
  const candidates = similarPlayers(name, players);
  if (candidates.length > 0) {
    const similar = { ...base, kind: 'similar' as const, name, candidates };
    if (!golfer) return similar;
    return { ...similar, golfer };
  }
  if (!golfer) return { ...base, kind: 'problem', reason: `No saved golfer is named ${name}. ${indexHelp}` };
  return { ...base, kind: 'new', golfer };
}

/** True when the text after the last comma or tab is an HI or NH, such as the 8.4 in "Sam Ortiz, 8.4". */
function hasIndexField(line: string): boolean {
  const separator = Math.max(line.lastIndexOf(','), line.lastIndexOf('\t'));
  if (separator < 0) return false;
  const field = line.slice(separator + 1).trim();
  return field !== '' && isIndexWord(field);
}

/**
 * A line that is a saved golfer's whole name stays whole, so "Golfer 2" is never read as "Golfer" with HI 2. When
 * several saved golfers share that name, `classify` then flags it rather than picking a shorter name.
 * Every other line is read as a name and an optional index.
 */
function readWithSavedNames(raw: string, players: readonly PlayerProfile[]): ReadLine {
  const cleaned = cleanLine(raw);
  // "Name, 2" and "Name<tab>2" say the 2 is an HI, so only a line without such a field can be a whole name.
  if (hasIndexField(cleaned)) return readPastedLine(raw);
  const line = cleaned.replace(/\t/g, ' ');
  const key = sameNameKey(line);
  const named = players.some((player) => sameNameKey(player.displayName) === key);
  if (named) return { kind: 'read', name: line, index: { kind: 'not-given' } };
  return readPastedLine(raw);
}

/**
 * Reads a pasted list, one golfer per line, against the organizer's saved golfers. Nothing is merged silently:
 * a name listed twice, or shared by several saved golfers, is left out with its reason, and a name close to a
 * saved golfer's waits for the organizer to choose.
 */
export function previewPastedGolfers(text: string, players: readonly PlayerProfile[],
  selectedIds: readonly string[]): PastePreview {
  const lines: PastedLine[] = [];
  const firstLineByName = new Map<string, number>();
  let read = 0;
  let linesNotRead = 0;
  text.split(/\r?\n/).forEach((raw, position) => {
    if (raw.trim() === '') return;
    if (read >= maximumPastedLines) {
      linesNotRead += 1;
      return;
    }
    read += 1;
    const base = { line: position + 1, text: raw.trim() };
    const result = readWithSavedNames(raw, players);
    if (result.kind === 'unreadable') {
      lines.push({ ...base, kind: 'problem', reason: result.reason });
      return;
    }
    const key = sameNameKey(result.name);
    const earlier = firstLineByName.get(key);
    if (earlier !== undefined) {
      lines.push({ ...base, kind: 'problem', reason: `Listed twice: also on line ${String(earlier)}.` });
      return;
    }
    firstLineByName.set(key, base.line);
    lines.push(classify(base, result.name, result.index, players, selectedIds));
  });
  return { lines, linesNotRead };
}

/** The organizer's answer for a line close to saved golfers: one of their ids, a new golfer, or leave it out. */
export type SimilarChoice = 'leave-out' | 'new' | { readonly playerId: string };

/** What confirming the preview adds: saved golfers to select, and golfers to create first. */
export interface PasteAdditions {
  readonly savedIds: readonly string[];
  readonly newGolfers: readonly NewGolferEntry[];
}

/** Lines in a preview are identified by their number and text, so a choice never follows an edited line. */
export function lineKey(line: PastedLine): string {
  return `${String(line.line)}:${line.text}`;
}

function addSimilar(line: SimilarLine, choice: SimilarChoice | undefined, savedIds: string[],
  newGolfers: NewGolferEntry[]) {
  if (choice === undefined || choice === 'leave-out') return;
  if (choice === 'new') {
    if (line.golfer) newGolfers.push(line.golfer);
    return;
  }
  if (line.candidates.some((player) => player.id === choice.playerId)) savedIds.push(choice.playerId);
}

/**
 * The golfers a confirmed preview adds. Similar lines count only with an explicit choice, and golfers already in
 * the event are not added again.
 */
export function pasteAdditions(preview: PastePreview, choices: ReadonlyMap<string, SimilarChoice>,
  selectedIds: readonly string[]): PasteAdditions {
  const savedIds: string[] = [];
  const newGolfers: NewGolferEntry[] = [];
  for (const line of preview.lines) {
    if (line.kind === 'matched' && !line.alreadyInEvent) savedIds.push(line.player.id);
    if (line.kind === 'new') newGolfers.push(line.golfer);
    if (line.kind === 'similar') addSimilar(line, choices.get(lineKey(line)), savedIds, newGolfers);
  }
  const notSelected = savedIds.filter((id) => !selectedIds.includes(id));
  return { savedIds: [...new Set(notSelected)], newGolfers };
}

/** Identifies a golfer to create by name and index, so a retry of the same entry reuses its request id. */
export function newGolferKey(golfer: NewGolferEntry): string {
  return JSON.stringify([golfer.name, golfer.index]);
}
