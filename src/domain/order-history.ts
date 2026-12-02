/**
 * Order history for partner-order games whose order may change after scoring starts (earned Wolf and
 * Sixes). The saved game keeps the orders it used before each change, oldest first, in `earlierOrders`.
 * Once that history exists, the order is the game's `playerIds`. Before it, the order may instead come
 * from a receipt chosen on the first tee, so the saved player order alone never says the order changed:
 * only a new history entry does.
 */

/** Earlier orders, oldest first. */
export type OrderHistory = readonly (readonly string[])[];

/** A game whose golfers are listed in its order once it changed after scoring. */
export interface OrderedGame {
  readonly playerIds: readonly string[];
  readonly earlierOrders?: OrderHistory;
}

/** Why a saved game cannot replace its previous version, as far as its order goes. */
export type OrderChangeProblem = 'order-pending' | 'invalid-order-history';

export function sameOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((playerId, index) => right[index] === playerId);
}

export function sameOrderHistory(left: OrderHistory | undefined, right: OrderHistory | undefined): boolean {
  const before = left ?? [];
  const after = right ?? [];
  return before.length === after.length && before.every((order, index) => sameOrder(order, after[index] ?? []));
}

/** True when a game's order history or saved player order changed. */
export function changesOrder(previous: OrderedGame, next: OrderedGame): boolean {
  return !sameOrderHistory(previous.earlierOrders, next.earlierOrders) || !sameOrder(previous.playerIds, next.playerIds);
}

/**
 * Checks the order history of a game saved after `previous`, given the order `previous` uses now (null while
 * it is still to be chosen). Keeping the history means the order did not change, so after scoring the golfers
 * keep their saved order. Adding exactly the current order changes it to a different `next.playerIds`; that
 * needs scoring to have started and the current order to be known.
 */
export function orderChangeProblem(previous: OrderedGame, next: OrderedGame, current: readonly string[] | null,
  scoringStarted: boolean): OrderChangeProblem | null {
  if (sameOrderHistory(previous.earlierOrders, next.earlierOrders)) {
    if (scoringStarted && !sameOrder(previous.playerIds, next.playerIds)) return 'invalid-order-history';
    return null;
  }
  if (!scoringStarted) return 'invalid-order-history';
  if (current === null) return 'order-pending';
  if (!sameOrderHistory([...previous.earlierOrders ?? [], current], next.earlierOrders)) return 'invalid-order-history';
  // A new history entry needs a new order; repeating the current one would only make records look older.
  if (sameOrder(current, next.playerIds)) return 'invalid-order-history';
  return null;
}

/**
 * The player order and history to save after `previous`, where `chosen` is the order the scorer picked. After
 * scoring starts, a new order adds the current one to the history; picking the current order again, or any
 * order while none is known yet, keeps the saved player order and history.
 */
export function chosenOrder(previous: OrderedGame, chosen: readonly string[], current: readonly string[] | null,
  scoringStarted: boolean): { readonly playerIds: readonly string[]; readonly earlierOrders: OrderHistory | undefined } {
  if (!scoringStarted) return { playerIds: chosen, earlierOrders: previous.earlierOrders };
  if (current === null || sameOrder(current, chosen)) {
    return { playerIds: previous.playerIds, earlierOrders: previous.earlierOrders };
  }
  return { playerIds: chosen, earlierOrders: [...previous.earlierOrders ?? [], current] };
}
