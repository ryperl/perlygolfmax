import type { RoundScores, Scorecard } from '../../domain/scoring';
import type { RoundGroup } from '../../domain/setup';
import { scorePermissions } from '../../domain/scoring';

/**
 * Whether this viewer may close and reopen KP entries. The organizer always may on an active event;
 * a public event link may too when the API advertises `kpPublicEntryToggle`. Setup and tie decisions
 * stay organizer-only elsewhere.
 */
export function canToggleKpEntries(round: RoundScores): boolean {
  if (round.eventStatus !== 'active') return false;
  const role = scorePermissions(round).role;
  if (role === 'owner') return true;
  return role === 'public' && round.kpPublicEntryToggle === true;
}

/**
 * The saved default-tee par 3s that at least one playing group has not scored yet.
 * Reads saved, acknowledged cards only, never drafts. A group has played a hole once any of its golfers
 * has a saved score there (strokes, pickup or DNF), because the group enters scores together after each hole.
 */
export function unfinishedParThrees(round: Pick<RoundScores, 'layout' | 'groups' | 'cards'>): readonly number[] {
  const parThrees = round.layout.filter((hole) => hole.par === 3);
  const playingGroups = round.groups.filter((group) => group.playerIds.length > 0);
  const unfinished: number[] = [];
  for (const hole of parThrees) {
    const someGroupWaiting = playingGroups.some((group) => !groupHasScoredHole(group, round.cards, hole.number));
    if (someGroupWaiting) unfinished.push(hole.number);
  }
  return unfinished;
}

function groupHasScoredHole(group: RoundGroup, cards: readonly Scorecard[], holeNumber: number): boolean {
  for (const playerId of group.playerIds) {
    const card = cards.find((entry) => entry.playerId === playerId);
    const saved = card?.holes.find((hole) => hole.number === holeNumber);
    if (saved && saved.score.kind !== 'unplayed') return true;
  }
  return false;
}

/** "Hole 9", "Holes 9 and 13" or "Holes 9, 13 and 16". */
export function holeListLabel(holeNumbers: readonly number[]): string {
  if (holeNumbers.length === 1) return `Hole ${String(holeNumbers[0])}`;
  const leading = holeNumbers.slice(0, -1).join(', ');
  const last = String(holeNumbers[holeNumbers.length - 1]);
  return `Holes ${leading} and ${last}`;
}
