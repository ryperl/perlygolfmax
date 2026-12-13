import { describe, expect, it } from 'vitest';
import { oneFewer, oneMore, parseUnits, quickUnits } from './special-units';

describe('value sheet units', () => {
  it('accepts whole numbers of 1 or more, ignoring surrounding spaces', () => {
    expect(parseUnits('1')).toBe(1);
    expect(parseUnits(' 12 ')).toBe(12);
  });

  it('refuses what saving a game would refuse', () => {
    for (const draft of ['', '0', '-1', '1.5', '2e1', 'two', String(Number.MAX_SAFE_INTEGER + 2)]) {
      expect(parseUnits(draft)).toBeNull();
    }
  });

  it('steps down to 1 and never below', () => {
    expect(oneFewer('3')).toBe(2);
    expect(oneFewer('1')).toBe(1);
  });

  it('steps up by one, stopping at the largest safe whole number', () => {
    expect(oneMore('3')).toBe(4);
    expect(oneMore(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('restarts from 1 when the typed value is not a number', () => {
    expect(oneFewer('abc')).toBe(1);
    expect(oneMore('')).toBe(1);
  });

  it('offers the quick values 1, 2, 3, 5 and 10', () => {
    expect(quickUnits).toEqual([1, 2, 3, 5, 10]);
  });
});
