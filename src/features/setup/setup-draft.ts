import { boundedText, isCourseId, isVersionId } from '../../contracts/catalog';
import { isEventStartDate } from '../../contracts/events';
import { isEventSetupInput, isOverallCompetition, isRoundTeeTime } from '../../contracts/setup';
import type { EventSetupInput, EventWorkspace, OverallCompetition, RoundSetupInput, RoundSnapshot } from '../../domain/setup';
import { sameOverallCompetition } from '../../domain/setup';
import { sameTeeSelections } from '../../domain/tees';

export function roundInput(round: RoundSnapshot): RoundSetupInput {
  return {
    id: round.id, name: round.name, courseId: round.courseId, courseVersionId: round.courseVersionId,
    ...(round.roundSide === undefined ? {} : { roundSide: round.roundSide }),
    ...(round.teeTime === undefined ? {} : { teeTime: round.teeTime }),
    ...(round.startDate === undefined ? {} : { startDate: round.startDate }),
    teeProfileId: round.teeProfile.id, groups: round.groups,
    playerTeeSelections: (round.playerTees ?? []).map((entry) => ({ playerId: entry.playerId, teeProfileId: entry.profile.id })),
  };
}

export function inputFrom(workspace: EventWorkspace): EventSetupInput {
  return {
    name: workspace.event.name, location: workspace.location,
    ...(workspace.event.startDate === undefined ? {} : { startDate: workspace.event.startDate }),
    ...(workspace.event.endDate === undefined ? {} : { endDate: workspace.event.endDate }),
    playerIds: workspace.roster.map((player) => player.playerId),
    rounds: workspace.rounds.map(roundInput),
    overallCompetition: workspace.overallCompetition ?? null,
    allowPerGolferTees: workspace.allowPerGolferTees ?? false,
  };
}

export function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function sameRoundInput(left: RoundSetupInput, right: RoundSetupInput): boolean {
  return left.id === right.id && left.name === right.name && left.courseId === right.courseId
    && (left.teeTime ?? '') === (right.teeTime ?? '')
    && (left.startDate ?? '') === (right.startDate ?? '')
    && left.courseVersionId === right.courseVersionId && left.teeProfileId === right.teeProfileId
    && (left.roundSide ?? 'full') === (right.roundSide ?? 'full')
    && sameTeeSelections(left.playerTeeSelections, right.playerTeeSelections, left.teeProfileId)
    && left.groups.length === right.groups.length && left.groups.every((group, index) => {
      const other = right.groups[index];
      return other !== undefined && group.number === other.number
        && (group.startingHole ?? 1) === (other.startingHole ?? 1) && sameIds(group.playerIds, other.playerIds);
    });
}

export function sameSetupInput(left: EventSetupInput, right: EventSetupInput): boolean {
  return left.name === right.name && left.location === right.location && sameIds(left.playerIds, right.playerIds)
    && (left.startDate ?? '') === (right.startDate ?? '')
    && (left.endDate ?? '') === (right.endDate ?? '')
    && (left.allowPerGolferTees ?? false) === (right.allowPerGolferTees ?? false)
    && sameOverallCompetition(left.overallCompetition, right.overallCompetition)
    && left.rounds.length === right.rounds.length
    && left.rounds.every((round, index) => {
      const other = right.rounds[index];
      return other !== undefined && sameRoundInput(round, other);
    });
}

export function setupProblems(draft: EventSetupInput): readonly string[] {
  const problems: string[] = [];
  if (draft.overallCompetition != null && !isOverallCompetition(draft.overallCompetition)) {
    problems.push('Review the overall competition settings. Net allowance must be a whole percentage from 1 to 100.');
  }
  if (!boundedText(draft.name)) problems.push('Enter an event name.');
  if (draft.startDate !== undefined && draft.startDate !== '' && !isEventStartDate(draft.startDate)) problems.push('Enter a valid event start date.');
  if (draft.endDate !== undefined && draft.endDate !== '' && !isEventStartDate(draft.endDate)) problems.push('Enter a valid event end date.');
  if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) problems.push('Event end date cannot be before the start date.');
  if (draft.location !== '' && !boundedText(draft.location, 200)) problems.push('Review the general location.');
  if (draft.playerIds.length < 1) problems.push('Choose at least one player.');
  if (draft.rounds.length === 0) problems.push('Add at least one round.');
  for (const [index, round] of draft.rounds.entries()) {
    const label = `Round ${String(index + 1)}`;
    if (!boundedText(round.name)) problems.push(`${label}: enter a round name.`);
    if (round.startDate !== undefined && round.startDate !== '' && !isEventStartDate(round.startDate)) problems.push(`${label}: enter a valid round date.`);
    if (round.teeTime !== undefined && round.teeTime !== '' && !isRoundTeeTime(round.teeTime)) problems.push(`${label}: enter a valid course-local tee time.`);
    if (!isCourseId(round.courseId)) problems.push(`${label}: choose a saved course.`);
    else if (!isVersionId(round.courseVersionId)) problems.push(`${label}: choose a published course version.`);
    else if (!Number.isSafeInteger(round.teeProfileId) || round.teeProfileId <= 0) problems.push(`${label}: choose a tee profile.`);
    const unassigned = draft.playerIds.filter((id) => !round.groups.some((group) => group.playerIds.includes(id)));
    if (unassigned.length > 0) problems.push(`${label}: assign ${String(unassigned.length)} ${unassigned.length === 1 ? 'player' : 'players'} to playing groups.`);
    for (const group of round.groups) {
      if (group.startingHole !== undefined && (!Number.isSafeInteger(group.startingHole) || group.startingHole < 1 || group.startingHole > 18)) {
        problems.push(`${label}, group ${String(group.number)}: choose a starting hole from 1 to 18.`);
      }
      if (group.playerIds.length > 4) problems.push(`${label}, group ${String(group.number)}: move players to another group (maximum four).`);
    }
  }
  return isEventSetupInput(draft) ? [] : problems.length > 0 ? problems
    : ['Review player selections, round names, course versions, tees and group assignments.'];
}

/**
 * The setup draft after a game save, once the workspace is read again. A game save changes only the event's revision
 * and, when it deletes a round's overall Stableford game, that round's overall binding. An untouched draft takes the
 * new saved setup; an edited one keeps its edits and takes the new binding unless the organizer changed it too.
 */
/**
 * Whether the saved setup changed in a way a game save of this round cannot explain. A game save may only drop this
 * round's overall Stableford binding (when its game is deleted); anything else was saved somewhere else.
 */
export function savedSetupChangedElsewhere(before: EventWorkspace, after: EventWorkspace, roundId: string): boolean {
  const savedBefore = inputFrom(before);
  const savedAfter = inputFrom(after);
  if (!competitionExplainedByGameSave(savedBefore.overallCompetition, savedAfter.overallCompetition, roundId)) return true;
  // A round that started scoring locks inputs the draft may have edited; Refresh workspace review handles those locks.
  if (scoringStartedRoundIds(before) !== scoringStartedRoundIds(after)) return true;
  return !sameSetupInput({ ...savedBefore, overallCompetition: null }, { ...savedAfter, overallCompetition: null });
}

function scoringStartedRoundIds(workspace: EventWorkspace): string {
  return workspace.rounds.filter((round) => round.scoringStarted === true).map((round) => round.id).join(',');
}

/** Unchanged, or exactly this round's binding dropped. A binding added or replaced was saved somewhere else. */
function competitionExplainedByGameSave(before: OverallCompetition | null | undefined,
  after: OverallCompetition | null | undefined, roundId: string): boolean {
  if (sameOverallCompetition(before, after)) return true;
  return sameOverallCompetition(withoutRoundBinding(before, roundId), after);
}

function withoutRoundBinding(competition: OverallCompetition | null | undefined,
  roundId: string): OverallCompetition | null {
  if (!competition) return null;
  if (competition.kind !== 'stableford') return competition;
  return { ...competition, roundGames: competition.roundGames.filter((binding) => binding.roundId !== roundId) };
}

export function draftAfterGameSave(latest: EventSetupInput, before: EventWorkspace,
  after: EventWorkspace): EventSetupInput {
  const savedBefore = inputFrom(before);
  const savedAfter = inputFrom(after);
  if (sameSetupInput(latest, savedBefore)) return savedAfter;
  if (!sameOverallCompetition(latest.overallCompetition, savedBefore.overallCompetition)) return latest;
  return { ...latest, overallCompetition: after.overallCompetition ?? null };
}
