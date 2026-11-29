/**
 * Characterization tests: they record what Dots linked to Nines and a plain Sixes game (Sixes and
 * 3s) calculate today, so letting Dots link to a Sixes game cannot change either one's results or
 * money. The snapshot was generated from the code before that change. If one of these fails, an
 * existing game changed: find out why before updating the snapshot.
 */
import { describe, expect, it } from 'vitest';
import type { DotsGameDefinition } from './dots.js';
import type { RoundGameDefinition } from './games.js';
import { calculateInternalSettlements } from './internal-games.js';
import { matchGamesFixture } from './match-games.test-support.js';
import type { NinesGameDefinition } from './nines.js';
import type { HoleScore, Scorecard } from './scoring.js';
import type { SixesGameDefinition } from './sixes.js';
import { strokeGameId } from './stroke-games.test-support.js';

/** A fixed, varied scoring pattern: birdies, bogeys, a double, and one pickup per golfer. */
function variedScore(playerIndex: number, holeNumber: number): HoleScore {
  if (holeNumber === 7 + playerIndex) return { kind: 'picked-up' };
  const pattern = [4, 3, 5, 4, 6, 4, 3, 5, 4];
  const strokes = pattern[(holeNumber + playerIndex * 2) % pattern.length] ?? 4;
  return { kind: 'strokes', strokes };
}

/** Adds one game's records to the group-first golfer's card on the given holes. */
function onAnchor(cards: readonly Scorecard[], anchor: string,
  extra: (holeNumber: number) => Partial<HoleScore>): readonly Scorecard[] {
  return cards.map((card, playerIndex) => ({
    ...card,
    holes: card.holes.map((hole) => ({ ...hole, score: { ...variedScore(playerIndex, hole.number),
      ...(card.playerId === anchor ? extra(hole.number) : {}) } as HoleScore })),
  }));
}

function settle(f: ReturnType<typeof matchGamesFixture>, cards: readonly Scorecard[],
  games: readonly RoundGameDefinition[]) {
  const round = f.round(cards, games);
  return { results: round.games?.results, settlements: calculateInternalSettlements(games, round.games?.results ?? [], round) };
}

describe('linked and point games stay exactly as they were before Dots could link to Sixes', () => {
  it('Dots linked to Nines, including the combined settlement', () => {
    const f = matchGamesFixture(3);
    const [a = '', b = '', c = ''] = f.ids;
    const nines: NinesGameDefinition = { id: strokeGameId(2100), name: 'Fictional Nines', kind: 'nines', version: 1,
      basis: 'gross', groupNumber: 1, playerIds: [a, b, c], stakeMinor: 50 };
    const dots: DotsGameDefinition = { id: strokeGameId(2101), name: 'Fictional linked Dots', kind: 'dots', version: 1,
      groupNumber: 1, playerIds: [a, b, c], mode: 'linked', linkedGameId: nines.id,
      specials: [{ kind: 'sandy', units: 1 }, { kind: 'walk', units: 1 }, { kind: 'birdie', units: 1 }] };
    const cards = onAnchor(f.cards, a, (number) => number > 2 ? {} : { dots: [{ number, gameId: dots.id,
      gameEtag: 'fictional-game-revision', players: [{ playerId: a, counts: number === 1 ? { sandy: 1 } : { walk: 1 },
        calls: [] }], contests: [] }] });
    expect(settle(f, cards, [nines, dots])).toMatchSnapshot();
  });

  it('plain Sixes and 3s, gross and net SO, with and without Sweep and stake', () => {
    const f = matchGamesFixture();
    const [a = ''] = f.ids;
    const sixes: SixesGameDefinition = { id: strokeGameId(2200), name: 'Fictional Sixes', kind: 'sixes', version: 1,
      basis: 'gross', groupNumber: 1, playerIds: f.ids, rotationHoles: 6, orderMode: 'tee-flip', highLowSweep: true,
      stakeMinor: 100 };
    const threes: SixesGameDefinition = { ...sixes, id: strokeGameId(2201), name: 'Fictional 3s', rotationHoles: 3,
      orderMode: 'approach', highLowSweep: false, stakeMinor: null, basis: 'net', handicapRule: 'group-low-v1' };
    const receipt = (game: SixesGameDefinition) => ({ number: 1, gameId: game.id, gameEtag: 'fictional-game-revision',
      order: { playerIds: [...f.ids].reverse() } });
    const cards = onAnchor(f.cards, a, (number) => number === 1 ? { sixes: [receipt(sixes), receipt(threes)] } : {});
    expect(settle(f, cards, [sixes])).toMatchSnapshot();
    expect(settle(f, cards, [threes])).toMatchSnapshot();
  });
});
