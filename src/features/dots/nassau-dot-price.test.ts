import { describe, expect, it } from 'vitest';
import { halfFrontPrice, halfFrontPriceText, nassauDotPriceDraft, nassauDotPriceFromDraft, perDotText }
  from './nassau-dot-price';

describe('Nassau dot price', () => {
  it('turns a typed set price into exact cents and back', () => {
    expect(nassauDotPriceFromDraft({ kind: 'set', amount: ' .50 ' })).toEqual({ kind: 'set', amountMinor: 50 });
    expect(nassauDotPriceFromDraft({ kind: 'set', amount: '0' })).toEqual({ kind: 'set', amountMinor: 0 });
    expect(nassauDotPriceDraft({ kind: 'set', amountMinor: 125 })).toEqual({ kind: 'set', amount: '1.25' });
    expect(nassauDotPriceFromDraft({ kind: 'half-front' })).toEqual({ kind: 'half-front' });
  });

  it('refuses a set price that is blank, negative or has more than two decimals', () => {
    for (const amount of ['', '-1', '1.005', 'five']) {
      expect(nassauDotPriceFromDraft({ kind: 'set', amount })).toBeNull();
    }
  });

  it('halves the Front stake down to the cent and keeps the odd cent apart', () => {
    expect(halfFrontPrice(500)).toEqual({ priceMinor: 250, unallocatedMinor: 0 });
    expect(halfFrontPrice(501)).toEqual({ priceMinor: 250, unallocatedMinor: 1 });
    expect(halfFrontPrice(1)).toEqual({ priceMinor: 0, unallocatedMinor: 1 });
  });

  it('words the half price, a zero price and an invalid Front stake distinctly', () => {
    expect(halfFrontPriceText(500)).toBe('$2.50 a dot');
    expect(halfFrontPriceText(0)).toBe('No money · dots only');
    expect(halfFrontPriceText(null)).toBeNull();
    expect(perDotText(100)).toBe('$1.00 a dot');
  });
});
