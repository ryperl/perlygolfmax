/** Puts `playerId` at `position`, moving whoever was there to the golfer's old place so all four stay listed. */
export function withWolfAt(order: readonly string[], position: number, playerId: string): readonly string[] {
  const next = [...order];
  const previousPlace = next.indexOf(playerId);
  const displaced = next[position];
  if (previousPlace >= 0 && displaced !== undefined) next[previousPlace] = displaced;
  next[position] = playerId;
  return next;
}
