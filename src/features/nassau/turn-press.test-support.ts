import type { NassauGameDefinition, NassauHoleRecord, NassauTurnPress } from '../../domain/nassau';
import { calculateNassau } from '../../domain/nassau';
import type { Scorecard } from '../../domain/scoring';
import { strokeGameFixture, strokeGameId } from '../../domain/stroke-games.test-support';

export interface TurnPressOptions {
  /** Holes scored, counted in playing order from the group's starting hole. */
  readonly playedThrough?: number;
  readonly startingHole?: number;
  /** Saves the turn press on the second nine's first hole. */
  readonly pressed?: boolean;
  /** After the turn press is saved, a correction halves the one first-nine hole golfer 1 won. */
  readonly corrected?: boolean;
  /** Golfer 1 also wins the first nine's second hole, so golfer 2 is 2 down and cannot turn-press. */
  readonly twoDown?: boolean;
  /** Golfer 2 wins the second nine's first hole, so the second nine has a winner and money to show. */
  readonly secondNineWin?: boolean;
}

/** The hole numbers in playing order for a group teeing off on `startingHole`. */
function playingOrder(startingHole: number): readonly number[] {
  const printed = Array.from({ length: 18 }, (_, index) => index + 1);
  const start = printed.indexOf(startingHole);
  return [...printed.slice(start), ...printed.slice(0, start)];
}

/**
 * A fictional $5 / $5 / $10 singles Nassau with the turn press. Golfer 1 wins the first played hole and every other
 * hole is halved, so golfer 2 (side B) is exactly 1 down at the turn.
 */
export function turnPressNassau(options: TurnPressOptions = {}) {
  const startingHole = options.startingHole ?? 1;
  const base = strokeGameFixture(18, 2);
  const snapshot = { ...base.snapshot, groups: base.snapshot.groups.map((group) => ({ ...group, startingHole })) };
  const order = playingOrder(startingHole);
  const game: NassauGameDefinition = {
    id: strokeGameId(970), name: 'Fictional Turn Nassau', kind: 'nassau', version: 1, basis: 'gross', groupNumber: 1,
    variant: 'singles', automaticPresses: false, turnPress: 'one-down-v1',
    sides: base.cards.map((card, index) => ({ id: strokeGameId(971 + index), name: `Side ${index === 0 ? 'A' : 'B'}`,
      playerIds: [card.playerId] })),
    stakes: { currency: 'USD', frontMinor: 500, backMinor: 500, overallMinor: 1000 },
  };
  const golferOneWins = options.twoDown === true ? order.slice(0, 2) : order.slice(0, 1);
  const golferTwoWins = options.secondNineWin === true ? order.slice(9, 10) : [];
  function scored(wins: readonly number[], playedThrough: number): readonly Scorecard[] {
    const played = order.slice(0, playedThrough);
    return base.cards.map((card, index) => ({ ...card, holes: card.holes.map((hole) => {
      if (!played.includes(hole.number)) return { ...hole, score: { kind: 'unplayed' as const } };
      const golferOneLoses = index === 0 && golferTwoWins.includes(hole.number);
      const loses = golferOneLoses || (index === 1 && wins.includes(hole.number));
      return { ...hole, score: { kind: 'strokes' as const, strokes: loses ? 5 : 4 } };
    }) }));
  }
  const playedThrough = options.playedThrough ?? 9;
  const atTurn = calculateNassau(game, snapshot, scored(golferOneWins, 9));
  const option = atTurn.turnPressOptions?.[0];
  const press: NassauTurnPress | undefined = option && { id: strokeGameId(990), ...option };
  const records: NassauHoleRecord[] = [];
  if (options.pressed === true && press) {
    records.push({ number: press.startHole, gameId: game.id, gameEtag: 'fictional-game-revision', outcomes: [],
      presses: [], turnPresses: [press] });
  }
  const wins = options.corrected === true ? [] : golferOneWins;
  const cards = scored(wins, playedThrough);
  const result = calculateNassau(game, snapshot, cards, records);
  return { snapshot, game, cards, records, press, result, secondNineStart: order[9] ?? 10 };
}
