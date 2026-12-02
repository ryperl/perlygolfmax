/** Earlier partner orders of a game: at least one, each the same golfers as the game in some order. */
export function isOrderHistory(value: unknown, playerIds: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0 || !Array.isArray(playerIds)) return false;
  const golfers: unknown[] = playerIds;
  return value.every((order: unknown) => Array.isArray(order) && order.length === golfers.length
    && new Set(order).size === order.length && order.every((id: unknown) => golfers.includes(id)));
}
