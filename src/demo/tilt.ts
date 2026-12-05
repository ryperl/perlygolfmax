import type { TiltHoleInput, TiltRoundInput, TiltScore } from '../domain/tilt';
import type { TiltEventInput } from '../domain/tilt-standings';

/**
 * A fictional five-round Tilt event: rounds 1 and 2 are complete, round 3 is on the back nine, and rounds 4 and 5
 * are not played yet. Every name, handicap and score is invented.
 */

const pars: readonly number[] = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const strokeIndexes: readonly number[] = [7, 3, 15, 1, 11, 17, 5, 9, 13, 8, 16, 2, 10, 4, 18, 12, 6, 14];

const golfers = [
  { playerId: 'golfer-01', displayName: 'Alex Fairway', courseHandicap: 4 },
  { playerId: 'golfer-02', displayName: 'Blake Birdie', courseHandicap: 9 },
  { playerId: 'golfer-03', displayName: 'Casey Green', courseHandicap: 14 },
  { playerId: 'golfer-04', displayName: 'Devon Links', courseHandicap: 18 },
  { playerId: 'golfer-05', displayName: 'Ellis Putter', courseHandicap: 22 },
  { playerId: 'golfer-06', displayName: 'Finley Bunker', courseHandicap: 11 },
] as const;

/** Gross strokes over par for each hole; `P` is a pickup. Rows follow `golfers`, one string per round. */
type Card = string;
const P = 'P';

const roundCards: readonly (readonly Card[])[] = [
  [
    '0 1 0 0 1 -1 0 1 0 0 0 1 0 1 0 0 -1 0',
    '1 0 1 1 0 0 1 -1 0 1 1 0 1 0 1 1 0 1',
    '1 1 0 2 1 1 0 1 1 1 0 1 2 1 0 1 1 1',
    '2 1 1 1 0 1 2 1 1 0 1 2 1 1 1 2 0 1',
    '2 1 2 1 1 2 1 2 1 1 P 1 2 1 1 1 2 1',
    '1 0 1 1 0 1 0 1 0 1 0 1 0 1 1 0 1 1',
  ],
  [
    '0 0 1 0 0 0 -1 0 1 0 1 0 0 0 0 1 0 0',
    '0 1 0 1 1 0 0 1 0 0 1 1 0 1 0 1 0 0',
    '1 0 1 1 2 0 1 1 0 2 1 0 1 1 1 1 0 2',
    '1 1 2 0 1 1 1 2 1 1 1 1 2 0 1 1 1 1',
    '1 2 1 1 P 1 1 1 2 1 1 2 1 1 1 2 1 1',
    '0 0 1 1 0 0 1 0 1 1 0 0 1 1 0 0 1 0',
  ],
  [
    '0 0 0 1 0 0 0 1 0 0 1',
    '1 0 0 0 1 0 -1 0 1 0 0 0',
    '1 1 0 1 1 1 0 1 1 2',
    '1 1 1 1 2 1 1 0 1 1 1 1',
    '2 1 1 1 1 2 1 1 2 1',
    '0 1 0 1 1 0 0 1 0 1 0',
  ],
];

const roundNames = ['Windward Dunes', 'Cypress Hollow', 'Saltwater Links', 'The Sandpiper', 'Windward Dunes'];

function scoreFor(entry: string | undefined, par: number): TiltScore {
  if (entry === undefined) return { kind: 'unplayed' };
  if (entry === P) return { kind: 'unfinished' };
  return { kind: 'strokes', strokes: par + Number(entry) };
}

function holesFor(card: Card | undefined): readonly TiltHoleInput[] {
  const entries = card ? card.split(' ') : [];
  return pars.map((par, index) => ({
    number: index + 1,
    par,
    strokeIndex: strokeIndexes[index] ?? index + 1,
    score: scoreFor(entries[index], par),
  }));
}

function roundFor(name: string, index: number): TiltRoundInput {
  const cards = roundCards[index] ?? [];
  return {
    roundId: `round-0${String(index + 1)}`,
    name: `Round ${String(index + 1)}: ${name}`,
    players: golfers.map((golfer, golferIndex) => ({
      playerId: golfer.playerId,
      courseHandicap: golfer.courseHandicap,
      holes: holesFor(cards[golferIndex]),
    })),
  };
}

export const demoTiltEvent: TiltEventInput = {
  roster: golfers.map((golfer) => ({ playerId: golfer.playerId, displayName: golfer.displayName })),
  rounds: roundNames.map(roundFor),
};
