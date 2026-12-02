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
