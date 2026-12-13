import type { EventSetupInput, RoundGroup } from '../../domain/setup';

/** A playing group holds at most four golfers. */
export const quickGroupCapacity = 4;

function nextGroupNumber(groups: readonly RoundGroup[]): number {
  return Math.max(0, ...groups.map((group) => group.number)) + 1;
}

/**
 * Adds a golfer to the Quick round draft's only round, joining the first group with room or starting a new group on
 * `startingHole`. A golfer already in the draft, or a draft with no round, is returned unchanged.
 */
export function addGolferToDraft(draft: EventSetupInput, playerId: string,
  startingHole: number | undefined): EventSetupInput {
  const round = draft.rounds[0];
  if (!round || draft.playerIds.includes(playerId)) return draft;
  const available = round.groups.find((group) => group.playerIds.length < quickGroupCapacity);
  let groups: readonly RoundGroup[];
  if (available) {
    groups = round.groups.map((group) => {
      if (group.number !== available.number) return group;
      return { ...group, playerIds: [...group.playerIds, playerId] };
    });
  } else {
    const start = startingHole === undefined ? {} : { startingHole };
    groups = [...round.groups, { number: nextGroupNumber(round.groups), playerIds: [playerId], ...start }];
  }
  return { ...draft, playerIds: [...draft.playerIds, playerId], rounds: [{ ...round, groups }] };
}
