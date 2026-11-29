import type { DotsGameDefinition } from './dots.js';
import type { RoundGameDefinition } from './games.js';
import { calculateInternalSettlements } from './internal-games.js';
import { matchGamesFixture } from './match-games.test-support.js';
import type { HoleScore, RoundScores, Scorecard } from './scoring.js';
import type { SixesGameDefinition, SixesHoleRecord } from './sixes.js';
import { strokeGameId } from './stroke-games.test-support.js';

/**
 * A fictional foursome playing Sixes (or 3s) at USD 1.00 per point with a linked Dots game.
 * Everyone shoots par, so every High and Low ties. The tee flip order A, B, C, D is saved on hole 1,
 * so A + B play C + D first; golfer A declares two Sandies on hole 1, shared with partner B.
 */
export function sixesLinkedRound(options: { readonly sixesLinkedDots?: boolean; readonly rotationHoles?: 3 | 6;
  readonly order?: boolean } = {}) {
  const f = matchGamesFixture(4);
  const [a = '', b = '', c = '', d = ''] = f.ids;
  const rotationHoles = options.rotationHoles ?? 6;
  const sixes: SixesGameDefinition = { id: strokeGameId(1700), name: rotationHoles === 3 ? 'Fictional 3s' : 'Fictional Sixes',
    kind: 'sixes', version: 1, basis: 'gross', groupNumber: 1, playerIds: f.ids, rotationHoles, orderMode: 'tee-flip',
    highLowSweep: true, stakeMinor: 100 };
  const dots: DotsGameDefinition = { id: strokeGameId(1800), name: 'Fictional Dots', kind: 'dots', version: 1,
    groupNumber: 1, playerIds: f.ids, mode: 'linked', linkedGameId: sixes.id, specials: [{ kind: 'sandy', units: 1 }] };
  const order: SixesHoleRecord = { number: 1, gameId: sixes.id, gameEtag: 'fictional-game-revision',
    order: { playerIds: [a, b, c, d] } };
  const cards = f.cards.map((card): Scorecard => ({ ...card, holes: card.holes.map((hole) => {
    if (card.playerId !== a || hole.number !== 1) return hole;
    const dotsRecord = { number: 1, gameId: dots.id, gameEtag: 'fictional-game-revision',
      players: [{ playerId: a, counts: { sandy: 2 }, calls: [] }], contests: [] };
    return { ...hole, score: { ...hole.score, ...(options.order === false ? {} : { sixes: [order] }),
      dots: [dotsRecord] } as HoleScore };
  }) }));
  const games: readonly RoundGameDefinition[] = [sixes, dots];
  const base = f.round(cards, games);
  const round: RoundScores = { ...base, setupLocked: false,
    ...(options.sixesLinkedDots === false ? {} : { sixesLinkedDots: true as const }),
    internalSettlements: calculateInternalSettlements(games, base.games?.results ?? [], base) };
  return { f, a, b, c, d, sixes, dots, order, round };
}
