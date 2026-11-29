/**
 * The rotating partner schedule shared by rotating Dots (versions 2 and 3) and the Sixes game.
 *
 * A foursome's P1-P4 order is saved once, on the group's first played hole. Partners then change
 * every `rotationHoles` played holes (3 for 3s, 6 for Sixes) in the group's actual circuit:
 * - tee flip: 12/34, then 13/24, then 14/23, repeating;
 * - approach rank (closest to farthest): 14/23, then 13/24, then 12/34, repeating.
 * Missing order is pending, never inferred from the roster.
 */
import type { RoundGroup } from './setup.js';
import type { Scorecard } from './scoring.js';

export type PartnerOrderMode = 'tee-flip' | 'approach';

/** One hole of the schedule: the two pairs once the order is known, otherwise why not. */
export interface PartnerRotationHole {
  readonly number: number;
  readonly status: 'ready' | 'pending' | 'unavailable';
  readonly sides: readonly (readonly string[])[];
}

export interface PartnerRotationInput {
  /** Hole numbers in the group's actual playing circuit, from its starting hole. */
  readonly circuit: readonly number[];
  /** The hole the cycle starts on: the saved receipt's hole, else the first played hole. */
  readonly firstHole: number | null;
  /** The saved P1-P4 order, when there is one. */
  readonly order: readonly string[] | undefined;
  /** False when the game, group or receipt no longer fits a four-golfer rotation. */
  readonly valid: boolean;
  readonly rotationHoles: 3 | 6;
  readonly orderMode: PartnerOrderMode;
}

const fourGolfers = 4;

/** Which pairing (0: 12/34, 1: 13/24, 2: 14/23) a played-hole index uses. */
function pairingIndex(playedIndex: number, rotationHoles: 3 | 6, orderMode: PartnerOrderMode): number {
  const cycle = Math.floor(playedIndex / rotationHoles) % 3;
  // Approach rank starts with closest + farthest (14/23) and runs the tee-flip cycle backwards.
  if (orderMode === 'approach') return 2 - cycle;
  return cycle;
}

function pairing(order: readonly [string, string, string, string], index: number): readonly (readonly string[])[] {
  const [p1, p2, p3, p4] = order;
  if (index === 0) return [[p1, p2], [p3, p4]];
  if (index === 1) return [[p1, p3], [p2, p4]];
  return [[p1, p4], [p2, p3]];
}

function asFour(order: readonly string[]): readonly [string, string, string, string] | null {
  const [p1, p2, p3, p4] = order;
  if (!p1 || !p2 || !p3 || !p4) return null;
  return [p1, p2, p3, p4];
}

/** The hole numbers of the round's layout in a group's playing circuit, from its starting hole. */
export function playingCircuit(layoutNumbers: readonly number[], group: RoundGroup | undefined): readonly number[] {
  const start = layoutNumbers.indexOf(group?.startingHole ?? layoutNumbers[0] ?? 0);
  if (start < 0) return [];
  return [...layoutNumbers.slice(start), ...layoutNumbers.slice(0, start)];
}

/** The group's first hole in its circuit where any of its golfers has a saved non-unplayed score. */
export function groupFirstPlayedHole(circuit: readonly number[], group: RoundGroup | undefined,
  cards: readonly Scorecard[]): number | null {
  const played = circuit.find((number) => cards.some((card) => group?.playerIds.includes(card.playerId)
    && card.holes.some((hole) => hole.number === number && hole.score.kind !== 'unplayed')));
  return played ?? null;
}

/** True when a list holds exactly four distinct golfer IDs. */
export function isFourDistinct(ids: readonly string[] | undefined): boolean {
  return ids?.length === fourGolfers && new Set(ids).size === fourGolfers;
}

/**
 * The partner schedule in circuit order, starting from the cycle's first hole and wrapping round.
 * Pending holes (no saved order) and unavailable holes (invalid setup) have no sides.
 */
export function partnerRotationHoles(input: PartnerRotationInput): readonly PartnerRotationHole[] {
  const offset = input.firstHole === null ? 0 : input.circuit.indexOf(input.firstHole);
  const ordered = offset < 0 ? input.circuit : [...input.circuit.slice(offset), ...input.circuit.slice(0, offset)];
  const four = input.order ? asFour(input.order) : null;
  return ordered.map((number, playedIndex): PartnerRotationHole => {
    if (!input.valid) return { number, status: 'unavailable', sides: [] };
    if (!input.order) return { number, status: 'pending', sides: [] };
    if (!four) return { number, status: 'unavailable', sides: [] };
    const sides = pairing(four, pairingIndex(playedIndex, input.rotationHoles, input.orderMode));
    return { number, status: 'ready', sides };
  });
}
