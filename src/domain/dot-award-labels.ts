import type { DotAward } from './dot-context.js';
import { dotsSpecialCatalog, dotsSpecialSavedName } from './dots.js';
import type { DotsSpecialKind } from './dots.js';

/**
 * The on-screen name of an Assassin won on Long Drive. Display text only: the award keeps the `assassin` kind,
 * dots, units and wire shape, so renaming it never rescores saved games.
 */
export const longDriveAssassinLabel = 'Long Drive Assassin';

// calculateDots ends a derived Assassin's id with the contest kind it came from (`…:assassin:<golfer>:long-drive`).
// The id is the only structured place the category is recorded; the reason text is prose and is not matched.
const longDriveAssassinIdSuffix = ':long-drive';

/** True when a derived Assassin award came from the Long Drive contest rather than KP or Blue Plate. */
export function isLongDriveAssassin(award: Pick<DotAward, 'kind' | 'id'>): boolean {
  if (award.kind !== 'assassin') return false;
  return award.id.endsWith(longDriveAssassinIdSuffix);
}

/** The catalog name of a Dots special kind, or the kind itself when it is not in the catalog. */
export function dotsSpecialLabel(kind: string): string {
  return dotsSpecialCatalog.find((special) => special.kind === kind)?.label ?? kind;
}

/** The on-screen name of a Dots award: its catalog name, except that an Assassin won on Long Drive says so. */
export function dotsAwardLabel(award: Pick<DotAward, 'kind' | 'id'>): string {
  if (isLongDriveAssassin(award)) return longDriveAssassinLabel;
  return dotsSpecialLabel(award.kind);
}

/** The Assassin name for a category contest on the entry screen, which names Long Drive but not KP or Blue Plate. */
export function assassinLabelForContest(contestKind: 'kp' | 'blue-plate' | 'long-drive'): string {
  if (contestKind === 'long-drive') return longDriveAssassinLabel;
  return dotsSpecialLabel('assassin');
}

// Saved Churchie hole specials keep their original spelling; these kinds are shown under their catalog name.
const renamedChurchieSpecials: readonly DotsSpecialKind[] = ['pully', 'pully-murphy', 'birdy-string', 'super-dime'];

/** The on-screen name of a saved Churchie hole special, for example Poley for a special saved as Pully. */
export function churchieSpecialLabel(savedName: string): string {
  const renamed = renamedChurchieSpecials.find((kind) => dotsSpecialSavedName(kind) === savedName);
  if (renamed === undefined) return savedName;
  return dotsSpecialLabel(renamed);
}
