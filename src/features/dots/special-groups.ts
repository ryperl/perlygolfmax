import { dotsSpecialCatalog } from '../../domain/dots';
import type { DotsSpecialKind } from '../../domain/dots';

/** A heading in the specials grid and the specials listed under it, in screen order. */
export interface SpecialGroup {
  readonly id: 'automatic' | 'contests' | 'made-it' | 'counted';
  readonly heading: string;
  readonly kinds: readonly DotsSpecialKind[];
}

// Screen order follows the QD04 mockups.
const automaticOrder: readonly DotsSpecialKind[] = [
  'birdie', 'eagle', 'string', 'birdy-string', 'king-of-the-hill', 'assassin', 'sweep',
];
const contestOrder: readonly DotsSpecialKind[] = ['kp', 'long-drive', 'blue-plate'];
const madeItOrder: readonly DotsSpecialKind[] = [
  'hogan', 'seve', 'chippy', 'pully', 'dime', 'super-dime', 'haz-par', 'gorilla',
];

/**
 * Splits the catalog into the grid's headed groups. A manual Sweep is declared by the scorer, so it moves from
 * the automatic group to the counted one. Every catalog special appears exactly once.
 */
export function specialGroups(manualSweep: boolean): readonly SpecialGroup[] {
  const automatic = automaticOrder.filter((kind) => !(manualSweep && kind === 'sweep'));
  const placed = new Set<DotsSpecialKind>([...automatic, ...contestOrder, ...madeItOrder]);
  const counted = dotsSpecialCatalog.map((special) => special.kind).filter((kind) => !placed.has(kind));
  return [
    { id: 'automatic', heading: 'Automatic from scores', kinds: automatic },
    { id: 'contests', heading: 'Contests', kinds: contestOrder },
    { id: 'made-it', heading: 'Made it', kinds: madeItOrder },
    { id: 'counted', heading: 'Counted · Called · Against', kinds: counted },
  ];
}
