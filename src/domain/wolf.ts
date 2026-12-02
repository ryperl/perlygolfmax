import type { CourseHole } from './catalog.js';
import type { GameScoreBasis, GameUnavailableReason } from './games.js';
import type { RoundGroup } from './setup.js';
import type { Scorecard } from './scoring.js';
import { groupStartingHole } from './round-navigation.js';
import { hasStrokeAllocation } from './tees.js';
import { handicapStrokesForHole } from './handicap-strokes.js';
import { calculateEarnedWolf } from './wolf-earned.js';
import type { DotAward, DotHoleContext, DotPrefixPoints } from './dot-context.js';
import { gameHandicap } from './game-handicaps.js';
import type { GameHandicapSettings } from './game-handicaps.js';

export interface WolfGameDefinition extends GameHandicapSettings {
  readonly id: string;
  readonly name: string;
  readonly kind: 'wolf';
  readonly version: 1 | 2;
  readonly stakeMinor?: number | null;
  readonly basis: GameScoreBasis;
  readonly groupNumber: number;
  readonly playerIds: readonly string[];
  readonly allowPig: boolean;
  readonly highLowSweep?: true;
  readonly orderMode?: 'first-tee-v1';
  /**
   * The Wolf rotations used before each order change made after scoring started, oldest first. Once present,
   * the rotation is `playerIds` in order, also for a first-tee game. Each saved choice keeps the order version
   * it was made under, so a choice whose Wolf has since changed is never counted for the new Wolf.
   */
  readonly earlierOrders?: readonly (readonly string[])[];
  readonly format?: never;
  readonly teams?: never;
  readonly preset?: never;
  readonly points?: never;
  readonly handicapAllowancePercent?: never;
}

export type WolfHoleChoice = {
  readonly gameId: string;
  readonly gameEtag: string;
  /** The game's order version when the choice was made; absent for the original order. */
  readonly orderVersion?: number;
} & (
  | { readonly mode: 'partner'; readonly partnerId: string }
  | { readonly mode: 'blind' | 'pig' | 'order'; readonly partnerId?: never }
);

export interface WolfOrderReceipt {
  readonly playerIds: readonly string[];
  readonly recordedLate?: true;
}
export type WolfHoleOutcome = 'scores' | 'wolf' | 'opponents' | 'halved';
export interface WolfHoleRecord {
  readonly number: number;
  readonly choice: WolfHoleChoice;
  readonly outcome?: WolfHoleOutcome;
  readonly recordedLate?: true;
  readonly comeback?: WolfComebackReceipt;
  readonly order?: WolfOrderReceipt;
}
export interface WolfComebackReceipt {
  readonly wolfId: string;
  readonly afterHoles: readonly number[];
  readonly totals: readonly { readonly playerId: string; readonly dots: number }[];
  readonly proof: string;
}
export interface WolfComebackState {
  readonly status: 'pending' | 'available' | 'saved' | 'unavailable';
  readonly receipt: WolfComebackReceipt | null;
  readonly changed: boolean;
  readonly reason?: string;
}
export interface WolfContestResult {
  readonly kind: 'high' | 'low';
  readonly status: 'won' | 'tied' | 'pending' | 'unavailable';
  readonly winner: 'wolf' | 'opponents' | null;
  readonly wolfScore: number | null;
  readonly opponentScore: number | null;
}
export type WolfUnavailableReason = GameUnavailableReason | 'uncaptured-handicap-index'
  | 'invalid-wolf-group' | 'invalid-wolf-choice' | 'arithmetic-range' | 'missing-numeric-ball' | 'invalid-stroke-score'
  | 'conflicting-sweep-configuration';
export interface WolfPlayerInput {
  readonly playerId: string;
  readonly displayName: string;
  readonly layout: readonly CourseHole[];
  readonly strokeAllocation: boolean | undefined;
  readonly handicap: number | null | WolfUnavailableReason;
}
export interface WolfRoundInput {
  readonly layout: readonly CourseHole[];
  readonly groups: readonly RoundGroup[];
  readonly players: readonly WolfPlayerInput[];
  readonly comebackPoints?: readonly DotPrefixPoints[];
  readonly comebackRequired?: boolean;
}
export interface WolfHoleResult {
  readonly number: number;
  readonly wolfId: string | null;
  readonly mode: Exclude<WolfHoleChoice['mode'], 'order'> | null;
  readonly wolfSide: readonly string[];
  readonly opponents: readonly string[];
  readonly status: 'pending' | 'unavailable' | 'tied' | 'won';
  readonly reason?: WolfUnavailableReason;
  readonly source: 'scores' | 'explicit';
  readonly winner: 'wolf' | 'opponents' | null;
  readonly wolfScore: number | null;
  readonly opponentScore: number | null;
  readonly stake: 1 | 2 | 3 | null;
  readonly transfers: readonly { readonly playerId: string; readonly dots: number }[];
  readonly recordedLate?: true;
  readonly contests?: readonly WolfContestResult[];
  /** The saved choice was made under an earlier order for a different Wolf, so it is not counted and needs review. */
  readonly earlierOrderChoice?: true;
}
export interface WolfPlayerLedger {
  readonly playerId: string;
  readonly displayName: string;
  readonly playingHandicap: number | null;
  readonly holesScored: number;
  readonly totalHoles: number;
  readonly status: 'complete' | 'in-progress' | 'unavailable';
  readonly dotsWon: number | null;
  readonly dotsLost: number | null;
  readonly balance: number | null;
}
export interface WolfResults {
  readonly status: 'complete' | 'in-progress' | 'unavailable';
  readonly reason?: WolfUnavailableReason;
  readonly holes: readonly WolfHoleResult[];
  readonly players: readonly WolfPlayerLedger[];
  readonly rulesVersion?: 2;
  readonly awards?: readonly DotAward[];
  readonly contexts?: readonly DotHoleContext[];
  readonly comeback?: WolfComebackState;
}

export function sameWolfChoice(left: WolfHoleChoice | undefined, right: WolfHoleChoice | undefined): boolean {
  return left === undefined || right === undefined ? left === right
    : left.gameId === right.gameId && left.gameEtag === right.gameEtag
      && left.mode === right.mode && left.partnerId === right.partnerId && left.orderVersion === right.orderVersion;
}

/** How many times the Wolf order changed after scoring started: 0 for the original order. */
export function wolfOrderVersion(game: Pick<WolfGameDefinition, 'earlierOrders'>): number {
  return game.earlierOrders?.length ?? 0;
}

export function wolfOrder(
  game: WolfGameDefinition, round: Pick<WolfRoundInput, 'layout' | 'groups'>, records: readonly WolfHoleRecord[],
): WolfOrderReceipt | null {
  // After an order change the rotation is the saved player order, even for a first-tee game.
  if (!game.orderMode || wolfOrderVersion(game) > 0) return { playerIds: game.playerIds };
  const first = groupStartingHole(round.groups.find((group) => group.number === game.groupNumber), round.layout);
  const receipts = records.filter((record) => record.choice.gameId === game.id && record.order !== undefined);
  const record = receipts[0], order = record?.order;
  return receipts.length === 1 && record?.number === first && order?.playerIds.length === 4
    && new Set(order.playerIds).size === 4 && order.playerIds.every((id) => game.playerIds.includes(id))
    ? order : null;
}

/** The rotation in use at an order version: an earlier one from the game's history, or the current one. */
function rotationAt(game: WolfGameDefinition, round: Pick<WolfRoundInput, 'layout' | 'groups'>,
  records: readonly WolfHoleRecord[], version: number): WolfOrderReceipt | null {
  const earlier = game.earlierOrders?.[version];
  if (earlier) return { playerIds: earlier };
  return wolfOrder(game, round, records);
}

/** The rotation Wolf for a hole, under the current order or, when given, an earlier order version. */
export function wolfForHole(game: WolfGameDefinition, round: Pick<WolfRoundInput, 'layout' | 'groups'>, number: number,
  records: readonly WolfHoleRecord[] = [], version = wolfOrderVersion(game)): string | null {
  const group = round.groups.find((entry) => entry.number === game.groupNumber);
  const start = groupStartingHole(group, round.layout);
  const holes = [...round.layout].sort((a, b) => a.number - b.number);
  const first = holes.findIndex((hole) => hole.number === start), current = holes.findIndex((hole) => hole.number === number);
  const order = rotationAt(game, round, records, version);
  return first < 0 || current < 0 || !order ? null
    : order.playerIds[((current - first + holes.length) % holes.length) % 4] ?? null;
}

/**
 * True when a saved choice was made under an earlier order for a different rotation Wolf than the hole has now.
 * It stays on the card but is not counted, and the hole may be declared again. Only rotation holes can be
 * affected: the final two holes of earned Wolf follow the saved comeback Wolf.
 */
export function isEarlierOrderChoice(game: WolfGameDefinition, round: Pick<WolfRoundInput, 'layout' | 'groups'>,
  records: readonly WolfHoleRecord[], record: WolfHoleRecord): boolean {
  if (record.choice.mode === 'order') return false;
  const version = record.choice.orderVersion ?? 0;
  if (version >= wolfOrderVersion(game)) return false;
  if (isComebackHole(game, round, record.number)) return false;
  return wolfForHole(game, round, record.number, records, version) !== wolfForHole(game, round, record.number, records);
}

/** True for the final two holes of earned Wolf's actual playing circuit, where the saved comeback Wolf plays. */
function isComebackHole(game: WolfGameDefinition, round: Pick<WolfRoundInput, 'layout' | 'groups'>, number: number): boolean {
  if (game.version !== 2) return false;
  const layout = [...round.layout].sort((a, b) => a.number - b.number);
  const group = round.groups.find((entry) => entry.number === game.groupNumber);
  const start = layout.findIndex((hole) => hole.number === groupStartingHole(group, layout));
  const circuit = start < 0 ? layout : [...layout.slice(start), ...layout.slice(0, start)];
  return circuit.slice(-2).some((hole) => hole.number === number);
}

/** True when two versions of a Wolf game list the same golfers in a different order. */
export function changesWolfOrder(previous: WolfGameDefinition, next: WolfGameDefinition): boolean {
  return previous.playerIds.length !== next.playerIds.length
    || previous.playerIds.some((playerId, index) => next.playerIds[index] !== playerId);
}

function sameOrders(left: readonly (readonly string[])[] | undefined, right: readonly (readonly string[])[] | undefined): boolean {
  return JSON.stringify(left ?? []) === JSON.stringify(right ?? []);
}

/** Why a saved earned Wolf game cannot replace `previous`, as far as its order goes. */
export type WolfOrderProblem = 'order-pending' | 'invalid-order-history';

/**
 * Checks the order history of an earned Wolf game saved after `previous`. Keeping the history means the
 * order did not change, so the golfers keep their saved order. Adding exactly the rotation in use until now
 * changes the order to the new `playerIds`; that needs scoring to have started and, for a first-tee game,
 * its order chosen on the first tee. A first-tee game's saved player order is not its rotation, so only the
 * history, never the player order alone, says that the order changed.
 */
export function wolfOrderProblem(previous: WolfGameDefinition, next: WolfGameDefinition,
  round: Pick<WolfRoundInput, 'layout' | 'groups'>, records: readonly WolfHoleRecord[], scoringStarted: boolean,
): WolfOrderProblem | null {
  if (sameOrders(previous.earlierOrders, next.earlierOrders)) {
    if (scoringStarted && changesWolfOrder(previous, next)) return 'invalid-order-history';
    return null;
  }
  if (!scoringStarted) return 'invalid-order-history';
  const current = wolfOrder(previous, round, records);
  if (!current) return 'order-pending';
  if (!sameOrders([...previous.earlierOrders ?? [], current.playerIds], next.earlierOrders)) return 'invalid-order-history';
  // A new history entry needs a new rotation; repeating the current one would only make choices look older.
  const sameRotation = current.playerIds.every((playerId, index) => next.playerIds[index] === playerId);
  if (sameRotation) return 'invalid-order-history';
  return null;
}

/**
 * Returns `next` ready to save after `previous`, where `next.playerIds` is the rotation the scorer chose. After
 * scoring starts, a new rotation adds the one in use until now to the history; choosing the current rotation
 * again keeps the saved game's player order.
 */
export function withWolfRotation(previous: WolfGameDefinition, next: WolfGameDefinition,
  round: Pick<WolfRoundInput, 'layout' | 'groups'>, records: readonly WolfHoleRecord[], scoringStarted: boolean,
): WolfGameDefinition {
  if (!scoringStarted) return next;
  const current = wolfOrder(previous, round, records);
  // With no order chosen yet there is nothing to change; the API refuses a new player order.
  if (current === null) return withEarlierOrders(next, previous.earlierOrders);
  const sameRotation = current.playerIds.every((playerId, index) => next.playerIds[index] === playerId);
  if (sameRotation) return withEarlierOrders({ ...next, playerIds: previous.playerIds }, previous.earlierOrders);
  return withEarlierOrders(next, [...previous.earlierOrders ?? [], current.playerIds]);
}

function withEarlierOrders(game: WolfGameDefinition, earlierOrders: WolfGameDefinition['earlierOrders']): WolfGameDefinition {
  if (earlierOrders?.length) return { ...game, earlierOrders };
  const { earlierOrders: _replaced, ...original } = game;
  void _replaced;
  return original;
}

export function wolfGroupMatchesRound(game: WolfGameDefinition, round: Pick<WolfRoundInput, 'layout' | 'groups'>): boolean {
  const group = round.groups.find((entry) => entry.number === game.groupNumber);
  return [9, 18].includes(round.layout.length) && group?.playerIds.length === 4 && game.playerIds.length === 4
    && new Set(game.playerIds).size === 4 && group.playerIds.every((id) => game.playerIds.includes(id))
    && round.layout.some((hole) => hole.number === groupStartingHole(group, round.layout));
}
function exact(value: bigint): number | null {
  return value < BigInt(Number.MIN_SAFE_INTEGER) || value > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(value);
}

function emptyHole(number: number, wolfId: string | null, reason?: WolfUnavailableReason): WolfHoleResult {
  return { number, wolfId, mode: null, wolfSide: [], opponents: [],
    status: reason ? 'unavailable' : 'pending', ...(reason ? { reason } : {}), source: 'scores',
    winner: null, wolfScore: null, opponentScore: null, stake: null, transfers: [] };
}

export function wolfTransfers(
  wolfSide: readonly string[], opponents: readonly string[], stake: 1 | 2 | 3, winner: 'wolf' | 'opponents' | null,
): readonly { readonly playerId: string; readonly dots: number }[] {
  if (!([1, 2].includes(wolfSide.length) && wolfSide.length + opponents.length === 4)
    || new Set([...wolfSide, ...opponents]).size !== 4) throw new Error('Invalid Wolf sides.');
  return [...wolfSide.map((playerId) => ({ playerId, dots: winner === null ? 0
    : (winner === 'wolf' ? 1 : -1) * opponents.length * stake })),
  ...opponents.map((playerId) => ({ playerId, dots: winner === null ? 0
    : (winner === 'opponents' ? 1 : -1) * wolfSide.length * stake }))];
}

export function calculateWolf(
  game: WolfGameDefinition, round: WolfRoundInput, cards: readonly Scorecard[], records: readonly WolfHoleRecord[],
): WolfResults {
  if (game.version === 2) return calculateEarnedWolf(game, round, cards, records);
  const layout = [...round.layout].sort((a, b) => a.number - b.number);
  const group = round.groups.find((entry) => entry.number === game.groupNumber);
  const players = game.playerIds.flatMap((id) => {
    const player = round.players.find((entry) => entry.playerId === id);
    return player ? [player] : [];
  });
  if (![9, 18].includes(layout.length) || !group || group.playerIds.length !== 4 || game.playerIds.length !== 4
    || new Set(layout.map((hole) => hole.number)).size !== layout.length
    || new Set(game.playerIds).size !== 4 || !group.playerIds.every((id) => game.playerIds.includes(id)) || players.length !== 4
    || !layout.some((hole) => hole.number === groupStartingHole(group, round.layout))
    || players.some((player) => player.layout.length !== layout.length
      || new Set(player.layout.map((hole) => hole.number)).size !== layout.length
      || player.layout.some((hole) => !layout.some((common) => common.number === hole.number)))) {
    return { status: 'unavailable', reason: 'invalid-wolf-group',
      holes: layout.map((hole) => emptyHole(hole.number, null, 'invalid-wolf-group')), players: [] };
  }
  const inputs = new Map(players.map((player) => [player.playerId, player]));
  const handicaps = new Map<string, number>();
  const captured = new Map<string, number>();
  let netReason: WolfUnavailableReason | undefined;
  if (game.basis === 'net') {
    for (const player of players) {
      if (typeof player.handicap !== 'number' || !Number.isSafeInteger(player.handicap)) {
        netReason = typeof player.handicap === 'string' ? player.handicap : 'missing-handicap-index';
        break;
      }
      if (!hasStrokeAllocation({ holes: player.layout, strokeAllocation: player.strokeAllocation === true })) {
        netReason = 'missing-stroke-index';
        break;
      }
      captured.set(player.playerId, player.handicap);
    }
    if (!netReason) {
      const minimum = Math.min(...captured.values());
      for (const [id, handicap] of captured) {
        const relative = game.handicapRule ? gameHandicap(game.handicapRule, id, round.players, round.groups)
          : exact(BigInt(handicap) - BigInt(minimum));
        if (typeof relative !== 'number') { netReason = relative ?? 'arithmetic-range'; break; }
        handicaps.set(id, relative);
      }
    }
  }
  const orphan = records.some((record) => !layout.some((hole) => hole.number === record.number));
  const holes = layout.map((hole): WolfHoleResult => {
    const wolfId = wolfForHole(game, round, hole.number, records);
    const entries = records.filter((record) => record.number === hole.number);
    if (!wolfId && game.orderMode) return emptyHole(hole.number, null);
    if (orphan || !wolfId || entries.length > 1) return emptyHole(hole.number, wolfId, 'invalid-wolf-choice');
    const record = entries[0];
    if (!record) return emptyHole(hole.number, wolfId);
    const choice = record.choice;
    if (choice.mode === 'order') return emptyHole(hole.number, wolfId);
    if (choice.gameId !== game.id || choice.mode === 'pig' && !game.allowPig
      || choice.mode === 'partner' && (choice.partnerId === wolfId || !game.playerIds.includes(choice.partnerId))) {
      return emptyHole(hole.number, wolfId, 'invalid-wolf-choice');
    }
    const wolfSide = choice.mode === 'partner' ? [wolfId, choice.partnerId] : [wolfId];
    const opponents = game.playerIds.filter((id) => !wolfSide.includes(id));
    const stake: 1 | 2 | 3 = choice.mode === 'pig' ? 3 : choice.mode === 'blind' ? 2 : 1;
    const base: WolfHoleResult = { ...emptyHole(hole.number, wolfId), mode: choice.mode, wolfSide, opponents, stake,
      ...(record.recordedLate ? { recordedLate: true } : {}) };
    if (record.outcome && record.outcome !== 'scores') {
      const winner = record.outcome === 'halved' ? null : record.outcome;
      return { ...base, status: winner === null ? 'tied' : 'won', source: 'explicit', winner,
        transfers: wolfTransfers(wolfSide, opponents, stake, winner) };
    }
    const raw = new Map(game.playerIds.map((id) => [id, cards.find((card) => card.playerId === id)?.holes.find((entry) => entry.number === hole.number)?.score]));
    if ([...raw.values()].some((score) => score === undefined)) return { ...base, status: 'unavailable', reason: 'missing-score-data' };
    if ([...raw.values()].some((score) => score?.kind === 'unplayed')) return base;
    if (netReason) return { ...base, status: 'unavailable', reason: netReason };
    const numeric = new Map<string, number>();
    for (const id of game.playerIds) {
      const score = raw.get(id);
      if (score?.kind !== 'strokes') continue;
      if (!Number.isSafeInteger(score.strokes) || score.strokes < 1) return { ...base, status: 'unavailable', reason: 'invalid-stroke-score' };
      const player = inputs.get(id), own = player?.layout.find((entry) => entry.number === hole.number);
      if (!player || !own) return { ...base, status: 'unavailable', reason: 'missing-score-data' };
      let received = 0;
      if (game.basis === 'net') {
        const handicap = handicaps.get(id);
        if (handicap === undefined) return { ...base, status: 'unavailable', reason: 'missing-handicap-index' };
        received = handicapStrokesForHole(handicap, own.allocation, player.layout.length);
      }
      const value = exact(BigInt(score.strokes) - BigInt(received));
      if (value === null) return { ...base, status: 'unavailable', reason: 'arithmetic-range' };
      numeric.set(id, value);
    }
    const scoresFor = (ids: readonly string[]) => ids.flatMap((id) => {
      const score = numeric.get(id); return score === undefined ? [] : [score];
    });
    const a = scoresFor(wolfSide), b = scoresFor(opponents);
    if (!a.length || !b.length) return { ...base, status: 'unavailable', reason: 'missing-numeric-ball' };
    const wolfScore = Math.min(...a), opponentScore = Math.min(...b);
    const winner = wolfScore === opponentScore ? null : wolfScore < opponentScore ? 'wolf' : 'opponents';
    return { ...base, status: winner === null ? 'tied' : 'won', winner, wolfScore, opponentScore,
      transfers: wolfTransfers(wolfSide, opponents, stake, winner) };
  });
  const unavailable = holes.some((hole) => hole.status === 'unavailable');
  const complete = holes.every((hole) => hole.status === 'won' || hole.status === 'tied');
  const status = unavailable ? 'unavailable' : complete ? 'complete' : 'in-progress';
  return {
    status, holes,
    players: players.map((player) => {
      const values = holes.flatMap((hole) => hole.transfers.filter((entry) => entry.playerId === player.playerId));
      const won = values.length ? values.reduce((sum, entry) => sum + Math.max(0, entry.dots), 0) : null;
      const lost = values.length ? values.reduce((sum, entry) => sum + Math.max(0, -entry.dots), 0) : null;
      return { playerId: player.playerId, displayName: player.displayName, playingHandicap: handicaps.get(player.playerId) ?? null,
        holesScored: values.length, totalHoles: layout.length, status,
        dotsWon: won, dotsLost: lost, balance: won === null || lost === null ? null : won - lost };
    }),
  };
}
