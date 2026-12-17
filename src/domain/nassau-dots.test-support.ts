import type { DotsGameDefinition, NassauDotPrice } from './dots.js';
import type { RoundGameDefinition } from './games.js';
import { calculateInternalSettlements } from './internal-games.js';
import { matchGamesFixture } from './match-games.test-support.js';
import type { NassauGameDefinition, NassauSide, NassauVariant } from './nassau.js';
import type { HoleScore, RoundScores, Scorecard } from './scoring.js';
import { strokeGameId } from './stroke-games.test-support.js';

/** Fictional Nassau sides by format for golfers A, B, C, D. */
function sidesFor(variant: NassauVariant, [a = '', b = '', c = '', d = '']: readonly string[]): readonly NassauSide[] {
  const side = (index: number, playerIds: readonly string[]) => ({ id: strokeGameId(960 + index),
    name: `Side ${String.fromCharCode(65 + index)}`, playerIds });
  if (variant === 'singles') return [side(0, [a]), side(1, [b])];
  if (variant === 'three-way') return [side(0, [a]), side(1, [b]), side(2, [c])];
  if (variant === 'one-v-two') return [side(0, [a]), side(1, [b, c])];
  return [side(0, [a, b]), side(1, [c, d])];
}

export interface NassauLinkedRoundOptions {
  readonly variant?: NassauVariant;
  readonly price?: NassauDotPrice;
  readonly frontMinor?: number;
  /** False leaves out the API's `nassauDots` capability. */
  readonly nassauDots?: boolean;
  /** False leaves the round with only the Nassau, no linked Dots game yet. */
  readonly linked?: boolean;
}

/**
 * A fictional foursome in one playing group with a Nassau ($5 Front unless set) in the given format and a Dots game
 * linked to it. Everyone shoots par, so only declarations earn dots: golfer A declares one Sandy on hole 1.
 */
export function nassauLinkedRound(options: NassauLinkedRoundOptions = {}) {
  const f = matchGamesFixture(4);
  const [a = '', b = '', c = '', d = ''] = f.ids;
  const variant = options.variant ?? 'singles';
  const sides = sidesFor(variant, f.ids);
  const nassau: NassauGameDefinition = { ...f.nassau, variant, sides, playOrder: 'shared-group-v1',
    stakes: { currency: 'USD', frontMinor: options.frontMinor ?? 500, backMinor: 500, overallMinor: 1000 } };
  const dots: DotsGameDefinition = { id: strokeGameId(1900), name: 'Fictional Nassau Dots', kind: 'dots', version: 1,
    groupNumber: 1, playerIds: sides.flatMap((side) => side.playerIds), mode: 'linked', linkedGameId: nassau.id,
    nassauDotPrice: options.price ?? { kind: 'half-front' }, specials: [{ kind: 'sandy', units: 1 }] };
  const linked = options.linked !== false;
  const cards = f.cards.map((card): Scorecard => ({ ...card, holes: card.holes.map((hole) => {
    if (!linked || card.playerId !== a || hole.number !== 1) return hole;
    const record = { number: 1, gameId: dots.id, gameEtag: 'fictional-game-revision',
      players: [{ playerId: a, counts: { sandy: 1 }, calls: [] }], contests: [] };
    return { ...hole, score: { ...hole.score, dots: [record] } as HoleScore };
  }) }));
  const games: readonly RoundGameDefinition[] = linked ? [nassau, dots] : [nassau];
  const base = f.round(cards, games);
  const round: RoundScores = { ...base, setupLocked: false, nassauTurnPress: true, gameRemoval: true,
    gameHandicapRules: 1,
    ...(options.nassauDots === false ? {} : { nassauDots: true as const }),
    internalSettlements: calculateInternalSettlements(games, base.games?.results ?? [], base) };
  return { f, a, b, c, d, nassau, dots, round };
}
