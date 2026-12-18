import type { NassauGameDefinition, NassauVariant } from '../../domain/nassau';

/** Every golfer on a Nassau's sides, in side order. */
export function nassauGolferIds(nassau: NassauGameDefinition): readonly string[] {
  return nassau.sides.flatMap((side) => side.playerIds);
}

/** Only 2v2 puts partners on one side; there Dots shares awards with the partner and can count Assassin. */
export function nassauHasPartners(variant: NassauVariant): boolean {
  return variant === 'two-v-two-best-ball' || variant === 'two-v-two-aggregate';
}

/** The Nassau games in a playing group that Dots may link to: saved with every side's golfers chosen. */
export function linkableNassaus(nassaus: readonly NassauGameDefinition[],
  groupNumber: number | undefined): readonly NassauGameDefinition[] {
  return nassaus.filter((nassau) => nassau.groupNumber === groupNumber
    && nassau.sides.every((side) => side.playerIds.length > 0 && side.playerIds.every((id) => id !== '')));
}

/** The playing groups that have a Nassau Dots may link to, when the API accepts the link. */
export function nassauLinkGroups(nassaus: readonly NassauGameDefinition[], supported: boolean): readonly number[] {
  if (!supported) return [];
  return nassaus.filter((nassau) => linkableNassaus([nassau], nassau.groupNumber).length > 0)
    .map((nassau) => nassau.groupNumber);
}

/** Who earns and who pays dots linked to a Nassau of this format, in one line for setup. */
export function nassauLinkHint(variant: NassauVariant): string {
  if (nassauHasPartners(variant)) {
    return 'Linked to a 2 vs 2 Nassau: the Nassau teams are the sides, and you share dots with your partner.';
  }
  if (variant === 'one-v-two') {
    return 'Linked to a 1 vs 2 Nassau: each golfer keeps their own dots and settles only with opponents, '
      + 'never with a partner.';
  }
  return 'Linked to a Nassau: every golfer is their own side, and nothing is shared.';
}
