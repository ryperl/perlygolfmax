import { describe, expect, it } from 'vitest';
import { containsNassauDots } from './nassau-dots-negotiation.js';

const nassau = { id: 'fictional-nassau', kind: 'nassau', stakes: { frontMinor: 500, backMinor: 500, overallMinor: 1000 } };
const wolf = { id: 'fictional-wolf', kind: 'wolf' };
const linkedTo = (target: string) => ({ id: 'fictional-dots', kind: 'dots', mode: 'linked', linkedGameId: target });

describe('finding Dots linked to a Nassau for older browsers', () => {
  it('finds a priced linked Dots game, with or without its Nassau', () => {
    const priced = { ...linkedTo(nassau.id), nassauDotPrice: { kind: 'half-front' } };
    expect(containsNassauDots({ games: { configuration: { games: [nassau, priced] } } })).toBe(true);
    expect(containsNassauDots([priced])).toBe(true);
  });

  it('finds a Nassau-linked settlement on its own', () => {
    const settlement = { gameIds: ['fictional-dots'], nassauDotPrice: { kind: 'set', priceMinor: 100, unallocatedMinor: 0 } };
    expect(containsNassauDots({ internalSettlements: [settlement] })).toBe(true);
  });

  it('finds an unpriced link naming a Nassau, which is invalid but still unreadable', () => {
    expect(containsNassauDots({ games: [nassau, linkedTo(nassau.id)] })).toBe(true);
  });

  it('leaves rounds without a Nassau link alone', () => {
    expect(containsNassauDots({ games: [nassau, wolf, linkedTo(wolf.id)] })).toBe(false);
    expect(containsNassauDots({ games: [nassau] })).toBe(false);
  });
});
