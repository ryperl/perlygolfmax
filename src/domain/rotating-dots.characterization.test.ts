/**
 * Characterization tests: they record what rotating Dots (Sixes and 3s inside a Dots game,
 * versions 2 and 3) calculates today, so moving the shared partner rotation into its own module
 * for the top-level Sixes game cannot change a saved Dots game's results or money. The snapshot
 * was generated from the code before that change. If one of these fails, rotating Dots changed:
 * find out why before updating the snapshot.
 */
import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition, DotsHoleRecord } from './dots.js';
import { dotsRotationContext } from './dots.js';
import { dotsInputFromScores } from './game-declarations.js';
import { calculateInternalSettlements } from './internal-games.js';
import { matchGamesFixture } from './match-games.test-support.js';
import type { HoleScore, Scorecard } from './scoring.js';
import { calculateGameResults } from './stableford.js';
import { strokeGameId } from './stroke-games.test-support.js';

/** A fixed, varied scoring pattern: birdies, bogeys, a double, and one pickup per golfer. */
function variedScore(playerIndex: number, holeNumber: number): HoleScore {
  if (holeNumber === 7 + playerIndex) return { kind: 'picked-up' };
  const pattern = [4, 3, 5, 4, 6, 4, 3, 5, 4];
  const strokes = pattern[(holeNumber + playerIndex * 2) % pattern.length] ?? 4;
  return { kind: 'strokes', strokes };
}

/** Gives each golfer a different handicap so net High/Low has something to do. */
function withHandicaps<T extends ReturnType<typeof matchGamesFixture>['snapshot']>(snapshot: T): T {
  const values = ['2.4', '9.8', '15.1', '21.7'];
  return {
    ...snapshot,
    players: snapshot.players.map((player, index) => ({
      ...player,
      handicapIndex: { ...player.handicapIndex, value: values[index] ?? '0' },
    })),
  };
}

type Rotating = Extract<DotsGameDefinition, { readonly mode: 'rotating' }>;

function rotatingGames(ids: readonly string[]): readonly Rotating[] {
  const shared = { kind: 'dots', mode: 'rotating', groupNumber: 1, playerIds: ids, stakeMinor: 100,
    specials: [{ kind: 'birdie', units: 1 }, { kind: 'sandy', units: 1 }] } as const;
  return [
    { ...shared, id: strokeGameId(2001), name: 'Legacy 3s with High/Low', version: 2, rotationHoles: 3,
      highLow: { version: 1, handicapRule: 'group-low-v1' } },
    { ...shared, id: strokeGameId(2002), name: 'Legacy Sixes specials only', version: 2, rotationHoles: 6 },
    { ...shared, id: strokeGameId(2003), name: 'Sixes tee flip', version: 3, rotationHoles: 6, orderMode: 'tee-flip',
      highLow: { version: 2, handicapRule: 'full-course-v1' } },
    { ...shared, id: strokeGameId(2004), name: '3s approach rank', version: 3, rotationHoles: 3, orderMode: 'approach',
      highLow: { version: 2, handicapRule: 'group-low-v1' } },
  ];
}

/** Puts each game's P1-P4 receipt on the group-first card at `receiptHole`, in a fixed shuffled order. */
function cardsWithReceipts(cards: readonly Scorecard[], ids: readonly string[], games: readonly Rotating[],
  receiptHole: number | null, recordedLate = false): readonly Scorecard[] {
  const anchor = ids[0];
  const order = [ids[2], ids[0], ids[3], ids[1]].filter((id): id is string => id !== undefined);
  return cards.map((card, playerIndex) => ({ ...card, holes: card.holes.map((hole) => {
    const score = variedScore(playerIndex, hole.number);
    if (card.playerId !== anchor || hole.number !== receiptHole) return { ...hole, score };
    const dots = games.map((game): DotsHoleRecord => ({ number: hole.number, gameId: game.id,
      gameEtag: 'fictional-game-revision', players: [], contests: [],
      rotation: { playerIds: order, ...(recordedLate ? { recordedLate: true as const } : {}) } }));
    return { ...hole, score: { ...score, dots } };
  }) }));
}

function capture(receiptHole: number | null, startingHole: number, recordedLate = false) {
  const f = matchGamesFixture();
  const games = rotatingGames(f.ids);
  const groups = f.snapshot.groups.map((group) => ({ ...group, startingHole }));
  const snapshot = { ...withHandicaps(f.snapshot), groups };
  const cards = cardsWithReceipts(f.cards, f.ids, games, receiptHole, recordedLate);
  const results = calculateGameResults(games, snapshot, cards);
  const round = { ...f.round(cards, games), groups };
  const settlements = calculateInternalSettlements(games, results, round);
  const input = dotsInputFromScores({ ...round, cards });
  const rotations = games.map((game) => dotsRotationContext(game, input,
    cards.find((card) => card.playerId === f.ids[0])?.holes.flatMap((hole) => hole.score.dots ?? []) ?? []));
  return { results, settlements, rotations };
}

describe('rotating Dots results stay exactly as they were before the top-level Sixes game', () => {
  it('versions 2 and 3, tee flip and approach rank, from the first tee', () => {
    expect(capture(1, 1)).toMatchSnapshot();
  });

  it('a shotgun start on hole 10 with a late-recovered order', () => {
    expect(capture(10, 10, true)).toMatchSnapshot();
  });

  it('a missing order stays pending', () => {
    expect(capture(null, 1)).toMatchSnapshot();
  });
});
