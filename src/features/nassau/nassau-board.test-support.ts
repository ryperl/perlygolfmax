import type { NassauGameDefinition } from '../../domain/nassau';
import { calculateNassau } from '../../domain/nassau';
import { strokeGameFixture, strokeGameId } from '../../domain/stroke-games.test-support';

/**
 * Who wins each hole in the fictional pressing match: 1 for golfer 1, 0 for a halve. Golfer 1 goes 2 up after
 * hole 2, so automatic presses start on 3, 9, 15, 17 and 18, like a real lopsided round.
 */
export const pressingPattern = [1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1] as const;

/** A fictional $5 singles Nassau with automatic presses, scored from `pressingPattern` through `playedThrough`. */
export function pressingNassau(playedThrough = 18) {
  const f = strokeGameFixture(18, 2);
  const game: NassauGameDefinition = {
    id: strokeGameId(960), name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'gross', groupNumber: 1,
    variant: 'singles', automaticPresses: true, playOrder: 'shared-group-v1',
    sides: f.cards.map((card, index) => ({ id: strokeGameId(961 + index), name: `Side ${index === 0 ? 'A' : 'B'}`,
      playerIds: [card.playerId] })),
    stakes: { currency: 'USD', frontMinor: 500, backMinor: 500, overallMinor: 500 },
  };
  const cards = f.cards.map((card, index) => ({ ...card, holes: card.holes.map((hole) => {
    if (hole.number > playedThrough) return { ...hole, score: { kind: 'unplayed' as const } };
    const loses = index === 1 && pressingPattern[hole.number - 1] === 1;
    return { ...hole, score: { kind: 'strokes' as const, strokes: loses ? 5 : 4 } };
  }) }));
  const result = calculateNassau(game, f.snapshot, cards);
  return { f, game, cards, result };
}
