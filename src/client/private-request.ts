import { EventChangedError, SessionExpiredError } from './events';
import { isRecord } from '../contracts/events';
import {
  isPrivateReadPart, maximumPrivateWriteBytes, privateWritePartBytes,
} from '../contracts/private-values';
import type { PrivateUpload } from '../contracts/private-values';

export class PrivateRequestError extends Error {
  readonly retryAfterSeconds: number | undefined;

  constructor(readonly status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'PrivateRequestError';
    this.retryAfterSeconds = retryAfterSeconds !== undefined && Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0
      ? Math.min(3600, Math.ceil(retryAfterSeconds)) : status === 429 ? 60 : undefined;
  }
}

/**
 * The save picked a course the organizer made inactive since the page loaded. It was refused before
 * any write, so the draft can pick another course and be saved again as a new attempt.
 */
export class InactiveCourseError extends Error {
  constructor() {
    super('The organizer made the chosen course inactive, so new rounds can\'t use it. '
      + 'Choose another course and save again. Your draft is kept.');
    this.name = 'InactiveCourseError';
  }
}

/**
 * The save named golfers the organizer archived since the page loaded. It was refused before
 * any write, so the draft can be fixed by removing them and saved again as a new attempt.
 */
export class ArchivedPlayersError extends Error {
  constructor(readonly playerIds: readonly string[]) {
    super('A golfer added to this round has been archived by the organizer. Remove them and save again.');
    this.name = 'ArchivedPlayersError';
  }

  /** Names the archived golfers, using whatever names the page already has loaded. */
  describe(nameOf: (playerId: string) => string | undefined): string {
    const names = this.playerIds.map((id) => nameOf(id) ?? 'A golfer');
    const listed = names.join(', ');
    const one = names.length === 1;
    return `${listed} ${one ? 'was' : 'were'} archived by the organizer and can't be added. `
      + `Remove ${one ? 'them' : 'these golfers'} from the round, or ask the organizer to restore them, `
      + 'then save again. Your other changes are kept.';
  }
}

/** A 409's JSON body, or undefined when it has none. */
async function conflictBody(response: Response): Promise<unknown> {
  if (!response.headers.get('content-type')?.startsWith('application/json')) return undefined;
  try { return await response.json(); } catch { return undefined; }
}

/**
 * Conflicts with their own explanation rather than the generic reload message:
 * - Game template conflicts the organizer fixes in place. A stale template revision (`GAME_TEMPLATE_CHANGED`)
 *   stays an ordinary changed-data conflict.
 * - Quick round HI fixes refused before any write, because the round finished or another phone fixed it first.
 */
const namedConflictMessages: Readonly<Record<string, string>> = {
  GAME_TEMPLATE_NAME_TAKEN: 'You already have a template with this name. Choose another name.',
  GAME_TEMPLATE_LIMIT_REACHED: 'You have reached the limit of 50 templates. Delete one before saving another.',
  QUICK_ROUND_COMPLETE: 'This round is finished, so its handicaps stay as they were. Nothing was changed.',
  HANDICAP_INDEX_CHANGED:
    'This golfer\'s HI was already changed. Refresh to see it before fixing it again. Nothing was changed.',
};

/**
 * Turn-press refusals on a score save. The saved data moved on (a corrected first nine, or another phone's turn
 * press), so they stay changed-data conflicts that keep the draft for review, with words a player can act on.
 */
const turnPressConflictMessages: Readonly<Record<string, string>> = {
  NASSAU_TURN_PRESS_CHANGED: 'The turn press no longer fits the saved first nine. Refresh, remove the turn press '
    + 'if it is no longer offered, then save the hole again. Your entries are kept.',
  NASSAU_TURN_PRESS_CONFLICT: 'This match already pressed the back at the turn, maybe from another phone. Refresh '
    + 'to see it, then save the hole again. Your entries are kept.',
};

/**
 * Game saves the API refuses because a linked Dots game no longer fits its base game. The checks run on the server
 * with the saved games, so the draft is kept and the player is told what to change.
 */
const linkedGameRefusalMessages: Readonly<Record<string, string>> = {
  INVALID_DOTS_LINK: 'This linked Dots game no longer fits the game it is linked to. Dots plays that game\'s golfers '
    + 'in the same group, and a Nassau with linked Dots keeps its golfers. Check the link and golfers, then save '
    + 'again. Your draft is retained.',
  INCOMPATIBLE_SWEEP_RULES: 'This Sweep can\'t be scored here: the linked game either awards its own High/Low Sweep '
    + 'or, like a Nassau, has no High/Low. Use manual Sweep, or remove it, then save again. Your draft is retained.',
};

function linkedGameRefusalMessage(failure: unknown): string | undefined {
  if (!isRecord(failure) || typeof failure.code !== 'string') return undefined;
  if (!Object.hasOwn(linkedGameRefusalMessages, failure.code)) return undefined;
  return linkedGameRefusalMessages[failure.code];
}

function turnPressConflictMessage(failure: unknown): string | undefined {
  if (!isRecord(failure) || typeof failure.code !== 'string') return undefined;
  return turnPressConflictMessages[failure.code];
}

function namedConflictMessage(failure: unknown): string | undefined {
  if (!isRecord(failure) || typeof failure.code !== 'string') return undefined;
  return namedConflictMessages[failure.code];
}

/** The archived golfer IDs from a `PLAYER_ARCHIVED` refusal, or undefined for any other conflict. */
function archivedPlayerIds(failure: unknown): readonly string[] | undefined {
  if (!isRecord(failure) || failure.code !== 'PLAYER_ARCHIVED' || !Array.isArray(failure.playerIds)) return undefined;
  const ids = failure.playerIds.filter((id): id is string => typeof id === 'string');
  return ids.length === failure.playerIds.length ? ids : undefined;
}

function retryAfterSeconds(header: string | null): number | undefined {
  if (header === null) return undefined;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Math.min(3600, Number(value));
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/i.test(value)) return undefined;
  const instant = Date.parse(value);
  if (!Number.isFinite(instant) || new Date(instant).toUTCString().toLowerCase() !== value.toLowerCase()) return undefined;
  return Math.max(0, Math.ceil((instant - Date.now()) / 1000));
}

interface Write {
  readonly method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Omitted for a DELETE, which sends no body. */
  readonly body?: unknown;
  readonly etag?: string;
  readonly requestId?: string;
  readonly createOnly?: boolean;
}

export function createPrivateRequest(apiUrl: string, getToken: () => Promise<string>, send: typeof fetch, maximumBytes = 4096,
  authorization: 'Bearer' | 'Tester' | 'None' = 'Bearer') {
  return async (path: string, signal: AbortSignal, write?: Write): Promise<unknown> => {
    signal.throwIfAborted();
    const body = write && write.body !== undefined ? JSON.stringify(write.body) : undefined;
    if (body !== undefined && new TextEncoder().encode(body).byteLength > maximumBytes) {
      throw new PrivateRequestError(413, 'These changes are too large for one save. Your draft is kept. Reduce the changes and retry.');
    }

    const token = authorization === 'None' ? undefined : await getToken();
    signal.throwIfAborted();
    let response: Response;
    try { response = await send(`${apiUrl}/${path}`, {
      signal, cache: 'no-store', credentials: 'omit',
      ...(write ? { method: write.method } : {}),
      ...(body !== undefined ? { body } : {}),
      headers: {
        ...(authorization === 'None' ? {} : { Authorization: `${authorization} ${token ?? ''}` }),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(write?.etag ? { 'If-Match': write.etag } : {}),
        ...(write?.createOnly ? { 'If-None-Match': '*' } : {}),
        ...(write?.requestId ? { 'Idempotency-Key': write.requestId } : {}),
      },
    }); } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw new PrivateRequestError(503, write
        ? 'The connection was interrupted and saving was not confirmed. Your changes are kept. Refresh saved data before retrying.'
        : 'We could not connect. Check your connection and try again.');
    }
    signal.throwIfAborted();
    if (authorization === 'Tester' && [401, 403, 404].includes(response.status)) {
      throw new SessionExpiredError('This tester link is unavailable, expired or revoked. Ask the organizer for a new link.');
    }
    if (authorization === 'None' && [401, 403, 404].includes(response.status)) {
      throw new SessionExpiredError('This event is no longer available.');
    }
    if (response.status === 401) throw new SessionExpiredError('Your session expired. Sign in again.');
    if (response.status === 426) throw new PrivateRequestError(426, write
      ? 'Saving is temporarily unavailable in this app version. Your changes are kept. Try again after the app update is available.'
      : 'This view is temporarily unavailable in this app version. Try again after the app update is available.');
    if (response.status === 400 && response.headers.get('content-type')?.startsWith('application/json')) {
      const failure: unknown = await response.json();
      if (isRecord(failure) && failure.code === 'SKINS_FOURSOME_REQUIRED') throw new PrivateRequestError(400,
        'Skins carryovers require the entire round to be one saved foursome. Turn carryovers off or change round setup. Your draft is retained.');
      const linkMessage = linkedGameRefusalMessage(failure);
      if (linkMessage !== undefined) throw new PrivateRequestError(400, linkMessage);
    }
    if (response.status === 409) {
      const failure = await conflictBody(response);
      const archived = archivedPlayerIds(failure);
      if (archived) throw new ArchivedPlayersError(archived);
      if (isRecord(failure) && failure.code === 'COURSE_INACTIVE') throw new InactiveCourseError();
      const namedMessage = namedConflictMessage(failure);
      if (namedMessage !== undefined) throw new PrivateRequestError(409, namedMessage);
      const turnPressMessage = turnPressConflictMessage(failure);
      if (turnPressMessage !== undefined) throw new EventChangedError(turnPressMessage);
      throw new EventChangedError('This data changed. Refresh before approving and retrying. Your draft was preserved.');
    }
    if (!response.ok) throw new PrivateRequestError(response.status, response.status === 403
      ? 'You do not have permission for this operation. Nothing was confirmed saved.'
      : response.status === 429 ? 'Too many requests. Wait before retrying. Nothing was confirmed saved.'
        : write ? 'Saving could not be confirmed. Your changes are kept. Refresh saved data before retrying.'
          : 'We could not load this data. Please try again later.', retryAfterSeconds(response.headers.get('Retry-After')));
    let value: unknown;
    try { value = await response.json(); }
    catch (error) {
      if (!(error instanceof SyntaxError) && !(error instanceof TypeError)) throw error;
      throw new PrivateRequestError(502, write
        ? 'The save confirmation could not be read. Your changes are kept. Refresh saved data before retrying.'
        : 'We could not read this data. Please try again later.');
    }
    signal.throwIfAborted();
    return value;
  };
}

type PrivateRequest = ReturnType<typeof createPrivateRequest>;

/** Adds a request marker to every path a private request sends, after any query the path already has. */
export function withMarker(request: PrivateRequest, marker: string): PrivateRequest {
  return (path, signal, write) => request(`${path}${path.includes('?') ? '&' : '?'}${marker}`, signal, write);
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function waitForQuota(seconds: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, Math.max(1, seconds) * 1000);
    signal.addEventListener('abort', abort, { once: true });
  });
}

async function transferRequest(request: PrivateRequest, path: string, signal: AbortSignal, write?: Write): Promise<unknown> {
  for (;;) {
    signal.throwIfAborted();
    try { return await request(path, signal, write); }
    catch (error) {
      if (!(error instanceof PrivateRequestError) || error.status !== 429) throw error;
      await waitForQuota(error.retryAfterSeconds ?? 60, signal);
    }
  }
}

/** Reassembles digest-bound pages before exposing a complete typed response to a consumer. */
export async function readPrivateValue(request: PrivateRequest, path: string, signal: AbortSignal): Promise<unknown> {
  const initial = await request(path, signal);
  if (!isRecord(initial) || !Object.hasOwn(initial, 'privateRead')) return initial;
  if (!isPrivateReadPart(initial) || initial.privateRead.index !== 0) throw new Error('We could not load the latest data. Refresh to try again.');
  const first = initial.privateRead;
  const content = [first.content];
  for (let index = 1; index < first.parts; index++) {
    const page = await transferRequest(request, `${path}${path.includes('?') ? '&' : '?'}privatePart=${String(index)}&privateHash=${first.sha256}`, signal);
    if (!isPrivateReadPart(page) || page.privateRead.index !== index || page.privateRead.sha256 !== first.sha256
      || page.privateRead.parts !== first.parts || page.privateRead.bytes !== first.bytes) throw new Error('We could not load the latest data. Refresh to try again.');
    content.push(page.privateRead.content);
  }
  const text = content.join('');
  const bytes = new TextEncoder().encode(text);
  if (bytes.length !== first.bytes || await sha256(bytes) !== first.sha256) throw new Error('Incomplete private response. Nothing was loaded.');
  const value: unknown = JSON.parse(text);
  signal.throwIfAborted();
  return value;
}

/** Ordinary writes stay small; larger setup/game JSON uses bounded, owner-bound immutable parts. */
export async function writePrivateValue(request: PrivateRequest, path: string, signal: AbortSignal, write: Write, ordinaryBytes: number): Promise<unknown> {
  const bytes = new TextEncoder().encode(JSON.stringify(write.body));
  if (bytes.length <= ordinaryBytes) return request(path, signal, write);
  if (bytes.length > maximumPrivateWriteBytes) throw new Error('Private write exceeds the service byte budget. Nothing was sent or confirmed saved.');
  const contentHash = await sha256(bytes);
  const operationHash = await sha256(new TextEncoder().encode(JSON.stringify({ path, etag: write.etag ?? null, contentHash })));
  const operationId = `${operationHash.slice(0, 8)}-${operationHash.slice(8, 12)}-4${operationHash.slice(13, 16)}-8${operationHash.slice(17, 20)}-${operationHash.slice(20, 32)}`;
  const upload: PrivateUpload = {
    id: write.requestId ?? operationId, bytes: bytes.length, parts: Math.ceil(bytes.length / privateWritePartBytes), sha256: contentHash,
  };
  for (let index = 0; index < upload.parts; index++) {
    const part = bytes.subarray(index * privateWritePartBytes, (index + 1) * privateWritePartBytes);
    const content = btoa(Array.from(part, (byte) => String.fromCharCode(byte)).join(''));
    const acknowledgement = await transferRequest(request, path, signal, { ...write, body: { privateUpload: { ...upload, index, content } } });
    if (!isRecord(acknowledgement) || !isRecord(acknowledgement.privateStaged)
      || acknowledgement.privateStaged.id !== upload.id || acknowledgement.privateStaged.index !== index) {
      throw new Error('Invalid upload acknowledgement. Nothing was confirmed saved.');
    }
  }
  return transferRequest(request, path, signal, { ...write, body: { privateCommit: upload } });
}
