import { scoreEntryText } from '../../contracts/scoring';
import type { RoundScores } from '../../domain/scoring';
import { kpEntryLabel } from '../kp';
import type { HoleDraft } from './entry-state';
import { cardFor, editedDraft, savedHole } from './entry-state';
import type { GroupWrite } from './save-group';

/** A measured KP from another scorer that this group's latest save replaces. */
export interface ReplacedKp {
  readonly playerId: string;
  readonly displayName: string;
  readonly label: string;
}

/**
 * The KP this scorer chose for a hole, kept until any other measured KP in the group is removed.
 * It survives a partial save failure, so a retry still finishes the cleanup and the warning.
 */
export interface KpCleanup {
  readonly holeNumber: number;
  readonly winnerId: string;
  /** KPs already found and staged for removal, kept so the warning can name them after a retry. */
  readonly replaced: readonly ReplacedKp[];
}

/**
 * The golfer whose measured KP this save explicitly stages. Saved KPs that a stroke-only write
 * carries along never count, so editing strokes can't take the KP from someone else.
 */
export function stagedKpWinner(writes: readonly GroupWrite[]): string | null {
  const winner = writes.find((write) => write.draft.kp?.kind === 'measured');
  return winner?.playerId ?? null;
}

/** Starts cleanup for a newly staged KP, or keeps an unfinished one for the same hole. */
export function nextKpCleanup(previous: KpCleanup | null, holeNumber: number, writes: readonly GroupWrite[]): KpCleanup | null {
  const winnerId = stagedKpWinner(writes);
  const unfinished = previous && previous.holeNumber === holeNumber ? previous : null;
  if (winnerId === null) return unfinished;
  return { holeNumber, winnerId, replaced: unfinished ? unfinished.replaced : [] };
}

/**
 * Each group keeps one KP per hole, and the last save wins. Returns the other measured KPs still
 * saved in the group, or nothing when the winner's own measured KP is not saved (yet).
 */
export function replacedGroupKps(round: RoundScores, playerIds: readonly string[], cleanup: KpCleanup): readonly ReplacedKp[] {
  const winnerKp = savedHole(cardFor(round, cleanup.winnerId), cleanup.holeNumber).kp;
  if (winnerKp?.kind !== 'measured') return [];
  const replaced: ReplacedKp[] = [];
  for (const playerId of playerIds) {
    if (playerId === cleanup.winnerId) continue;
    const card = cardFor(round, playerId);
    const kp = savedHole(card, cleanup.holeNumber).kp;
    if (kp?.kind !== 'measured') continue;
    replaced.push({ playerId, displayName: card.displayName, label: kpEntryLabel(kp) });
  }
  return replaced;
}

/** Adds newly found replacements to those already recorded, once per golfer. */
export function withReplaced(cleanup: KpCleanup, found: readonly ReplacedKp[]): KpCleanup {
  const known = new Set(cleanup.replaced.map((entry) => entry.playerId));
  const added = found.filter((entry) => !known.has(entry.playerId));
  return { ...cleanup, replaced: [...cleanup.replaced, ...added] };
}

/** A KP-only draft that removes one golfer's saved KP and keeps their saved strokes. */
export function kpRemovalDraft(round: RoundScores, playerId: string, holeNumber: number): HoleDraft {
  const card = cardFor(round, playerId);
  const text = scoreEntryText(savedHole(card, holeNumber));
  return { ...editedDraft(text, card, undefined, false), kp: null };
}

/** The warning shown after the last save replaced another scorer's KP. */
export function replacedKpMessage(replaced: readonly ReplacedKp[], holeNumber: number): string {
  const names = replaced.map((entry) => `${entry.displayName} (${entry.label})`).join(', ');
  return `Another scorer also saved a KP for this group on hole ${String(holeNumber)}: ${names}. `
    + 'Your later save replaced it.';
}
