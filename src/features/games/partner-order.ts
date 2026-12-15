import type { SixesGameDefinition } from '../../domain/sixes';

/** Puts `playerId` at `position`, moving whoever was there to the golfer's old place so everyone stays listed. */
export function withGolferAt(order: readonly string[], position: number, playerId: string): readonly string[] {
  const next = [...order];
  const previousPlace = next.indexOf(playerId);
  const displaced = next[position];
  if (previousPlace >= 0 && displaced !== undefined) next[previousPlace] = displaced;
  next[position] = playerId;
  return next;
}

export const wolfPositionLabels = ['First Wolf', 'Second Wolf', 'Third Wolf', 'Fourth Wolf'] as const;

/** The P1-P4 position names for how a Sixes game chooses its first teams. */
export const sixesPositionLabels: Readonly<Record<SixesGameDefinition['orderMode'], readonly string[]>> = {
  'tee-flip': ['First in tee flip', 'Second in tee flip', 'Third in tee flip', 'Fourth in tee flip'],
  approach: ['Closest approach', 'Next closest approach', 'Next farthest approach', 'Farthest approach'],
};

/** The P1-P4 position names for how a Churchie version 3 game chooses its order. */
export const churchiePositionLabels: Readonly<Record<'tee' | 'approach', readonly string[]>> = {
  tee: ['Churchie P1', 'Churchie P2', 'Churchie P3', 'Churchie P4'],
  approach: ['Closest approach', 'Second closest approach', 'Third closest approach', 'Farthest approach'],
};

/** One position in a partner order, listed in the order the scorer fills them. */
export interface TapOrderSlot {
  /** For example "Closest approach" or "First Wolf". */
  readonly label: string;
  /** Where the golfer goes in the saved order (P1 is 0). */
  readonly position: number;
}

export interface TapOrderGolfer {
  readonly playerId: string;
  readonly displayName: string;
}

/** Slots for an order whose tap order is simply P1, P2, P3, P4. */
export function slotsInPositionOrder(labels: readonly string[]): readonly TapOrderSlot[] {
  return labels.map((label, position) => ({ label, position }));
}
