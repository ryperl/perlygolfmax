import { describe, expect, it } from 'vitest';
import { containsNassauTurnPress } from './nassau-turn-press-negotiation.js';

const stakes = { frontMinor: 100, backMinor: 100, overallMinor: 200 };
const plainNassau = { id: 'fictional-nassau', kind: 'nassau', stakes };

describe('finding the Nassau turn press for older browsers', () => {
  it('finds a Nassau with the setting, whatever its value', () => {
    const round = { games: { configuration: { games: [{ ...plainNassau, turnPress: 'one-down-v1' }] } } };
    expect(containsNassauTurnPress(round)).toBe(true);
    expect(containsNassauTurnPress([{ ...plainNassau, turnPress: 'fictional-later-rule' }])).toBe(true);
  });

  it('finds a saved receipt on a card, even after its game was deleted', () => {
    const card = { holes: [{ score: { nassau: [{ gameId: 'fictional-deleted', turnPresses: [] }] } }] };
    expect(containsNassauTurnPress({ games: [], cards: [card] })).toBe(true);
    expect(containsNassauTurnPress({ option: { proof: 'nassau-turn-v1:[]' } })).toBe(true);
  });

  it('leaves rounds without the turn press alone', () => {
    const card = { holes: [{ score: { nassau: [{ gameId: plainNassau.id, presses: [{ proof: 'nassau-v1:[]' }] }] } }] };
    expect(containsNassauTurnPress({ games: [plainNassau], cards: [card] })).toBe(false);
    expect(containsNassauTurnPress({ ...plainNassau, kind: 'wolf', turnPress: 'one-down-v1' })).toBe(false);
  });
});
