import type {
  NassauBetResult, NassauMatchResult, NassauPlayerSettlement, NassauResults, NassauSide, NassauSideKey,
} from '../../domain/nassau';
import { formatMoney } from '../../domain/money';

/**
 * Presentation helpers for the Nassau and Match Play matchboard. They only arrange what the server sent: hole
 * outcomes, bet positions, statuses and settlements. Running positions are summed from the saved hole outcomes and
 * shown only when that sum agrees with the server's own position for the bet.
 */

/** A bet with its depth in the press tree: 0 for a main bet, 1 for its press, 2 for a press of that press. */
export interface BetTreeEntry {
  readonly bet: NassauBetResult;
  readonly depth: number;
}

/** One hole of a bet: the side A lead after it, or null while that hole is not decided yet. */
export interface BetHolePosition {
  readonly number: number;
  readonly position: number | null;
}

export type BetTone = 'live' | 'settled' | 'upcoming' | 'review';

export interface BetStatus {
  readonly text: string;
  readonly tone: BetTone;
}

export interface MatchNames {
  readonly a: string;
  readonly b: string;
}

export interface BetRecord {
  readonly a: number;
  readonly b: number;
  readonly pushed: number;
}

export interface BoardView {
  readonly match: NassauMatchResult;
  readonly names: MatchNames;
  /** Playing-order index of the hole the board shows the match after. */
  readonly through: number;
  /** True when `through` is the latest decided hole, so saved money applies. */
  readonly latest: boolean;
  readonly singleMatch: boolean;
  /** A saved turn press on this match no longer fits its first nine: kept, not counted, money held for review. */
  readonly turnPressHeld?: boolean;
  /**
   * The game's settlement is unavailable (such as a held turn press or a stale press), so no card shows an amount:
   * the bets' own settlements would show money the game is not paying yet.
   */
  readonly moneyHeld?: boolean;
}

/**
 * The hole whose saved position started a press: the manual declaration's hole, or the hole before the press
 * within its parent bet. On a shared circuit that is not always the circuit's previous hole: a Front press
 * starting on 1 can follow hole 9 when the group started on 8.
 */
function pressTriggerHole(match: NassauMatchResult, bet: NassauBetResult): number | null {
  if (bet.manualPress) return bet.manualPress.declaredAfterHole;
  const parent = match.bets.find((entry) => entry.id === bet.parentBetId);
  if (!parent) return null;
  const parentHoles = betHoleNumbers(match, parent);
  const start = parentHoles.indexOf(bet.startHole);
  if (start <= 0) return null;
  return parentHoles[start - 1] ?? null;
}

/**
 * A press shows once the position that started it was saved. Main bets always show, so players see what is to
 * come.
 */
export function betVisibleThrough(view: BoardView, bet: NassauBetResult): boolean {
  if (bet.origin === 'primary') return true;
  const trigger = pressTriggerHole(view.match, bet);
  if (trigger === null) return playIndex(view.match, bet.startHole) <= view.through + 1;
  return playIndex(view.match, trigger) <= view.through;
}

const segmentTitles = { front: 'Front', back: 'Back', overall: 'Overall' } as const;
const playedNineTitles = { front: 'First nine', back: 'Second nine', overall: 'Overall' } as const;

/** Where a hole sits in the match's actual playing order, or -1 when the match does not have it. */
function playIndex(match: NassauMatchResult, holeNumber: number): number {
  return match.holes.findIndex((hole) => hole.number === holeNumber);
}

function inSegment(bet: NassauBetResult, holeNumber: number): boolean {
  if (bet.segment === 'front') return holeNumber <= 9;
  if (bet.segment === 'back') return holeNumber > 9;
  return true;
}

const holesPerNine = 9;

/**
 * True when the match's Front and Back are its first and second nine in playing order (turn-press games), rather
 * than printed holes 1–9 and 10–18. The server sent the main Front bet over exactly the first nine played holes.
 * A group starting on hole 1 gets the same holes either way.
 */
export function followsPlayedNines(match: NassauMatchResult): boolean {
  const front = match.bets.find((bet) => bet.origin === 'primary' && bet.segment === 'front');
  if (!front || match.holes.length !== holesPerNine * 2) return false;
  const firstNine = match.holes.slice(0, holesPerNine);
  return front.startHole === firstNine[0]?.number && front.endHole === firstNine.at(-1)?.number;
}

/**
 * True when a turn-press match's first nine is not printed holes 1–9 (a start on 10, or a shotgun start mid-circuit).
 * Players then see "First nine" and "Second nine" rather than Front and Back. Only the words change: bet IDs and
 * segment values stay `front` and `back`.
 */
export function namesPlayedNines(match: NassauMatchResult): boolean {
  return followsPlayedNines(match) && match.holes[0]?.number !== 1;
}

/** The second nine in a sentence: "the back", or "the second nine" when the nines are named by play. */
export function secondNineWords(playedNines: boolean): string {
  if (playedNines) return 'the second nine';
  return 'the back';
}

/** A nine's name as players see it: Front, Back or Overall, or First nine and Second nine (see namesPlayedNines). */
export function nineTitle(segment: NassauBetResult['segment'], match: NassauMatchResult): string {
  if (namesPlayedNines(match)) return playedNineTitles[segment];
  return segmentTitles[segment];
}

/**
 * The hole numbers a bet covers, in playing order. Shared-group bets run from their start to their end hole along
 * the circuit. Older printed-order bets can end before they start on that circuit; those cover printed numbers.
 */
export function betHoleNumbers(match: NassauMatchResult, bet: NassauBetResult): readonly number[] {
  const start = playIndex(match, bet.startHole);
  const end = playIndex(match, bet.endHole);
  if (start < 0 || end < 0) return [];
  if (start <= end) {
    const window = match.holes.slice(start, end + 1).map((hole) => hole.number);
    // Played nines are whole runs of the circuit; a printed nine on a shared circuit skips the other nine's holes.
    if (followsPlayedNines(match)) return window;
    return window.filter((number) => inSegment(bet, number));
  }
  return match.holes.map((hole) => hole.number)
    .filter((number) => number >= bet.startHole && number <= bet.endHole && inSegment(bet, number))
    .sort((left, right) => left - right);
}

function outcomeDelta(match: NassauMatchResult, holeNumber: number): number | null {
  const hole = match.holes.find((entry) => entry.number === holeNumber);
  if (hole?.status !== 'complete') return null;
  if (hole.outcome === 'side-a') return 1;
  if (hole.outcome === 'side-b') return -1;
  if (hole.outcome === 'halved') return 0;
  return null;
}

/**
 * The running side A lead after each of a bet's holes, or null when it cannot be shown: a stale or unavailable
 * bet, or saved outcomes that do not add up to the server's position for the bet.
 */
export function betRunningPositions(match: NassauMatchResult, bet: NassauBetResult): readonly BetHolePosition[] | null {
  if (bet.status === 'stale' || bet.status === 'unavailable' || bet.currentPosition === null) return null;
  let position = 0;
  const holes: BetHolePosition[] = [];
  for (const number of betHoleNumbers(match, bet)) {
    const delta = outcomeDelta(match, number);
    if (delta === null) {
      holes.push({ number, position: null });
      continue;
    }
    position += delta;
    holes.push({ number, position });
  }
  if (position !== bet.currentPosition) return null;
  return holes;
}

/**
 * The playing-order index of the match's latest saved hole, or -1 before any. A hole the server marks unavailable
 * (such as a pickup against a numeric score) was saved too, so the board can step to it and show its scores.
 */
export function latestSavedIndex(match: NassauMatchResult): number {
  for (let index = match.holes.length - 1; index >= 0; index -= 1) {
    if (match.holes[index]?.status !== 'pending') return index;
  }
  return -1;
}

/** Main bets first, each followed by its presses (and their presses), in the order the server listed them. */
export function betTree(bets: readonly NassauBetResult[]): readonly BetTreeEntry[] {
  const entries: BetTreeEntry[] = [];
  const placed = new Set<string>();
  function place(bet: NassauBetResult, depth: number) {
    if (placed.has(bet.id)) return;
    placed.add(bet.id);
    entries.push({ bet, depth });
    for (const child of bets.filter((entry) => entry.parentBetId === bet.id)) place(child, depth + 1);
  }
  for (const bet of bets.filter((entry) => entry.parentBetId === null)) place(bet, 0);
  // A press whose parent is missing still shows, at the top level, so nothing saved is hidden.
  for (const bet of bets) place(bet, 0);
  return entries;
}

/** The bet's short name: its nine or the single match for a main bet, Press or Auto press for the others. */
export function betName(bet: NassauBetResult, singleMatch: boolean, match: NassauMatchResult): string {
  if (bet.origin === 'automatic') return 'Auto press';
  if (bet.origin === 'manual') return 'Press';
  if (singleMatch) return 'Match';
  return nineTitle(bet.segment, match);
}

export function betHolesText(bet: NassauBetResult): string {
  if (bet.startHole === bet.endHole) return `hole ${String(bet.startHole)}`;
  return `holes ${String(bet.startHole)}–${String(bet.endHole)}`;
}

/** The holes a bet covers, compact for a list row: "9–18", or "18" for a one-hole press. */
export function betHolesRange(bet: NassauBetResult): string {
  if (bet.startHole === bet.endHole) return String(bet.startHole);
  return `${String(bet.startHole)}–${String(bet.endHole)}`;
}

export function segmentTitle(bet: NassauBetResult, singleMatch: boolean, match: NassauMatchResult): string {
  if (singleMatch) return 'Match';
  return nineTitle(bet.segment, match);
}

/**
 * The words for a second-nine bet doubled at the turn, such as "Pressed at the turn by Sam · $10 a side", or null
 * for any other bet. Every press of that nine inherits the doubled stake from it.
 */
export function turnPressText(bet: NassauBetResult, names: MatchNames): string | null {
  if (!bet.turnPress) return null;
  const side = bet.turnPress.pressingSide === 'a' ? names.a : names.b;
  if (bet.stakeMinor === null) return `Pressed at the turn by ${side}`;
  return `Pressed at the turn by ${side} · ${formatMoney(bet.stakeMinor, 'USD')} a side`;
}

/** Says who leads by how much, such as "Robin 2 up", or "All square". */
export function positionText(position: number, names: MatchNames): string {
  if (position > 0) return `${names.a} ${String(position)} up`;
  if (position < 0) return `${names.b} ${String(-position)} up`;
  return 'All square';
}

/** One-letter marks for the two sides; A and B when the names start with the same letter. */
export function sideMarks(names: MatchNames): MatchNames {
  const a = names.a.trim().charAt(0).toUpperCase();
  const b = names.b.trim().charAt(0).toUpperCase();
  if (a === '' || b === '' || a === b) return { a: 'A', b: 'B' };
  return { a, b };
}

/** A compact position for a grid cell, such as "A2" or "AS" for all square. */
export function positionMark(position: number, marks: MatchNames): string {
  if (position > 0) return `${marks.a}${String(position)}`;
  if (position < 0) return `${marks.b}${String(-position)}`;
  return 'AS';
}

function winnerName(winner: NassauSideKey | null, names: MatchNames): string {
  if (winner === 'a') return names.a;
  if (winner === 'b') return names.b;
  return 'Unknown side';
}

function liveText(position: number, holesLeft: number, names: MatchNames): string {
  const lead = positionText(position, names);
  if (holesLeft === 0) return lead;
  const dormie = Math.abs(position) === holesLeft ? ' · dormie' : '';
  return `${lead} · ${String(holesLeft)} to play${dormie}`;
}

/**
 * A bet's state after the hole at playing index `through`. At the latest decided hole this is the server's own
 * result; for an earlier hole it is replayed from the saved outcomes, and a finished bet keeps its saved result.
 */
export function betStatusThrough(match: NassauMatchResult, bet: NassauBetResult, through: number,
  names: MatchNames): BetStatus {
  if (bet.status === 'stale') return { text: 'Review required', tone: 'review' };
  if (bet.status === 'unavailable') return { text: 'Unavailable', tone: 'review' };
  const holes = betHoleNumbers(match, bet);
  const started = holes.some((number) => playIndex(match, number) <= through);
  if (!started) return { text: `Starts hole ${String(bet.startHole)}`, tone: 'upcoming' };
  const played = holes.filter((number) => playIndex(match, number) <= through);
  const unknown = holes.filter((number) => playIndex(match, number) > through || outcomeDelta(match, number) === null);
  if (unknown.length === 0) return settledStatus(bet, names);
  const positions = betRunningPositions(match, bet);
  if (positions === null) return { text: 'Unavailable', tone: 'review' };
  let position = 0;
  for (const number of played) position += outcomeDelta(match, number) ?? 0;
  // Same rule as the server: a lead larger than the holes left wins the bet before its last hole.
  if (Math.abs(position) > unknown.length) {
    const leader = position > 0 ? names.a : names.b;
    return { text: `${leader} won`, tone: 'settled' };
  }
  return { text: liveText(position, unknown.length, names), tone: 'live' };
}

function settledStatus(bet: NassauBetResult, names: MatchNames): BetStatus {
  if (bet.status === 'won') return { text: `${winnerName(bet.winner, names)} won`, tone: 'settled' };
  if (bet.status === 'push') return { text: 'Push', tone: 'settled' };
  return { text: liveText(bet.currentPosition ?? 0, bet.remainingHoles, names), tone: 'live' };
}

/** How many bets each side won, and how many pushed. Pending and stale bets count for neither. */
export function betRecord(bets: readonly NassauBetResult[]): BetRecord {
  let a = 0;
  let b = 0;
  let pushed = 0;
  for (const bet of bets) {
    if (bet.status === 'push') pushed += 1;
    if (bet.status !== 'won') continue;
    if (bet.winner === 'a') a += 1;
    if (bet.winner === 'b') b += 1;
  }
  return { a, b, pushed };
}

/** A side's planned net across bets: the saved per-player amounts added up, or null while any is unknown. */
export function sideNetMinor(bets: readonly NassauBetResult[], side: NassauSide): number | null {
  let total = 0;
  for (const bet of bets) {
    for (const playerId of side.playerIds) {
      const player = bet.settlement.players.find((entry) => entry.playerId === playerId);
      if (player?.netMinor === null || player?.netMinor === undefined) return null;
      total += player.netMinor;
    }
  }
  return total;
}

/** Bets won, lost and pushed by each golfer, across every match they play in. */
export function playerBetRecord(result: NassauResults, playerId: string):
{ won: number; lost: number; pushed: number } {
  let won = 0;
  let lost = 0;
  let pushed = 0;
  for (const match of result.matches) {
    const side = sideOf(match, playerId);
    if (side === null) continue;
    for (const bet of match.bets) {
      if (bet.status === 'push') pushed += 1;
      if (bet.status !== 'won') continue;
      if (bet.winner === side) won += 1;
      else lost += 1;
    }
  }
  return { won, lost, pushed };
}

function sideOf(match: NassauMatchResult, playerId: string): NassauSideKey | null {
  if (match.sideA.playerIds.includes(playerId)) return 'a';
  if (match.sideB.playerIds.includes(playerId)) return 'b';
  return null;
}

/**
 * Golfers ordered by saved planned net, most first. Equal amounts share a position with no tie-break; golfers
 * whose amount is not known yet come last, unranked.
 */
export function rankedSettlement(players: readonly NassauPlayerSettlement[]):
readonly { readonly player: NassauPlayerSettlement; readonly position: number | null }[] {
  const known = players.filter((player) => player.netMinor !== null)
    .sort((left, right) => (right.netMinor ?? 0) - (left.netMinor ?? 0));
  const unknown = players.filter((player) => player.netMinor === null);
  const ranked = known.map((player) => ({
    player,
    position: known.findIndex((entry) => entry.netMinor === player.netMinor) + 1,
  }));
  return [...ranked, ...unknown.map((player) => ({ player, position: null }))];
}
