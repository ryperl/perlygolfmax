import { describe, expect, it } from 'vitest';
import type { NassauGameDefinition, NassauVariant } from '../../domain/nassau';
import { strokeGameId } from '../../domain/stroke-games.test-support';
import { everyoneSettles, nassauPriceText, nassauSettlesText, teamName, unallocatedText }
  from './nassau-dots-settlement';

function nassau(variant: NassauVariant, sides: readonly (readonly string[])[]): NassauGameDefinition {
  return { id: strokeGameId(997), name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'net', groupNumber: 1,
    variant, sides: sides.map((playerIds, index) => ({ id: strokeGameId(998 + index), name: `Side ${String(index + 1)}`,
      playerIds })),
    stakes: { currency: 'USD', frontMinor: 501, backMinor: 500, overallMinor: 1000 }, automaticPresses: false };
}

const name = (id: string) => `Golfer ${id}`;

describe('Nassau Dots settlement wording', () => {
  it('names the price, its source and the unallocated cent', () => {
    const singles = nassau('singles', [['a'], ['b']]);
    const half = { kind: 'half-front' as const, priceMinor: 250, unallocatedMinor: 1 };
    expect(nassauPriceText(half, singles)).toBe('$2.50 a dot · half the $5.01 Front stake, the same all round.');
    expect(unallocatedText(half)).toBe('$0.01 of the Front stake stays unallocated.');
    expect(nassauPriceText({ kind: 'set', priceMinor: 100, unallocatedMinor: 0 }, singles)).toBe('$1.00 a dot · set price.');
    expect(unallocatedText({ kind: 'set', priceMinor: 100, unallocatedMinor: 0 })).toBeNull();
  });

  it('keeps an unavailable price and link distinct from zero', () => {
    expect(nassauPriceText(undefined, undefined)).toMatch(/unavailable until the link to the Nassau is repaired/u);
    expect(nassauSettlesText(undefined, name)).toMatch(/^Sides unavailable/u);
    expect(nassauPriceText({ kind: 'set', priceMinor: 0, unallocatedMinor: 0 }, undefined))
      .toBe('No money · dots only · set price.');
  });

  it('describes who shares and who settles by format', () => {
    const twoVTwo = nassau('two-v-two-aggregate', [['a', 'b'], ['c', 'd']]);
    const oneVTwo = nassau('one-v-two', [['b', 'c'], ['a']]);
    expect(nassauSettlesText(twoVTwo, name)).toMatch(/^Team dots: partners share each dot/u);
    expect(teamName(twoVTwo, 'c')).toBe('Side 2');
    expect(nassauSettlesText(oneVTwo, name)).toBe('Each golfer keeps their own dots. Golfer a settles with each '
      + 'opponent; partners never settle with each other.');
    expect(teamName(oneVTwo, 'b')).toBeUndefined();
    expect(everyoneSettles(oneVTwo)).toBe(false);
    expect(everyoneSettles(nassau('three-way', [['a'], ['b'], ['c']]))).toBe(true);
  });
});
