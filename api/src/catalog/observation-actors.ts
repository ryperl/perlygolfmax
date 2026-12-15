import type { HttpRequest } from '@azure/functions';
import { observationActorsClientUpdateCode, quickFixActorKind } from '../../../src/contracts/catalog.js';
import { ApiError } from '../errors.js';

/** The organizer client can read every HI observation writer, including a Quick round HI fix. */
export function supportsObservationActors(request: HttpRequest): boolean {
  return request.query.getAll('observationActors').join(',') === '2';
}

function holdsQuickFix(value: unknown): boolean {
  return JSON.stringify(value).includes(`"${quickFixActorKind}"`);
}

/**
 * Returns a private read unchanged, or refuses it with 426 when it holds a Quick round HI fix the calling browser
 * cannot decode. Reads without one keep working for older browsers.
 */
export function readableObservations<T>(request: HttpRequest, value: T): T {
  if (supportsObservationActors(request) || !holdsQuickFix(value)) return value;
  throw new ApiError(426, observationActorsClientUpdateCode);
}

/**
 * Writes that return HI observations, or adopt current catalog HI into a round, need a browser that can read every
 * observation writer. Refusing older browsers up front keeps a write from committing and then failing to decode.
 */
export function requireObservationActors(request: HttpRequest): void {
  if (!supportsObservationActors(request)) throw new ApiError(426, observationActorsClientUpdateCode);
}
