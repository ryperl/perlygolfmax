import { describe, expect, it } from 'vitest';
import { isWolfChoice } from './wolf.js';
import { containsWolfDecline } from './wolf-decline-negotiation.js';

const choice = { gameId: '00000000-0000-4000-8000-000000044000', gameEtag: 'fictional-revision',
  partnerId: '00000000-0000-4000-8000-000000044001' };

describe('a declined Wolf partner in transport', () => {
  it('finds a decline anywhere in a round, and nothing in the older choices', () => {
    expect(containsWolfDecline({ cards: [{ holes: [{ score: { wolf: [{ choice: { ...choice, mode: 'declined' } }] } }] }] })).toBe(true);
    for (const mode of ['partner', 'blind', 'pig', 'order']) {
      expect(containsWolfDecline({ cards: [{ wolf: [{ choice: { mode } }] }] })).toBe(false);
    }
  });

  it('requires the golfer who declined', () => {
    expect(isWolfChoice({ ...choice, mode: 'declined' })).toBe(true);
    const { partnerId: _partner, ...withoutPartner } = choice;
    void _partner;
    expect(isWolfChoice({ ...withoutPartner, mode: 'declined' })).toBe(false);
  });
});
