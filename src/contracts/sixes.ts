/**
 * Network validation for Sixes definitions, order receipts and results, shared by the browser and
 * the API. With the published round available, results are recalculated and must match exactly;
 * otherwise they are checked for internal consistency.
 */
import type { RoundGameScoringContext } from '../domain/game-declarations.js';
import type { RoundGameResult } from '../domain/games.js';
import { calculateSixesFromScores, sixesPlayerCount } from '../domain/sixes.js';
import type { SixesGameDefinition, SixesHoleRecord } from '../domain/sixes.js';
import { boundedText } from './catalog.js';
import { isRecord, isUuid } from './events.js';
import { sameJsonValue } from './round-context.js';
import { isOrderHistory } from './order-history.js';

/** Longest saved game configuration revision a receipt may carry. */
const maximumGameEtagLength = 256;

function hasExactKeys(value: Record<string, unknown>, required: readonly string[],
  optional: readonly string[] = []): boolean {
  const allRequiredPresent = required.every((key) => Object.hasOwn(value, key));
  return allRequiredPresent && Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
}

function wholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isFourDistinctGolfers(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.length === sixesPlayerCount && value.every(isUuid)
    && new Set(value).size === sixesPlayerCount;
}

export function isSixesDefinition(value: unknown): value is SixesGameDefinition {
  if (!isRecord(value) || value.kind !== 'sixes' || value.version !== 1) return false;
  const required = ['id', 'name', 'kind', 'version', 'basis', 'groupNumber', 'playerIds', 'rotationHoles', 'orderMode',
    'highLowSweep', 'stakeMinor'];
  if (!hasExactKeys(value, required, ['handicapRule', 'earlierOrders'])) return false;
  if (Object.hasOwn(value, 'earlierOrders') && !isOrderHistory(value.earlierOrders, value.playerIds)) return false;
  if (!isUuid(value.id) || !boundedText(value.name)) return false;
  if (!wholeNumber(value.groupNumber) || value.groupNumber < 1) return false;
  if (!isFourDistinctGolfers(value.playerIds)) return false;
  if (value.rotationHoles !== 3 && value.rotationHoles !== 6) return false;
  if (value.orderMode !== 'tee-flip' && value.orderMode !== 'approach') return false;
  if (typeof value.highLowSweep !== 'boolean') return false;
  if (value.stakeMinor !== null && (!wholeNumber(value.stakeMinor) || value.stakeMinor < 0)) return false;
  // Gross needs no handicap rule; net must say whether it plays full CH or strokes off the low golfer.
  if (value.basis === 'gross') return !Object.hasOwn(value, 'handicapRule');
  if (value.basis !== 'net') return false;
  return value.handicapRule === 'full-course-v1' || value.handicapRule === 'group-low-v1';
}

/** The shape of one Sixes record on a hole: the P1-P4 order, optionally marked late by the server. */
export function isSixesHoleRecord(value: unknown): value is SixesHoleRecord {
  if (!isRecord(value) || !hasExactKeys(value, ['number', 'gameId', 'gameEtag', 'order'])) return false;
  if (!wholeNumber(value.number) || value.number < 1 || value.number > 18) return false;
  if (!isUuid(value.gameId)) return false;
  const etag = value.gameEtag;
  if (typeof etag !== 'string' || etag.length < 1 || etag.length > maximumGameEtagLength) return false;
  const order = value.order;
  if (!isRecord(order) || !hasExactKeys(order, ['playerIds'], ['recordedLate'])) return false;
  if (Object.hasOwn(order, 'recordedLate') && order.recordedLate !== true) return false;
  return isFourDistinctGolfers(order.playerIds);
}

function isContest(value: unknown): boolean {
  if (!isRecord(value) || !hasExactKeys(value, ['kind', 'status', 'winnerIds', 'aScore', 'bScore'])) return false;
  if (value.kind !== 'high' && value.kind !== 'low') return false;
  if (!['won', 'tied', 'pending', 'unavailable'].includes(String(value.status))) return false;
  const scoreOk = (score: unknown) => score === null || wholeNumber(score);
  const winnersOk = Array.isArray(value.winnerIds) && value.winnerIds.every(isUuid);
  return winnersOk && scoreOk(value.aScore) && scoreOk(value.bScore);
}

function isHoleShape(value: unknown): boolean {
  const keys = ['number', 'status', 'sides', 'contests', 'sweep', 'points'];
  if (!isRecord(value) || !hasExactKeys(value, keys)) return false;
  if (!wholeNumber(value.number) || value.number < 1 || value.number > 18) return false;
  if (!['complete', 'pending', 'unavailable'].includes(String(value.status))) return false;
  if (typeof value.sweep !== 'boolean') return false;
  const isSide = (side: unknown) => Array.isArray(side) && side.every(isUuid);
  if (!Array.isArray(value.sides) || !value.sides.every(isSide)) return false;
  if (!Array.isArray(value.contests) || value.contests.length !== 2 || !value.contests.every(isContest)) return false;
  return Array.isArray(value.points) && value.points.every((entry) => isRecord(entry)
    && hasExactKeys(entry, ['playerId', 'points']) && isUuid(entry.playerId) && wholeNumber(entry.points)
    && entry.points >= 0 && entry.points <= 3);
}

function isResultsShape(value: unknown, game: SixesGameDefinition): boolean {
  const keys = ['version', 'groupNumber', 'rotationHoles', 'status', 'firstHole', 'holes'];
  if (!isRecord(value) || !hasExactKeys(value, keys, ['order'])) return false;
  if (value.version !== 1 || value.groupNumber !== game.groupNumber) return false;
  if (value.rotationHoles !== game.rotationHoles) return false;
  if (value.status !== 'ready' && value.status !== 'stale-group') return false;
  const first = value.firstHole;
  if (first !== null && (!wholeNumber(first) || first < 1 || first > 18)) return false;
  if (Object.hasOwn(value, 'order')) {
    const order = value.order;
    if (!isRecord(order) || !hasExactKeys(order, ['playerIds'], ['recordedLate'])) return false;
    if (!isFourDistinctGolfers(order.playerIds)) return false;
  }
  return Array.isArray(value.holes) && value.holes.every(isHoleShape);
}

/** Checks a Sixes result. With the published round, it must equal an exact recalculation. */
export function isSixesResult(value: unknown, game: SixesGameDefinition,
  round?: RoundGameScoringContext): value is RoundGameResult {
  if (!isRecord(value) || !hasExactKeys(value, ['gameId', 'kind', 'version', 'sixes', 'players'])) return false;
  if (value.gameId !== game.id || value.kind !== 'sixes' || value.version !== 1) return false;
  if (!isResultsShape(value.sixes, game)) return false;
  if (!Array.isArray(value.players) || value.players.length > sixesPlayerCount) return false;
  const ids = value.players.map((player: unknown) => isRecord(player) ? player.playerId : undefined);
  if (!ids.every((id) => typeof id === 'string' && game.playerIds.includes(id))) return false;
  if (new Set(ids).size !== ids.length) return false;
  // Without the round there is nothing to recalculate from; the API never sends Sixes without it.
  if (!round) return false;
  const names = new Map(value.players.flatMap((player: unknown) => isRecord(player)
    && typeof player.playerId === 'string' && typeof player.displayName === 'string'
    ? [[player.playerId, player.displayName] as const] : []));
  return sameJsonValue(value, calculateSixesFromScores(game, round, names));
}
