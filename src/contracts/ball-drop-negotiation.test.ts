import { describe, expect, it } from 'vitest';
import { containsNegotiatedBallDrop } from './ball-drop-negotiation.js';
import { ballDropFormat, strokeGameFixture } from '../domain/stroke-games.test-support.js';

describe('Ball Drop negotiation scan', () => {
  it('finds a 3 Net game nested anywhere in a response', () => {
    const game = ballDropFormat(strokeGameFixture().ballDrop, 'ball-drop-three-net');
    expect(containsNegotiatedBallDrop(game)).toBe(true);
    expect(containsNegotiatedBallDrop({ round: { games: { configuration: { games: [game] } } } })).toBe(true);
  });

  it('ignores the formats every client already reads, and non-game values', () => {
    const f = strokeGameFixture();
    for (const format of ['ball-drop-net-gross', 'ball-drop-two-net', 'ball-drop-two-gross'] as const) {
      expect(containsNegotiatedBallDrop([ballDropFormat(f.ballDrop, format), f.skins])).toBe(false);
    }
    expect(containsNegotiatedBallDrop({ format: 'ball-drop-three-net' })).toBe(false);
    expect(containsNegotiatedBallDrop(null)).toBe(false);
  });
});
