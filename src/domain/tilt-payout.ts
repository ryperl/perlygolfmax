import type { TiltSettings } from './tilt-settings.js';
import { tiltPlaceAmounts } from './tilt-settings.js';
import type { TiltRoundRow, TiltStandings } from './tilt-standings.js';

export interface TiltAward {
  readonly playerId: string;
  readonly displayName: string;
  readonly place: number;
  readonly tied: boolean;
  readonly amountMinor: number;
}

export interface TiltPayout {
  readonly awards: readonly TiltAward[];
  /** Cents no golfer receives: indivisible splits, or places nobody occupies yet. */
  readonly unallocatedMinor: number;
  /** Mirrors the standings: shares stay projected until every golfer completes every round. */
  readonly projected: boolean;
}

interface PlacedGolfer {
  readonly playerId: string;
  readonly displayName: string;
  readonly place: number | null;
}

/** Golfers sharing one place, in standings order. */
function groupsByPlace(golfers: readonly PlacedGolfer[]): ReadonlyMap<number, readonly PlacedGolfer[]> {
  const groups = new Map<number, PlacedGolfer[]>();
  for (const golfer of golfers) {
    if (golfer.place === null) continue;
    const group = groups.get(golfer.place) ?? [];
    group.push(golfer);
    groups.set(golfer.place, group);
  }
  return groups;
}

/** Sums the money for places `place` .. `place + count - 1` that are paid. */
function combinedPlaceMoney(placeAmounts: readonly number[], place: number, count: number): number {
  let total = 0;
  for (let index = place - 1; index < place - 1 + count; index += 1) total += placeAmounts[index] ?? 0;
  return total;
}

/**
 * Pays places in order. Tied golfers split the combined money of every place they occupy, in whole cents;
 * a remainder stays unallocated.
 */
export function splitPlaceMoney(placeAmounts: readonly number[], golfers: readonly PlacedGolfer[]) {
  const awards: TiltAward[] = [];
  for (const [place, group] of groupsByPlace(golfers)) {
    const combined = combinedPlaceMoney(placeAmounts, place, group.length);
    if (combined === 0) continue;
    const share = Math.floor(combined / group.length);
    for (const golfer of group) {
      awards.push({ playerId: golfer.playerId, displayName: golfer.displayName, place, tied: group.length > 1,
        amountMinor: share });
    }
  }
  return awards.sort((left, right) => left.place - right.place);
}

function paidTotal(awards: readonly TiltAward[]): number {
  return awards.reduce((sum, award) => sum + award.amountMinor, 0);
}

/** The event pool's payout from the current standings. */
export function calculateTiltPayout(settings: TiltSettings, standings: TiltStandings): TiltPayout {
  const awards = splitPlaceMoney(tiltPlaceAmounts(settings.payout), standings.players);
  return {
    awards,
    unallocatedMinor: settings.payout.poolMinor - paidTotal(awards),
    projected: standings.projected,
  };
}

/** The optional best-single-round prize for one round; tied best rounds split it. `null` when it is off. */
export function calculateTiltDailyPrize(settings: TiltSettings, rows: readonly TiltRoundRow[]): TiltPayout | null {
  const prize = settings.dailyPrizeMinor;
  if (prize === null) return null;
  const leaders = rows.filter((row) => row.place === 1);
  const awards = splitPlaceMoney([prize], leaders);
  return {
    awards,
    unallocatedMinor: prize - paidTotal(awards),
    projected: rows.some((row) => row.round.status !== 'complete'),
  };
}
