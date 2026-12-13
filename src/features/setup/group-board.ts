import type { RoundGroup } from '../../domain/setup';

/** A playing group holds at most a foursome. */
export const groupCapacity = 4;

/** Where a golfer goes: an existing group's number, a new group, or out of every group. */
export type GroupTarget = number | 'new' | 'none';

/** The number of the group this golfer is in, if any. */
export function groupNumberOf(groups: readonly RoundGroup[], playerId: string): number | undefined {
  return groups.find((group) => group.playerIds.includes(playerId))?.number;
}

/** The smallest group number not in use, so new groups fill gaps left by emptied ones. */
export function nextGroupNumber(groups: readonly RoundGroup[]): number {
  const used = new Set(groups.map((group) => group.number));
  let number = 1;
  while (used.has(number)) number++;
  return number;
}

/** True when the group can take one more golfer. */
export function hasRoom(group: RoundGroup): boolean {
  return group.playerIds.length < groupCapacity;
}

/** Groups in number order, the order the board shows them. */
export function sortedGroups(groups: readonly RoundGroup[]): readonly RoundGroup[] {
  return [...groups].sort((left, right) => left.number - right.number);
}

function withoutGolfer(groups: readonly RoundGroup[], playerId: string): readonly RoundGroup[] {
  return groups
    .map((group) => ({ ...group, playerIds: group.playerIds.filter((id) => id !== playerId) }))
    .filter((group) => group.playerIds.length > 0);
}

/**
 * Moves one golfer. They leave their current group (an emptied group is dropped, as saved setup needs no empty
 * groups) and join the target at the end. A full target is refused by returning the groups unchanged; the board
 * never offers one. A target group keeps its starting hole.
 */
export function placeGolfer(
  groups: readonly RoundGroup[], playerId: string, target: GroupTarget,
): readonly RoundGroup[] {
  if (typeof target === 'number') {
    const destination = groups.find((group) => group.number === target);
    if (destination && destination.playerIds.includes(playerId)) return groups;
    if (destination && !hasRoom(destination)) return groups;
  }
  // Numbered before the golfer leaves, so a golfer alone in Group 1 asking for a new group does not land back in 1.
  const newNumber = nextGroupNumber(groups);
  const remaining = withoutGolfer(groups, playerId);
  if (target === 'none') return remaining;
  if (target === 'new') return [...remaining, { number: newNumber, playerIds: [playerId] }];
  const existing = remaining.find((group) => group.number === target);
  if (existing) {
    return remaining.map((group) => {
      if (group.number !== target) return group;
      return { ...group, playerIds: [...group.playerIds, playerId] };
    });
  }
  return [...remaining, { number: target, playerIds: [playerId] }];
}

/**
 * "Fill in order": golfers not yet in a group, in the order given, take the open spots in existing groups by group
 * number, then fill new foursomes. Golfers already placed stay where they are.
 */
export function fillInOrder(groups: readonly RoundGroup[], orderedIds: readonly string[]): readonly RoundGroup[] {
  let result = groups;
  for (const id of orderedIds) {
    if (groupNumberOf(result, id) !== undefined) continue;
    const open = sortedGroups(result).find(hasRoom);
    result = placeGolfer(result, id, open ? open.number : 'new');
  }
  return result;
}

/**
 * How many golfers each group gets when dealing `count` golfers into the fewest foursomes, as evenly as possible:
 * 9 golfers make three threesomes rather than 4, 4 and 1.
 */
export function balancedSizes(count: number): readonly number[] {
  if (count <= 0) return [];
  const groupCount = Math.ceil(count / groupCapacity);
  const smallest = Math.floor(count / groupCount);
  const larger = count % groupCount;
  return Array.from({ length: groupCount }, (_, index) => index < larger ? smallest + 1 : smallest);
}

/** Starting holes stay with group numbers, so a shotgun plan survives reshuffling the golfers. */
function startingHoleFor(groups: readonly RoundGroup[], number: number): Pick<RoundGroup, 'startingHole'> {
  const startingHole = groups.find((group) => group.number === number)?.startingHole;
  if (startingHole === undefined) return {};
  return { startingHole };
}

/** Deals golfers, in the order given, into Groups 1, 2, 3… of the balanced sizes. */
function dealInto(groups: readonly RoundGroup[], orderedIds: readonly string[]): readonly RoundGroup[] {
  const result: RoundGroup[] = [];
  let next = 0;
  balancedSizes(orderedIds.length).forEach((size, index) => {
    const number = index + 1;
    result.push({ number, playerIds: orderedIds.slice(next, next + size), ...startingHoleFor(groups, number) });
    next += size;
  });
  return result;
}

/**
 * "Shuffle": every golfer in the round, in a random order, dealt into balanced groups. `random` returns a number in
 * [0, 1) like Math.random, and is injected so tests can be repeatable.
 */
export function shuffleGroups(groups: readonly RoundGroup[], rosterIds: readonly string[],
  random: () => number = Math.random): readonly RoundGroup[] {
  const order = [...rosterIds];
  // Fisher–Yates: every order is equally likely.
  for (let index = order.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    const current = order[index];
    const other = order[swap];
    if (current === undefined || other === undefined) continue;
    order[index] = other;
    order[swap] = current;
  }
  return dealInto(groups, order);
}

/**
 * "Copy from round 1": the source round's foursomes, limited to golfers in this round. Golfers the source has not
 * placed stay unassigned here. Starting holes stay with this round's group numbers, because each round may be on a
 * different course.
 */
export function copyGroups(source: readonly RoundGroup[], current: readonly RoundGroup[],
  rosterIds: readonly string[]): readonly RoundGroup[] {
  return sortedGroups(source)
    .map((group) => ({ number: group.number, playerIds: group.playerIds.filter((id) => rosterIds.includes(id)),
      ...startingHoleFor(current, group.number) }))
    .filter((group) => group.playerIds.length > 0);
}

/** True when both lists hold the same groups with the same golfers in the same order. */
export function sameGroups(left: readonly RoundGroup[], right: readonly RoundGroup[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((group, index) => {
    const other = right[index];
    if (!other) return false;
    return group.number === other.number && group.startingHole === other.startingHole
      && group.playerIds.length === other.playerIds.length
      && group.playerIds.every((id, position) => other.playerIds[position] === id);
  });
}
