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
 * Each group keeps one KP per hole, and the last save wins. When this save just recorded a
 * measured KP, any other measured KP still saved in the group (from a scorer on another phone)
 * is replaced. Returns nothing when this save did not record a measured KP.
 */
export function replacedGroupKps(round: RoundScores, playerIds: readonly string[], holeNumber: number,
  writes: readonly GroupWrite[]): readonly ReplacedKp[] {
  const winner = writes.find((write) => write.score.kp?.kind === 'measured');
  if (!winner) return [];
  const replaced: ReplacedKp[] = [];
  for (const playerId of playerIds) {
    if (playerId === winner.playerId) continue;
    const card = cardFor(round, playerId);
    const kp = savedHole(card, holeNumber).kp;
    if (kp?.kind !== 'measured') continue;
    replaced.push({ playerId, displayName: card.displayName, label: kpEntryLabel(kp) });
  }
  return replaced;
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
