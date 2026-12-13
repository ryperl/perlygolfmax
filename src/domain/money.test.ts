import { describe, expect, it } from 'vitest';
import { moneyDirection, signedMoney } from './money';

describe('moneyDirection', () => {
  it('marks collecting as due, paying as owes, and leaves even or unknown amounts plain', () => {
    expect(moneyDirection(250)).toBe('due');
    expect(moneyDirection(-250)).toBe('owes');
    expect(moneyDirection(0)).toBeUndefined();
    expect(moneyDirection(null)).toBeUndefined();
  });

  it('puts the sign before the dollar sign, with a true minus', () => {
    expect(signedMoney(2400)).toBe('+$24.00');
    expect(signedMoney(-2550)).toBe('\u2212$25.50');
    expect(signedMoney(0)).toBe('$0.00');
  });
});
