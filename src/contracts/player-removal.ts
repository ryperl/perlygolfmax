import type { PlayerDeletionResult, PlayerUsage } from '../domain/player-removal.js';
import { isEventStatus, isRecord, isUuid, readEventName } from './events.js';

function keys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

/** The most events one refusal lists; the organizer only needs a place to start. */
export const maximumReportedUsage = 5;

export function isPlayerUsage(value: unknown): value is PlayerUsage {
  if (!isRecord(value) || !keys(value, ['eventId', 'eventName', 'status', 'quickRound'])) return false;
  const knownStatus = value.status === 'deleting' || isEventStatus(value.status);
  const validName = value.eventName === null || readEventName({ name: value.eventName }) === value.eventName;
  return isUuid(value.eventId) && knownStatus && validName && typeof value.quickRound === 'boolean';
}

function isCount(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function hasStateFields(value: Record<string, unknown>): boolean {
  if (value.state === 'waiting') {
    return isCount(value.checkAfterSeconds) && value.usedBy === undefined && value.moreMayExist === undefined;
  }
  if (value.state === 'in-use') {
    const usage = value.usedBy;
    const listed = Array.isArray(usage) && usage.length <= maximumReportedUsage
      && usage.every(isPlayerUsage);
    return listed && typeof value.moreMayExist === 'boolean' && value.checkAfterSeconds === undefined;
  }
  const known = value.state === 'checking' || value.state === 'deleted';
  return known && value.checkAfterSeconds === undefined && value.usedBy === undefined && value.moreMayExist === undefined;
}

export function isPlayerDeletionResult(value: unknown): value is PlayerDeletionResult {
  if (!isRecord(value)) return false;
  const allowed = ['playerId', 'requestId', 'state', 'checkAfterSeconds', 'checked', 'usedBy', 'moreMayExist'];
  return keys(value, allowed) && isUuid(value.playerId) && isUuid(value.requestId)
    && isCount(value.checked) && hasStateFields(value);
}
