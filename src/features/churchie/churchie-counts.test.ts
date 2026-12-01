import { describe, expect, it } from 'vitest';
import { churchieCount, validChurchieCounts } from './churchie-counts';

describe('Churchie count draft validation', () => {
  it.each(['', '-1', '1.5', 'many', '1e2', 'Infinity', '9007199254740992'])('retains invalid %s as invalid rather than zero', (text) => {
    expect(churchieCount(text)).toBeNull();
    expect(validChurchieCounts({ sandyCount: text, otherDots: '0' })).toBe(false);
    expect(validChurchieCounts({ sandyCount: '0', otherDots: text })).toBe(false);
  });
  it('accepts safe nonnegative whole counts including repeated occurrences', () => {
    expect(churchieCount('0')).toBe(0);
    expect(churchieCount('3')).toBe(3);
    expect(churchieCount(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    expect(validChurchieCounts({ sandyCount: '2', otherDots: '4' })).toBe(true);
  });
});
