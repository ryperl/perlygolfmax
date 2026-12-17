import type { NassauDotPrice } from '../../domain/dots';
import { formatMoney, moneyText, parseMoney } from '../../domain/money';

/**
 * The price per dot of Dots linked to a Nassau, as the setup form holds it: half the Front stake, or a set price
 * typed in dollars (`1`, `.50`) that becomes exact cents only when the game is built.
 */
export type NassauDotPriceDraft =
  | { readonly kind: 'half-front' }
  | { readonly kind: 'set'; readonly amount: string };

/** A new link starts at half the Front stake. */
export const defaultNassauDotPrice: NassauDotPriceDraft = { kind: 'half-front' };

/** The form's copy of a saved price. */
export function nassauDotPriceDraft(price: NassauDotPrice): NassauDotPriceDraft {
  if (price.kind === 'half-front') return { kind: 'half-front' };
  return { kind: 'set', amount: moneyText(price.amountMinor) };
}

/** The saved price, or null while a set price is not a valid dollar amount. */
export function nassauDotPriceFromDraft(draft: NassauDotPriceDraft): NassauDotPrice | null {
  if (draft.kind === 'half-front') return { kind: 'half-front' };
  const amountMinor = parseMoney(draft.amount.trim());
  if (amountMinor === null) return null;
  return { kind: 'set', amountMinor };
}

/** Half a Front stake in cents: rounded down to the cent, with the odd cent left over. */
export interface HalfFrontPrice {
  readonly priceMinor: number;
  readonly unallocatedMinor: number;
}

export function halfFrontPrice(frontMinor: number): HalfFrontPrice {
  const unallocatedMinor = frontMinor % 2;
  return { priceMinor: (frontMinor - unallocatedMinor) / 2, unallocatedMinor };
}

/** "$2.50 a dot", or "No money · dots only" for a zero price. */
export function perDotText(priceMinor: number): string {
  if (priceMinor === 0) return 'No money · dots only';
  return `${formatMoney(priceMinor, 'USD')} a dot`;
}

/**
 * What half the Front stake comes to, for the price choice: "$2.50 a dot", with an odd stake's leftover cent named.
 * Null when the Front stake is not a valid amount yet.
 */
export function halfFrontPriceText(frontMinor: number | null): string | null {
  if (frontMinor === null || !Number.isSafeInteger(frontMinor) || frontMinor < 0) return null;
  const { priceMinor, unallocatedMinor } = halfFrontPrice(frontMinor);
  if (unallocatedMinor === 0) return perDotText(priceMinor);
  return `${perDotText(priceMinor)} · 1¢ of the Front stake stays unallocated`;
}
