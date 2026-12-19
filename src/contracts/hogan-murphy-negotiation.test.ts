import { describe, expect, it } from 'vitest';
import { containsHoganBirdieMurphy } from './hogan-murphy-negotiation';

const birdieCall = { id: 'fictional-call', kind: 'murphy', result: 'pending', murphyTarget: 'birdie' };
const round = (player: unknown) => ({ cards: [{ holes: [{ number: 1, score: { dots: [{ players: [player] }] } }] }] });

describe('Hogan with a birdie Murphy scan', () => {
  it('finds the pair in one golfer\'s declaration, however deep', () => {
    expect(containsHoganBirdieMurphy(round({ playerId: 'A', counts: { hogan: 1 }, calls: [birdieCall] }))).toBe(true);
  });

  it.each([
    ['a par Murphy', { counts: { hogan: 1 }, calls: [{ ...birdieCall, murphyTarget: 'par' }] }],
    ['a cleared Hogan', { counts: { hogan: 0 }, calls: [birdieCall] }],
    ['a birdie Murphy alone', { counts: {}, calls: [birdieCall] }],
    ['a Hogan alone', { counts: { hogan: 1 }, calls: [] }],
  ])('ignores %s', (_name, player) => {
    expect(containsHoganBirdieMurphy(round(player))).toBe(false);
  });

  it('ignores the pair split between two golfers', () => {
    const players = [{ counts: { hogan: 1 }, calls: [] }, { counts: {}, calls: [birdieCall] }];
    expect(containsHoganBirdieMurphy({ players })).toBe(false);
  });
});
