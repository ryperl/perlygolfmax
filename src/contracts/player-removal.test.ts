import { describe, expect, it } from 'vitest';
import { isPlayerDeletionResult } from './player-removal';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const base = { playerId: id(1), requestId: id(2), checked: 3 };
const usage = { eventId: id(3), eventName: 'Fictional Round', status: 'archived', quickRound: true };

describe('player deletion result contract', () => {
  it('accepts each state with only the fields that state uses', () => {
    expect(isPlayerDeletionResult({ ...base, state: 'waiting', checkAfterSeconds: 30 })).toBe(true);
    expect(isPlayerDeletionResult({ ...base, state: 'checking' })).toBe(true);
    expect(isPlayerDeletionResult({ ...base, state: 'deleted' })).toBe(true);
    expect(isPlayerDeletionResult({ ...base, state: 'in-use', usedBy: [usage], moreMayExist: false })).toBe(true);
    expect(isPlayerDeletionResult({ ...base, state: 'in-use', usedBy: [], moreMayExist: true })).toBe(true);
  });

  it('rejects unknown fields, missing details and malformed usage', () => {
    expect(isPlayerDeletionResult({ ...base, state: 'deleted', extra: true })).toBe(false);
    expect(isPlayerDeletionResult({ ...base, state: 'waiting' })).toBe(false);
    expect(isPlayerDeletionResult({ ...base, state: 'deleted', usedBy: [usage], moreMayExist: false })).toBe(false);
    expect(isPlayerDeletionResult({ ...base, state: 'in-use', usedBy: [{ ...usage, status: 'gone' }], moreMayExist: false })).toBe(false);
    expect(isPlayerDeletionResult({ ...base, state: 'in-use', usedBy: Array(6).fill(usage), moreMayExist: false })).toBe(false);
    expect(isPlayerDeletionResult({ ...base, checked: -1, state: 'deleted' })).toBe(false);
  });
});
