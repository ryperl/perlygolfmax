import { describe, expect, it } from 'vitest';
import { moneyDirection } from './money';

describe('moneyDirection', () => {
  it('marks collecting as due, paying as owes, and leaves even or unknown amounts plain', () => {
    expect(moneyDirection(250)).toBe('due');
    expect(moneyDirection(-250)).toBe('owes');
    expect(moneyDirection(0)).toBeUndefined();
    expect(moneyDirection(null)).toBeUndefined();
  });
});
