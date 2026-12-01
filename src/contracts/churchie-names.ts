import type { RoundGameDefinition } from '../domain/games.js';
import type { RoundScores } from '../domain/scoring.js';
import { isChurchieDefinition } from './churchie.js';
import { isRecord } from './events.js';

export class ChurchieNamesClientUpdateRequired extends Error {
  readonly status = 426;
  readonly code = 'CHURCHY_NAMES_CLIENT_UPDATE_REQUIRED';
  constructor() { super('Refresh the client before using custom Churchie game names.'); }
}

export function hasCustomChurchieName(game: RoundGameDefinition): boolean {
  return game.kind === 'churchy' && (game.version === 3
    ? game.name !== 'Churchie' && game.name !== 'Churcie' : game.name !== 'Churchy Game');
}

export function requireChurchieNames(games: readonly RoundGameDefinition[], supported: boolean): void {
  if (!supported && games.some(hasCustomChurchieName)) throw new ChurchieNamesClientUpdateRequired();
}

/** Historical configurations are immutable; refuse an unreadable response instead of rewriting their names. */
export function requireChurchieNamesInValue(value: unknown): void {
  if (isChurchieDefinition(value)) requireChurchieNames([value], false);
  else if (Array.isArray(value)) value.forEach(requireChurchieNamesInValue);
  else if (isRecord(value)) Object.values(value).forEach(requireChurchieNamesInValue);
}

export function churchieNamesRoundScores(round: RoundScores, supported = false): RoundScores {
  if (supported) return round.churchyCustomNames === true ? round : { ...round, churchyCustomNames: true };
  requireChurchieNames(round.games?.configuration.games ?? [], false);
  const legacy = { ...round };
  delete legacy.churchyCustomNames;
  return legacy;
}
