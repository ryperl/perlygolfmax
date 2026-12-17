import type { NassauDotPriceResult } from '../../domain/dot-settlement';
import { formatMoney } from '../../domain/money';
import type { NassauGameDefinition } from '../../domain/nassau';
import { nassauHasPartners } from './nassau-link';
import { perDotText } from './nassau-dot-price';

/** The Nassau a Dots game is linked to, for its settlement; undefined while the link is not valid. */
export interface NassauDotsLink {
  readonly nassau: NassauGameDefinition | undefined;
}

/** "$2.50 a dot · half the $5.00 Front stake", "$1.00 a dot · set price", or why there is no price. */
export function nassauPriceText(price: NassauDotPriceResult | undefined, nassau: NassauGameDefinition | undefined): string {
  if (price === undefined) return 'Price per dot unavailable until the link to the Nassau is repaired.';
  const perDot = perDotText(price.priceMinor);
  if (price.kind === 'set') return `${perDot} · set price.`;
  const front = nassau ? ` ${formatMoney(nassau.stakes.frontMinor, 'USD')}` : '';
  return `${perDot} · half the${front} Front stake, the same all round.`;
}

/** The odd cent of a half Front stake, which no golfer pays or collects; null when nothing is left over. */
export function unallocatedText(price: NassauDotPriceResult | undefined): string | null {
  if (price === undefined || price.unallocatedMinor === 0) return null;
  return `${formatMoney(price.unallocatedMinor, 'USD')} of the Front stake stays unallocated.`;
}

/** Who shares dots and who settles with whom, by the Nassau's format. */
export function nassauSettlesText(nassau: NassauGameDefinition | undefined,
  name: (playerId: string) => string): string {
  if (nassau === undefined) return 'Sides unavailable until the link to the Nassau is repaired.';
  if (nassauHasPartners(nassau.variant)) {
    return 'Team dots: partners share each dot, and everyone settles with everyone, as partnered Dots.';
  }
  if (nassau.variant === 'one-v-two') {
    const single = nassau.sides.find((side) => side.playerIds.length === 1)?.playerIds[0];
    const lead = single === undefined ? 'The single golfer' : name(single);
    return `Each golfer keeps their own dots. ${lead} settles with each opponent; partners never settle with each other.`;
  }
  return 'Each golfer keeps their own dots and settles with each other golfer.';
}

/** The Nassau side a golfer plays on, for 2v2 team dots; undefined in other formats. */
export function teamName(nassau: NassauGameDefinition | undefined, playerId: string): string | undefined {
  if (nassau === undefined || !nassauHasPartners(nassau.variant)) return undefined;
  return nassau.sides.find((side) => side.playerIds.includes(playerId))?.name;
}

/** 1v2 settles only between opponents, so the everyone-with-everyone formula does not describe it. */
export function everyoneSettles(nassau: NassauGameDefinition | undefined): boolean {
  return nassau?.variant !== 'one-v-two';
}
