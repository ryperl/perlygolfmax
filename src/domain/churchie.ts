import type { CourseHole } from './catalog.js';
import type { GamePlayerResult, GameUnavailableReason, RoundGameResult } from './games.js';
import type { Scorecard } from './scoring.js';
import { calculateDotSettlement } from './dot-settlement.js';
import type { InternalGameSettlement } from './dot-settlement.js';
import type { DotSpecialReview, DotsHoleRecord, DotsSpecialSelection, DotsRotationStart } from './dots.js';
import type { DotAward } from './dot-context.js';
import type { RoundGroup } from './setup.js';
import { calculateChurchieV3Results } from './churchie-v3.js';
import { sameDotsRecords } from './game-declarations.js';
import { countedDotsRecord, keepsUncountedDotsClaims } from './dots.js';
import type { GameHandicapSettings } from './game-handicaps.js';
export { churchieDotsDefinition as churchyDotsDefinition, churchieV3Context as churchyV3Context, churchieV3Records as churchyV3Records, churchieV3RecordsMatchGame as churchyV3RecordsMatchGame } from './churchie-v3.js';

interface CommonChurchieGameDefinition extends GameHandicapSettings {
  readonly id: string;
  readonly name: string;
  readonly kind: 'churchy';
  readonly basis: 'net';
  readonly groupNumber: number;
  readonly playerIds: readonly string[];
  readonly amountPerDotMinor: number;
  readonly currency: 'USD';
  readonly format?: never;
  readonly teams?: never;
  readonly preset?: never;
  readonly points?: never;
  readonly handicapAllowancePercent?: never;
}

export interface ChurchieGameDefinitionV3 extends CommonChurchieGameDefinition {
  readonly version: 3;
  readonly orderMode: 'tee' | 'approach';
  /**
   * The P1-P4 orders used before each order change made after scoring started, oldest first. Once present,
   * P1-P4 is `playerIds`; an approach receipt stays on the first hole but no longer sets the order.
   */
  readonly earlierOrders?: readonly (readonly string[])[];
  readonly specials: readonly DotsSpecialSelection[];
}
export const defaultChurchieSpecialSelections: readonly DotsSpecialSelection[] = [
  { kind: 'paree', units: 1 }, { kind: 'murphy', units: 1 }, { kind: 'sandy', units: 1 },
  { kind: 'pully', units: 1 }, { kind: 'birdie', units: 2 }, { kind: 'eagle', units: 4 },
  { kind: 'dime', units: 1 }, { kind: 'kp', units: 1 }, { kind: 'blue-plate', units: 1 },
  { kind: 'sweep', units: 1 }, { kind: 'other', units: 1 },
];
/** Churchie games are version 3 only; versions 1 and 2 were retired on 2026-12-13. */
export type ChurchieGameDefinition = ChurchieGameDefinitionV3;

/** The game revision binds a special edit to the saved game and order, not an award supplied by a client. */
export interface ChurchieSpecialsV3 extends DotsHoleRecord { readonly version: 3 }
export type ChurchieSpecials = ChurchieSpecialsV3;

export function emptyChurchieSpecials(game: ChurchieGameDefinition, gameEtag: string): ChurchieSpecials {
  return { version: 3, gameId: game.id, gameEtag, number: 1, players: [], contests: [] };
}

function rotationMatchesGame(value: ChurchieSpecials, game: ChurchieGameDefinition): boolean {
  if (!value.rotation) return true;
  if (game.orderMode === 'tee') return false;
  const ids = value.rotation.playerIds;
  return ids.length === 4 && new Set(ids).size === 4 && ids.every((id) => game.playerIds.includes(id));
}

export function churchieSpecialsMatchGame(value: ChurchieSpecials, game: ChurchieGameDefinition): boolean {
  if (value.gameId !== game.id) return false;
  if (!rotationMatchesGame(value, game)) return false;
  if (new Set(value.players.map((player) => player.playerId)).size !== value.players.length) return false;
  const offered = (kind: string) => game.specials.some((special) => special.kind === kind);
  return value.players.every((player) => game.playerIds.includes(player.playerId)
      && Object.entries(player.counts).every(([kind, count]) => Number.isSafeInteger(count) && count >= 0 && offered(kind))
      && player.calls.every((call) => offered(call.kind)))
    && value.contests.every((contest) => (!contest.winnerId || game.playerIds.includes(contest.winnerId))
      && (!contest.secondId || game.playerIds.includes(contest.secondId)));
}

export type ChurchiePair = readonly [string, string];
export type ChurchieLaneStatus = 'won' | 'tied' | 'pending' | 'unavailable';
export interface ChurchieLane {
  readonly status: ChurchieLaneStatus;
  readonly winners: readonly string[];
  readonly dots: number | null;
  readonly carry: number | null;
}
export interface ChurchieAward {
  readonly special: string;
  readonly playerId: string | null;
  readonly outcome: 'made' | 'missed' | 'ineligible';
  readonly winners: readonly string[];
  readonly dots: number;
}
export interface ChurchieHoleReceipt {
  readonly number: number;
  readonly stake: number;
  readonly pairs: readonly ChurchiePair[];
  readonly high: ChurchieLane;
  readonly low: ChurchieLane;
  readonly specials: readonly ChurchieAward[];
  readonly specialStatus: 'complete' | 'pending' | 'unavailable';
  readonly dotStatus: 'complete' | 'partial' | 'pending' | 'unavailable';
  readonly awards: readonly { readonly playerId: string; readonly dots: number | null }[];
}
export interface ChurchieResults {
  readonly reviewRequired?: readonly DotSpecialReview[];
  readonly awards?: readonly DotAward[];
  readonly order?: DotsRotationStart;
  readonly internalSettlement?: InternalGameSettlement;
  readonly holes: readonly ChurchieHoleReceipt[];
  readonly status: 'complete' | 'in-progress' | 'unavailable';
  readonly unawardedHigh: number | null;
  readonly unawardedLow: number | null;
  readonly settlement: readonly {
    readonly playerId: string;
    readonly paysMinor: number | null;
    readonly collectsMinor: number | null;
  }[];
}
export interface ChurchiePlayerInput {
  readonly playerId: string;
  readonly displayName: string;
  readonly layout: readonly CourseHole[];
  readonly handicap: number | null | GameUnavailableReason;
}

/**
 * Churchie extras as the game's current specials count them. A special switched off after scoring starts
 * keeps its saved claims on the card, untouched, but they are not counted until it is switched back on.
 * Returns the same value when nothing is switched off.
 */
export function countedChurchieSpecials<T extends ChurchieSpecials>(value: T, game: ChurchieGameDefinition): T;
export function countedChurchieSpecials(value: ChurchieSpecials, game: ChurchieGameDefinition): ChurchieSpecials {
  if (value.gameId !== game.id) return value;
  return countedDotsRecord(value, game);
}

/** True when the extras claim a special that the game currently has switched off. */
export function hasUncountedChurchieClaims(value: ChurchieSpecials, game: ChurchieGameDefinition): boolean {
  return countedChurchieSpecials(value, game) !== value;
}

/**
 * True when `next` keeps each switched-off claim exactly as `saved` has it, or clears it. Those claims were
 * checked when they were saved and count again if the special is switched back on, so a write may never
 * add or change them while they are not counted.
 */
export function keepsUncountedChurchieClaims(next: ChurchieSpecials | undefined, saved: ChurchieSpecials | undefined,
  game: ChurchieGameDefinition): boolean {
  if (!next || next.gameId !== game.id) return true;
  const savedRecord = saved?.gameId === game.id ? saved : undefined;
  return keepsUncountedDotsClaims(next, savedRecord, game);
}

/** The cards with each hole's Churchie extras for `game` reduced to what the game currently counts. */
export function churchieCountedCards(cards: readonly Scorecard[], game: ChurchieGameDefinition): readonly Scorecard[] {
  return cards.map((card) => {
    if (!card.holes.some((hole) => hole.score.churchy !== undefined
      && hasUncountedChurchieClaims(hole.score.churchy, game))) return card;
    return { ...card, holes: card.holes.map((hole) => {
      const extras = hole.score.churchy;
      if (!extras) return hole;
      return { ...hole, score: { ...hole.score, churchy: countedChurchieSpecials(extras, game) } };
    }) };
  });
}

export function sameChurchieSpecials(a: ChurchieSpecials | undefined, b: ChurchieSpecials | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return sameDotsRecords([a], [b]);
}

function exactSum(values: readonly number[]): number | null {
  const total = values.reduce((sum, value) => sum + BigInt(value), 0n);
  return total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : null;
}

export function calculateChurchieInternalSettlement(game: ChurchieGameDefinitionV3,
  players: readonly GamePlayerResult[], holes: readonly ChurchieHoleReceipt[], status: ChurchieResults['status']): InternalGameSettlement {
  return calculateDotSettlement({
    groupNumber: game.groupNumber, gameIds: [game.id], stakeMinor: game.amountPerDotMinor,
    complete: status === 'complete', unavailable: status === 'unavailable',
    players: players.map((player) => {
      const known = holes.filter((hole) => hole.awards.find((award) => award.playerId === player.playerId)?.dots != null
        || hole.specials.some((award) => award.winners.includes(player.playerId) && award.dots > 0));
      return { playerId: player.playerId, displayName: player.displayName,
        baseDots: known.length ? exactSum(known.flatMap((hole) => [
          hole.high.winners.includes(player.playerId) ? hole.high.dots ?? 0 : 0,
          hole.low.winners.includes(player.playerId) ? hole.low.dots ?? 0 : 0])) : null,
        specialDots: known.length ? exactSum(known.flatMap((hole) =>
          hole.specials.filter((award) => award.winners.includes(player.playerId)).map((award) => award.dots))) : null };
    }),
  });
}

export function calculateChurchieResults(game: ChurchieGameDefinition, inputs: readonly ChurchiePlayerInput[],
  cards: readonly Scorecard[], groupValid = true, groups: readonly RoundGroup[] = [],
  defaultLayout: readonly CourseHole[] = [], stringRulesVersion: 1 | 2 = 2): RoundGameResult {
  return calculateChurchieV3Results(game, inputs, cards, groups, defaultLayout, groupValid, stringRulesVersion);
}
