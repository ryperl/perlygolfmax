export interface InternalSettlementPlayer {
  readonly playerId: string;
  readonly displayName: string;
  readonly baseDots: number | null;
  readonly specialDots: number | null;
  readonly totalDots: number | null;
  readonly netMinor: number | null;
}

export interface InternalGameSettlement {
  readonly version: 1;
  readonly groupNumber: number;
  readonly gameIds: readonly string[];
  readonly currency: 'USD';
  readonly stakeMinor: number | null;
  readonly status: 'points-only' | 'pending' | 'projected' | 'complete' | 'unavailable';
  readonly players: readonly InternalSettlementPlayer[];
  readonly totalToSettleMinor: number | null;
  readonly pairwise: readonly {
    readonly fromPlayerId: string;
    readonly toPlayerId: string;
    readonly amountMinor: number;
  }[];
  readonly reason?: string;
  /** Present only on Dots linked to a Nassau, which settles on its own line at this price per dot. */
  readonly nassauDotPrice?: NassauDotPriceResult;
}

/**
 * The price per dot of Dots linked to a Nassau: `stakeMinor` of its settlement. Half an odd Front stake rounds
 * down to the cent, and the cent left over is `unallocatedMinor`, as Nassau keeps indivisible cents.
 */
export interface NassauDotPriceResult {
  readonly kind: 'half-front' | 'set';
  readonly priceMinor: number;
  readonly unallocatedMinor: number;
}

function exact(value: bigint): number | null {
  return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
}

/** Two golfers who settle dots with each other. */
export type DotSettlementPair = readonly [string, string];

/** Every pair of golfers: in every Dots game except Dots linked to a 1v2 Nassau, everyone settles with everyone. */
function allPairs(playerIds: readonly string[]): readonly DotSettlementPair[] {
  const pairs: DotSettlementPair[] = [];
  for (const [index, playerId] of playerIds.entries()) {
    for (const other of playerIds.slice(index + 1)) pairs.push([playerId, other]);
  }
  return pairs;
}

function validPairs(pairs: readonly DotSettlementPair[], playerIds: readonly string[]): boolean {
  const keys = pairs.map(([left, right]) => [left, right].sort().join('|'));
  const known = pairs.every(([left, right]) => left !== right && playerIds.includes(left) && playerIds.includes(right));
  return known && new Set(keys).size === keys.length;
}

/**
 * Settles dots in exact cents: each pair of golfers settles the difference of their dots at the stake, so a
 * golfer's balance is `(N*d_i - sum(d)) * stake` when everyone settles with everyone. `pairs` narrows who
 * settles with whom (Dots linked to a 1v2 Nassau: only opponents); it defaults to every pair.
 */
export function calculateDotSettlement(input: {
  readonly groupNumber: number;
  readonly gameIds: readonly string[];
  readonly stakeMinor: number | null;
  readonly players: readonly Omit<InternalSettlementPlayer, 'totalDots' | 'netMinor'>[];
  readonly complete: boolean;
  readonly unavailable?: boolean;
  readonly pairs?: readonly DotSettlementPair[];
}): InternalGameSettlement {
  const players = input.players.map((player): InternalSettlementPlayer => ({ ...player,
    totalDots: player.baseDots === null || player.specialDots === null ? null
      : Number.isSafeInteger(player.baseDots) && player.baseDots >= 0
        && Number.isSafeInteger(player.specialDots) && player.specialDots >= 0
        ? exact(BigInt(player.baseDots) + BigInt(player.specialDots)) : null, netMinor: null }));
  const playerIds = players.map((player) => player.playerId);
  const pairs = input.pairs ?? allPairs(playerIds);
  const base = { version: 1 as const, groupNumber: input.groupNumber, gameIds: input.gameIds, currency: 'USD' as const,
    stakeMinor: input.stakeMinor, players, totalToSettleMinor: null, pairwise: [] };
  if (players.length < 1 || players.length > 4 || new Set(playerIds).size !== players.length
    || input.unavailable || !Number.isSafeInteger(input.groupNumber) || input.groupNumber < 1
    || input.gameIds.length < 1 || new Set(input.gameIds).size !== input.gameIds.length
    || !validPairs(pairs, playerIds)
    || input.stakeMinor !== null && (!Number.isSafeInteger(input.stakeMinor) || input.stakeMinor < 0
      || players.length === 1 && input.stakeMinor !== 0)
    || players.some((player) => player.baseDots !== null && (!Number.isSafeInteger(player.baseDots) || player.baseDots < 0)
      || player.specialDots !== null && (!Number.isSafeInteger(player.specialDots) || player.specialDots < 0)
      || player.totalDots === null && player.baseDots !== null && player.specialDots !== null)) {
    return { ...base, status: 'unavailable', reason: 'Invalid or unavailable settlement inputs.' };
  }
  if (input.stakeMinor === null || input.stakeMinor === 0) return { ...base, status: 'points-only' };
  if (players.some((player) => player.totalDots === null)) return { ...base, status: 'pending' };
  const stake = BigInt(input.stakeMinor);
  const dots = new Map(players.map((player) => [player.playerId, BigInt(player.totalDots ?? 0)]));
  const balances = new Map(playerIds.map((playerId) => [playerId, 0n]));
  const pairwise: InternalGameSettlement['pairwise'][number][] = [];
  for (const [left, right] of pairs) {
    const difference = (dots.get(left) ?? 0n) - (dots.get(right) ?? 0n);
    balances.set(left, (balances.get(left) ?? 0n) + difference * stake);
    balances.set(right, (balances.get(right) ?? 0n) - difference * stake);
    const amount = exact((difference < 0n ? -difference : difference) * stake);
    if (amount === null) return { ...base, status: 'unavailable', reason: 'Settlement exceeds exact arithmetic range.' };
    if (amount === 0) continue;
    const [payer, collector] = difference > 0n ? [right, left] : [left, right];
    pairwise.push({ fromPlayerId: payer, toPlayerId: collector, amountMinor: amount });
  }
  const netMinors = playerIds.map((playerId) => exact(balances.get(playerId) ?? 0n));
  if (netMinors.some((balance) => balance === null)) {
    return { ...base, status: 'unavailable', reason: 'Settlement exceeds exact arithmetic range.' };
  }
  const total = exact(netMinors.reduce<bigint>((amount, balance) => amount + BigInt(Math.max(0, balance ?? 0)), 0n));
  if (total === null) return { ...base, status: 'unavailable', reason: 'Settlement exceeds exact arithmetic range.' };
  return { ...base, status: input.complete ? 'complete' : 'projected',
    players: players.map((player, index) => ({ ...player, netMinor: netMinors[index] ?? null })),
    totalToSettleMinor: total, pairwise };
}
