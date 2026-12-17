/**
 * Dots linked to a Nassau. Unlike Wolf, Nines and Sixes links, Nassau has no points of its own to add the dots
 * to, so the Dots game settles on its own line at a price per dot chosen in setup (`nassauDotPrice`):
 * - `half-front`: half the Nassau's Front stake, the same all round. A back nine doubled by the turn press never
 *   changes it. Half an odd stake rounds down to the cent, and the leftover cent stays unallocated.
 * - `set`: a fixed amount in exact cents.
 *
 * Sides come from the Nassau's current sides, so a sides change after scoring recalculates every hole:
 * - singles and three pairwise matches: every golfer is alone, and everyone settles with everyone;
 * - 2v2 (best ball or aggregate): the Nassau teams are the Dots sides, dots are shared with the partner, and the
 *   foursome settles as partnered Dots always does (N = 4);
 * - 1v2: each golfer keeps their own dots, and settles only with their opponents: the single golfer with each
 *   of the pair, never the pair with each other.
 */
import type { DotHoleContext } from './dot-context.js';
import type { DotSettlementPair, InternalGameSettlement, NassauDotPriceResult } from './dot-settlement.js';
import { calculateDotSettlement } from './dot-settlement.js';
import type { DotsGameDefinition } from './dots.js';
import { isNassauLinkedDots, nassauDotPriceSetting } from './dots.js';
import type { RoundGameDefinition, RoundGameResult } from './games.js';
import type { NassauGameDefinition, NassauVariant } from './nassau.js';
import type { RoundGroup } from './setup.js';

/** The golfers on each side, by Nassau format: singles 1-1, three-way 1-1-1, 1v2 1-2, 2v2 2-2. */
const sideSizesByVariant: Readonly<Record<NassauVariant, string>> = {
  'singles': '1,1',
  'three-way': '1,1,1',
  'one-v-two': '1,2',
  'two-v-two-best-ball': '2,2',
  'two-v-two-aggregate': '2,2',
};

/** Two Nassau formats put partners on one side; only there can Dots share awards and count Assassin. */
function hasPartners(variant: NassauVariant): boolean {
  return variant === 'two-v-two-best-ball' || variant === 'two-v-two-aggregate';
}

function sideSizesMatchVariant(nassau: NassauGameDefinition): boolean {
  const sizes = nassau.sides.map((side) => side.playerIds.length).sort((a, b) => a - b).join(',');
  return sizes === sideSizesByVariant[nassau.variant];
}

/** Every golfer on the Nassau's sides. */
export function nassauGolfers(nassau: NassauGameDefinition): readonly string[] {
  return nassau.sides.flatMap((side) => side.playerIds);
}

/**
 * Specials that need something a Nassau does not have. A Nassau plays no High/Low, so an automatic Sweep is
 * never possible; manual Sweep and Category Sweep still work. Assassin needs partners, so only 2v2 has it.
 */
export function nassauLinkSpecialsSupported(dots: DotsGameDefinition, nassau: NassauGameDefinition): boolean {
  const kinds = dots.specials.map((special) => special.kind);
  const automaticSweep = kinds.includes('sweep') && dots.sweepRule !== 'manual-v1';
  if (automaticSweep) return false;
  return hasPartners(nassau.variant) || !kinds.includes('assassin');
}

/** The price per dot, or null when the price or the Nassau's Front stake is not a valid amount. */
export function nassauDotPrice(dots: DotsGameDefinition, nassau: NassauGameDefinition): NassauDotPriceResult | null {
  const price = nassauDotPriceSetting(dots);
  if (price === undefined) return null;
  if (price.kind === 'set') {
    if (!Number.isSafeInteger(price.amountMinor) || price.amountMinor < 0) return null;
    return { kind: 'set', priceMinor: price.amountMinor, unallocatedMinor: 0 };
  }
  const front = nassau.stakes.frontMinor;
  if (!Number.isSafeInteger(front) || front < 0) return null;
  const unallocatedMinor = front % 2;
  return { kind: 'half-front', priceMinor: (front - unallocatedMinor) / 2, unallocatedMinor };
}

function onlyLinkTo(base: RoundGameDefinition, games: readonly RoundGameDefinition[]): boolean {
  const links = games.filter((game) => game.kind === 'dots' && game.mode === 'linked' && game.linkedGameId === base.id);
  return links.length === 1;
}

function sameGolfers(dots: DotsGameDefinition, nassau: NassauGameDefinition): boolean {
  const golfers = nassauGolfers(nassau);
  return dots.playerIds.length === golfers.length && golfers.every((id) => dots.playerIds.includes(id));
}

function groupHoldsGolfers(nassau: NassauGameDefinition, groups: readonly RoundGroup[]): boolean {
  const matching = groups.filter((group) => group.number === nassau.groupNumber);
  const group = matching[0];
  if (matching.length !== 1 || group === undefined) return false;
  return nassauGolfers(nassau).every((id) => group.playerIds.includes(id));
}

/** The Nassau this Dots game is linked to, when the link is complete and valid. */
export function linkedNassauGame(dots: DotsGameDefinition, games: readonly RoundGameDefinition[],
  groups: readonly RoundGroup[]): NassauGameDefinition | undefined {
  if (dots.mode !== 'linked' || !isNassauLinkedDots(dots)) return undefined;
  const base = games.find((game) => game.id === dots.linkedGameId);
  if (base?.kind !== 'nassau') return undefined;
  const valid = dots.groupNumber === base.groupNumber
    && sideSizesMatchVariant(base)
    && sameGolfers(dots, base)
    && onlyLinkTo(base, games)
    && groupHoldsGolfers(base, groups)
    && nassauLinkSpecialsSupported(dots, base)
    && nassauDotPrice(dots, base) !== null;
  return valid ? base : undefined;
}

/**
 * Each hole of a Nassau-linked Dots game: ready, single value, with the Nassau's sides (each golfer alone in
 * singles and three-way). In 1v2 each golfer's awards stay their own.
 */
export function nassauDotsContexts(nassau: NassauGameDefinition,
  holeNumbers: readonly number[]): readonly DotHoleContext[] {
  const sides = nassau.sides.map((side) => side.playerIds);
  const golferAwards = nassau.variant === 'one-v-two';
  return holeNumbers.map((number) => ({
    number, status: 'ready', multiplier: 1, sourceGameId: nassau.id, sides,
    ...(golferAwards ? { awards: 'golfer' as const } : {}),
  }));
}

/**
 * Who settles with whom. In 1v2 the single golfer settles with each of the pair, and the pair never with each
 * other. Every other format settles everyone with everyone: three-way and singles are all opponents, and 2v2
 * follows partnered Dots (N = 4). Undefined means every pair.
 */
export function nassauDotsSettlementPairs(nassau: NassauGameDefinition): readonly DotSettlementPair[] | undefined {
  if (nassau.variant !== 'one-v-two') return undefined;
  const single = nassau.sides.find((side) => side.playerIds.length === 1)?.playerIds[0];
  const pair = nassau.sides.find((side) => side.playerIds.length === 2)?.playerIds ?? [];
  if (single === undefined) return [];
  return pair.map((partner): DotSettlementPair => [single, partner]);
}

/** A Dots game linked to a Nassau, with what its settlement needs. */
export interface NassauLinkedDots {
  readonly game: DotsGameDefinition;
  readonly result: RoundGameResult | undefined;
  /** The Nassau it is linked to, when the link is valid; undefined leaves the settlement unavailable. */
  readonly nassau: NassauGameDefinition | undefined;
}

/**
 * The Dots game's own settlement at its price per dot, separate from the Nassau bets. A missing or invalid link,
 * or unavailable Dots results, make it unavailable. A price of zero plays for dots only.
 */
export function calculateNassauDotsSettlement(linked: NassauLinkedDots,
  displayName: (playerId: string) => string): InternalGameSettlement {
  const { game, result, nassau } = linked;
  const price = nassau ? nassauDotPrice(game, nassau) : null;
  const dots = result?.dots;
  const players = game.playerIds.map((playerId) => ({
    playerId,
    displayName: displayName(playerId),
    baseDots: 0,
    specialDots: dots?.players.find((player) => player.playerId === playerId)?.totalPoints ?? null,
  }));
  const unavailable = nassau === undefined || price === null || dots === undefined || dots.status === 'unavailable';
  const pairs = nassau ? nassauDotsSettlementPairs(nassau) : undefined;
  const settlement = calculateDotSettlement({
    groupNumber: game.groupNumber,
    gameIds: [game.id],
    stakeMinor: price?.priceMinor ?? null,
    complete: !unavailable && dots.status === 'complete',
    unavailable,
    players,
    ...(pairs ? { pairs } : {}),
  });
  if (price === null) return settlement;
  return { ...settlement, nassauDotPrice: price };
}
