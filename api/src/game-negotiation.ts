/**
 * Request-scoped game negotiation. Every HTTP route runs inside `withGameNegotiation`, which records
 * which newer games the caller asked for:
 * - Nines: `nines=1` (Nines) or `nines=2` (also Dots linked to Nines).
 * - Ball Drop: `ballDrop=2` (the 3 Net format).
 * - Sixes: `sixes=1` (the Sixes game, shown as Sixes and 3s) or `sixes=2` (also Dots linked to Sixes).
 * - Nassau stakes: `nassauStakes=1` (manual presses repriced by a stake change after scoring).
 * - Game settings: `gameSettings=1` (saved claims for a special switched off after scoring).
 * - Game removal: `gameRemoval=1` (scorecards keeping records of a deleted game, or no games left).
 * - Game sides: `gameSides=1` (Nassau or Match Play sides changed after scoring).
 * - Wolf order changes: `wolfOrderChanges=1` (earned Wolf order changed after scoring).
 * - Sixes order changes: `sixesOrderChanges=1` (Sixes or 3s P1-P4 order changed after scoring).
 * - Rotation order changes: `rotationOrderChanges=1` (rotating Dots or Churchie order changed after scoring).
 * - Nassau turn press: `nassauTurnPress=1` (a Nassau with the turn-press setting, or a saved turn press).
 * - Nassau Dots: `nassauDots=1` (a Dots game linked to a Nassau, at its own price per dot).
 * - Hogan with Murphy: `hoganMurphy=1` (a Hogan claimed with a Murphy called for birdie).
 * Code deep inside stores and transports can then call `requireGameSupport()` without threading
 * another flag through every function signature.
 *
 * Fails closed: outside a wrapped request (for example a store called directly) these games count
 * as unsupported, so they can never leak to an older client by accident.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { HttpHandler, HttpRequest, HttpResponse, HttpResponseInit, InvocationContext } from '@azure/functions';
import { ballDropClientUpdateCode, containsNegotiatedBallDrop } from '../../src/contracts/ball-drop-negotiation.js';
import { containsNinesGame, containsNinesLinkedDots, ninesClientUpdateCode } from '../../src/contracts/nines-negotiation.js';
import { containsSixesGame, containsSixesLinkedDots, sixesClientUpdateCode } from '../../src/contracts/sixes-negotiation.js';
import { containsRepricedNassauPress, nassauStakesClientUpdateCode } from '../../src/contracts/nassau-stakes-negotiation.js';
import { containsUncountedSpecialClaim, gameSettingsClientUpdateCode } from '../../src/contracts/game-settings-negotiation.js';
import { containsGameRemovalState, gameRemovalClientUpdateCode } from '../../src/contracts/game-removal-negotiation.js';
import { containsChangedMatchSides, gameSidesClientUpdateCode } from '../../src/contracts/game-sides-negotiation.js';
import { containsChangedWolfOrder, wolfOrderChangesClientUpdateCode } from '../../src/contracts/wolf-order-changes-negotiation.js';
import { containsChangedSixesOrder, sixesOrderChangesClientUpdateCode }
  from '../../src/contracts/sixes-order-changes-negotiation.js';
import { containsChangedRotationOrder, rotationOrderChangesClientUpdateCode }
  from '../../src/contracts/rotation-order-changes-negotiation.js';
import { containsNassauTurnPress, nassauTurnPressClientUpdateCode }
  from '../../src/contracts/nassau-turn-press-negotiation.js';
import { containsNassauDots, nassauDotsClientUpdateCode, nassauDotsMarker, nassauDotsVersion }
  from '../../src/contracts/nassau-dots-negotiation.js';
import { containsHoganBirdieMurphy, hoganMurphyClientUpdateCode, hoganMurphyMarker, hoganMurphyVersion }
  from '../../src/contracts/hogan-murphy-negotiation.js';
import { containsWolfDecline, wolfDeclineClientUpdateCode, wolfDeclineMarker, wolfDeclineVersion }
  from '../../src/contracts/wolf-decline-negotiation.js';
import { ApiError } from './errors.js';
import { response } from './http.js';

/** 0: no Nines; 1: Nines; 2: Nines and Dots linked to Nines. */
type NinesLevel = 0 | 1 | 2;

/** 0: no Sixes; 1: Sixes (Sixes and 3s); 2: Sixes and Dots linked to Sixes. */
type SixesLevel = 0 | 1 | 2;

interface GameRequestState {
  readonly ninesLevel: NinesLevel;
  /** The client understands Ball Drop 3 Net. */
  readonly ballDropThreeNet: boolean;
  readonly sixesLevel: SixesLevel;
  /** The client keeps manual presses valid when Nassau or Match Play stakes change after scoring. */
  readonly nassauStakes: boolean;
  /** The client skips saved claims for a special that was switched off after scoring. */
  readonly gameSettings: boolean;
  /** The client ignores scorecard records left by a deleted game, and a round with every game deleted. */
  readonly gameRemoval: boolean;
  /** The client understands Nassau and Match Play sides changed after scoring. */
  readonly gameSides: boolean;
  /** The client understands an earned Wolf order changed after scoring. */
  readonly wolfOrderChanges: boolean;
  /** The client understands a Sixes or 3s P1-P4 order changed after scoring. */
  readonly sixesOrderChanges: boolean;
  /** The client understands a rotating Dots or Churchie version 3 order changed after scoring. */
  readonly rotationOrderChanges: boolean;
  /** The client understands the Nassau turn press: its setting, its starting-hole nines and its receipts. */
  readonly nassauTurnPress: boolean;
  /** The client understands Dots linked to a Nassau, at its own price per dot. */
  readonly nassauDots: boolean;
  /** The client accepts a Hogan together with a Murphy called for birdie. */
  readonly hoganMurphy: boolean;
  /** The client understands a Wolf partner who declined and plays alone. */
  readonly wolfDecline: boolean;
  /** Set when a check refused this request, so the wrapper always answers 426 with this code. */
  updateCode: string | null;
}

const requestState = new AsyncLocalStorage<GameRequestState>();

export class GameClientUpdateRequired extends ApiError {
  constructor(code: string) { super(426, code); }
}

function ninesLevel(): NinesLevel {
  return requestState.getStore()?.ninesLevel ?? 0;
}

function supportsBallDropThreeNet(): boolean {
  return requestState.getStore()?.ballDropThreeNet ?? false;
}

function sixesLevel(): SixesLevel {
  return requestState.getStore()?.sixesLevel ?? 0;
}

function supportsNassauStakes(): boolean {
  return requestState.getStore()?.nassauStakes ?? false;
}

function supportsGameSettings(): boolean {
  return requestState.getStore()?.gameSettings ?? false;
}

function supportsGameRemoval(): boolean {
  return requestState.getStore()?.gameRemoval ?? false;
}

/** The client understands Nassau and Match Play sides changed after scoring. */
export function clientSupportsGameSides(): boolean {
  return requestState.getStore()?.gameSides ?? false;
}

/** The client understands an earned Wolf order changed after scoring. */
export function clientSupportsWolfOrderChanges(): boolean {
  return requestState.getStore()?.wolfOrderChanges ?? false;
}

/** The client understands a Sixes or 3s P1-P4 order changed after scoring. */
export function clientSupportsSixesOrderChanges(): boolean {
  return requestState.getStore()?.sixesOrderChanges ?? false;
}

/** The client understands a rotating Dots or Churchie version 3 order changed after scoring. */
export function clientSupportsRotationOrderChanges(): boolean {
  return requestState.getStore()?.rotationOrderChanges ?? false;
}

/** The client understands the Nassau turn press: its setting, its starting-hole nines and its receipts. */
export function clientSupportsNassauTurnPress(): boolean {
  return requestState.getStore()?.nassauTurnPress ?? false;
}

/** The client understands Dots linked to a Nassau, at its own price per dot. */
export function clientSupportsNassauDots(): boolean {
  return requestState.getStore()?.nassauDots ?? false;
}

/** The client accepts a Hogan together with a Murphy called for birdie. */
export function clientSupportsHoganMurphy(): boolean {
  return requestState.getStore()?.hoganMurphy ?? false;
}

/** The client understands a Wolf partner who declined and plays alone. */
export function clientSupportsWolfDecline(): boolean {
  return requestState.getStore()?.wolfDecline ?? false;
}

/** The client understands the Sixes game (Sixes and 3s); it may still predate Dots linked to Sixes. */
export function clientSupportsSixes(): boolean {
  return sixesLevel() >= 1;
}

/** The client understands Nines games (it may still predate Dots linked to Nines). */
export function clientSupportsNines(): boolean {
  return ninesLevel() >= 1;
}

/** The client keeps manual presses valid when Nassau or Match Play stakes change after scoring. */
export function clientSupportsNassauStakes(): boolean {
  return supportsNassauStakes();
}

/** The client skips saved claims for a special that was switched off after scoring. */
export function clientSupportsGameSettings(): boolean {
  return supportsGameSettings();
}

/** The client ignores scorecard records left by a deleted game, and a round with every game deleted. */
export function clientSupportsGameRemoval(): boolean {
  return supportsGameRemoval();
}

/** The client understands every negotiated game, so compatibility scans can be skipped. */
export function clientSupportsAllNegotiatedGames(): boolean {
  return ninesLevel() >= 2 && supportsBallDropThreeNet() && sixesLevel() >= 2 && supportsNassauStakes()
    && supportsGameSettings() && supportsGameRemoval() && clientSupportsGameSides()
    && clientSupportsWolfOrderChanges() && clientSupportsSixesOrderChanges() && clientSupportsRotationOrderChanges()
    && clientSupportsNassauTurnPress() && clientSupportsNassauDots() && clientSupportsHoganMurphy()
    && clientSupportsWolfDecline();
}

/** The 426 code for something in the value this client cannot read, or null when it can read it all. */
function unreadableCode(value: unknown): string | null {
  const level = ninesLevel();
  if (level < 1 && containsNinesGame(value)) return ninesClientUpdateCode;
  if (level < 2 && containsNinesLinkedDots(value)) return ninesClientUpdateCode;
  if (!supportsBallDropThreeNet() && containsNegotiatedBallDrop(value)) return ballDropClientUpdateCode;
  if (!clientSupportsSixes() && containsSixesGame(value)) return sixesClientUpdateCode;
  if (sixesLevel() < 2 && containsSixesLinkedDots(value)) return sixesClientUpdateCode;
  if (!supportsNassauStakes() && containsRepricedNassauPress(value)) return nassauStakesClientUpdateCode;
  if (!supportsGameSettings() && containsUncountedSpecialClaim(value)) return gameSettingsClientUpdateCode;
  if (!supportsGameRemoval() && containsGameRemovalState(value)) return gameRemovalClientUpdateCode;
  if (!clientSupportsGameSides() && containsChangedMatchSides(value)) return gameSidesClientUpdateCode;
  if (!clientSupportsWolfOrderChanges() && containsChangedWolfOrder(value)) return wolfOrderChangesClientUpdateCode;
  if (!clientSupportsSixesOrderChanges() && containsChangedSixesOrder(value)) return sixesOrderChangesClientUpdateCode;
  if (!clientSupportsRotationOrderChanges() && containsChangedRotationOrder(value)) return rotationOrderChangesClientUpdateCode;
  if (!clientSupportsNassauTurnPress() && containsNassauTurnPress(value)) return nassauTurnPressClientUpdateCode;
  if (!clientSupportsNassauDots() && containsNassauDots(value)) return nassauDotsClientUpdateCode;
  if (!clientSupportsHoganMurphy() && containsHoganBirdieMurphy(value)) return hoganMurphyClientUpdateCode;
  if (!clientSupportsWolfDecline() && containsWolfDecline(value)) return wolfDeclineClientUpdateCode;
  return null;
}

function refuse(code: string): never {
  const state = requestState.getStore();
  if (state) state.updateCode = code;
  throw new GameClientUpdateRequired(code);
}

/** Refuses the request before any change is made when it involves a game the client cannot read. */
export function requireGameSupport(value: unknown): void {
  const code = unreadableCode(value);
  if (code !== null) refuse(code);
}

/**
 * Refuses the request before any change is made when it holds a saved claim for a switched-off special
 * and the client would still count it. Only this check runs, for callers that skip the other scans.
 */
export function requireGameSettingsSupport(value: unknown): void {
  if (!supportsGameSettings() && containsUncountedSpecialClaim(value)) refuse(gameSettingsClientUpdateCode);
}

/**
 * Refuses the request before any change is made when it holds Nassau or Match Play sides changed after
 * scoring and the client predates them. Only this check runs; it reads game definitions alone.
 */
export function requireGameSidesSupport(value: unknown): void {
  if (!clientSupportsGameSides() && containsChangedMatchSides(value)) refuse(gameSidesClientUpdateCode);
}

/**
 * Refuses the request before any change is made when it holds an earned Wolf order changed after scoring, or
 * a choice made under one, and the client predates them. Only this check runs.
 */
export function requireWolfOrderChangesSupport(value: unknown): void {
  if (!clientSupportsWolfOrderChanges() && containsChangedWolfOrder(value)) refuse(wolfOrderChangesClientUpdateCode);
}

/**
 * Refuses the request before any change is made when it holds a Sixes order changed after scoring and the
 * client predates it. Only this check runs; it reads game definitions alone.
 */
export function requireSixesOrderChangesSupport(value: unknown): void {
  if (!clientSupportsSixesOrderChanges() && containsChangedSixesOrder(value)) refuse(sixesOrderChangesClientUpdateCode);
}

/**
 * Refuses the request before any change is made when it holds a rotating Dots or Churchie order changed after
 * scoring and the client predates it. Only this check runs; it reads game definitions alone.
 */
export function requireRotationOrderChangesSupport(value: unknown): void {
  if (!clientSupportsRotationOrderChanges() && containsChangedRotationOrder(value)) refuse(rotationOrderChangesClientUpdateCode);
}

/**
 * Refuses the request before any change is made when it holds a Nassau with the turn-press setting, or a turn
 * press, and the client predates them. Only this check runs.
 */
export function requireNassauTurnPressSupport(value: unknown): void {
  if (!clientSupportsNassauTurnPress() && containsNassauTurnPress(value)) refuse(nassauTurnPressClientUpdateCode);
}

/**
 * Refuses the request before any change is made when it holds Dots linked to a Nassau and the client predates
 * them. Only this check runs; it reads game definitions alone.
 */
export function requireNassauDotsSupport(value: unknown): void {
  if (!clientSupportsNassauDots() && containsNassauDots(value)) refuse(nassauDotsClientUpdateCode);
}

/**
 * Refuses the request before any change is made when it holds a Hogan claimed with a Murphy called for birdie
 * and the client predates the pair. Only this check runs.
 */
export function requireHoganMurphySupport(value: unknown): void {
  if (!clientSupportsHoganMurphy() && containsHoganBirdieMurphy(value)) refuse(hoganMurphyClientUpdateCode);
}

/**
 * Refuses the request before any change is made when it holds a Wolf partner who declined and the client
 * predates that choice. Only this check runs.
 */
export function requireWolfDeclineSupport(value: unknown): void {
  if (!clientSupportsWolfDecline() && containsWolfDecline(value)) refuse(wolfDeclineClientUpdateCode);
}

/** Refuses, before any change, a game save from a client that predates deleting games when it deletes one. */
export function requireGameRemovalClient(): void {
  if (supportsGameRemoval()) return;
  const state = requestState.getStore();
  if (state) state.updateCode = gameRemovalClientUpdateCode;
  throw new GameClientUpdateRequired(gameRemovalClientUpdateCode);
}

function requestedNinesLevel(request: HttpRequest): NinesLevel {
  const values = request.query.getAll('nines');
  if (values.length !== 1) return 0;
  if (values[0] === '2') return 2;
  return values[0] === '1' ? 1 : 0;
}

function requestedBallDropThreeNet(request: HttpRequest): boolean {
  const values = request.query.getAll('ballDrop');
  return values.length === 1 && values[0] === '2';
}

function requestedSixesLevel(request: HttpRequest): SixesLevel {
  const values = request.query.getAll('sixes');
  if (values.length !== 1) return 0;
  if (values[0] === '2') return 2;
  return values[0] === '1' ? 1 : 0;
}

function requestedNassauStakes(request: HttpRequest): boolean {
  const values = request.query.getAll('nassauStakes');
  return values.length === 1 && values[0] === '1';
}

function requestedGameSettings(request: HttpRequest): boolean {
  const values = request.query.getAll('gameSettings');
  return values.length === 1 && values[0] === '1';
}

function requestedGameRemoval(request: HttpRequest): boolean {
  const values = request.query.getAll('gameRemoval');
  return values.length === 1 && values[0] === '1';
}

function requestedGameSides(request: HttpRequest): boolean {
  const values = request.query.getAll('gameSides');
  return values.length === 1 && values[0] === '1';
}

function requestedWolfOrderChanges(request: HttpRequest): boolean {
  const values = request.query.getAll('wolfOrderChanges');
  return values.length === 1 && values[0] === '1';
}

function requestedSixesOrderChanges(request: HttpRequest): boolean {
  const values = request.query.getAll('sixesOrderChanges');
  return values.length === 1 && values[0] === '1';
}

function requestedRotationOrderChanges(request: HttpRequest): boolean {
  const values = request.query.getAll('rotationOrderChanges');
  return values.length === 1 && values[0] === '1';
}

function requestedNassauTurnPress(request: HttpRequest): boolean {
  const values = request.query.getAll('nassauTurnPress');
  return values.length === 1 && values[0] === '1';
}

function requestedNassauDots(request: HttpRequest): boolean {
  const values = request.query.getAll(nassauDotsMarker);
  return values.length === 1 && values[0] === nassauDotsVersion;
}

function requestedHoganMurphy(request: HttpRequest): boolean {
  const values = request.query.getAll(hoganMurphyMarker);
  return values.length === 1 && values[0] === hoganMurphyVersion;
}

function requestedWolfDecline(request: HttpRequest): boolean {
  const values = request.query.getAll(wolfDeclineMarker);
  return values.length === 1 && values[0] === wolfDeclineVersion;
}

/** Runs one request with its game support recorded, and guards the response it produces. */
export function withGameNegotiation(handler: HttpHandler): HttpHandler {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit | HttpResponse> => {
    const state: GameRequestState = {
      ninesLevel: requestedNinesLevel(request),
      ballDropThreeNet: requestedBallDropThreeNet(request),
      sixesLevel: requestedSixesLevel(request),
      nassauStakes: requestedNassauStakes(request),
      gameSettings: requestedGameSettings(request),
      gameRemoval: requestedGameRemoval(request),
      gameSides: requestedGameSides(request),
      wolfOrderChanges: requestedWolfOrderChanges(request),
      sixesOrderChanges: requestedSixesOrderChanges(request),
      rotationOrderChanges: requestedRotationOrderChanges(request),
      nassauTurnPress: requestedNassauTurnPress(request),
      nassauDots: requestedNassauDots(request),
      hoganMurphy: requestedHoganMurphy(request),
      wolfDecline: requestedWolfDecline(request),
      updateCode: null,
    };
    const result = await requestState.run(state, () => handler(request, context));
    if (state.updateCode !== null) return response(426, { code: state.updateCode });
    // Routes here answer with plain response objects; anything else is passed through untouched.
    const body: unknown = 'jsonBody' in result ? result.jsonBody : undefined;
    const code = requestState.run(state, () => unreadableCode(body));
    if (code !== null) return response(426, { code });
    return result;
  };
}

/**
 * Lets tests call stores directly as a client at a given Nines level (true means the newest).
 * Any supporting level also understands Ball Drop 3 Net, Sixes, repriced Nassau presses, switched-off
 * specials, deleted games, changed match sides, changed partner orders, the Nassau turn press, Dots linked
 * to a Nassau, a Hogan with a birdie Murphy and a declined Wolf partner; false understands none.
 */
export function runWithNinesSupport<T>(support: boolean | NinesLevel, run: () => T): T {
  let level: NinesLevel = 0;
  if (support === true) level = 2;
  else if (support !== false) level = support;
  const newer = support !== false;
  return requestState.run({ ninesLevel: level, ballDropThreeNet: newer, sixesLevel: newer ? 2 : 0, nassauStakes: newer,
    gameSettings: newer, gameRemoval: newer, gameSides: newer, wolfOrderChanges: newer, sixesOrderChanges: newer, rotationOrderChanges: newer,
    nassauTurnPress: newer, nassauDots: newer, hoganMurphy: newer, wolfDecline: newer, updateCode: null }, run);
}

/** Lets tests call stores directly as a client that does or does not understand Ball Drop 3 Net. */
export function runWithBallDropSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: supported, sixesLevel: 2, nassauStakes: true, gameSettings: true,
    gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true, rotationOrderChanges: true,
    nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client at a given Sixes level (true means the newest, with
 * Dots linked to Sixes; false understands no Sixes at all).
 */
export function runWithSixesSupport<T>(support: boolean | SixesLevel, run: () => T): T {
  let level: SixesLevel = 0;
  if (support === true) level = 2;
  else if (support !== false) level = support;
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: level, nassauStakes: true,
    gameSettings: true, gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true, rotationOrderChanges: true,
    nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not understand Nassau and Match
 * Play presses repriced by a stake change; every other negotiated game is understood.
 */
export function runWithNassauStakesSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: supported,
    gameSettings: true, gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true, rotationOrderChanges: true,
    nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not skip saved claims for a special
 * switched off after scoring; every other negotiated game is understood.
 */
export function runWithGameSettingsSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: supported, gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true, rotationOrderChanges: true,
    nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not understand deleted games; every
 * other negotiated game is understood.
 */
export function runWithGameRemovalSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: true, gameRemoval: supported, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true, rotationOrderChanges: true,
    nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not understand Nassau and Match Play
 * sides changed after scoring; every other negotiated game is understood.
 */
export function runWithGameSidesSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: true, gameRemoval: true, gameSides: supported, wolfOrderChanges: true, sixesOrderChanges: true, rotationOrderChanges: true,
    nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not understand an earned Wolf order changed
 * after scoring; every other negotiated game is understood.
 */
export function runWithWolfOrderChangesSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: true, gameRemoval: true, gameSides: true, wolfOrderChanges: supported, sixesOrderChanges: true, rotationOrderChanges: true,
    nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not understand a Sixes order changed after
 * scoring; every other negotiated game is understood.
 */
export function runWithSixesOrderChangesSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: true, gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: supported,
    rotationOrderChanges: true,
    nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not understand a rotating Dots or Churchie
 * order changed after scoring; every other negotiated game is understood.
 */
export function runWithRotationOrderChangesSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: true, gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true,
    rotationOrderChanges: supported, nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not understand the Nassau turn press; every
 * other negotiated game is understood.
 */
export function runWithNassauTurnPressSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: true, gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true,
    rotationOrderChanges: true, nassauTurnPress: supported, nassauDots: true, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not understand Dots linked to a Nassau; every
 * other negotiated game is understood.
 */
export function runWithNassauDotsSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: true, gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true,
    rotationOrderChanges: true, nassauTurnPress: true, nassauDots: supported, hoganMurphy: true, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not accept a Hogan with a Murphy called for
 * birdie; every other negotiated game is understood.
 */
export function runWithHoganMurphySupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: true, gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true,
    rotationOrderChanges: true, nassauTurnPress: true, nassauDots: true, hoganMurphy: supported, wolfDecline: true, updateCode: null }, run);
}

/**
 * Lets tests call stores directly as a client that does or does not understand a Wolf partner who declined;
 * every other negotiated game is understood.
 */
export function runWithWolfDeclineSupport<T>(supported: boolean, run: () => T): T {
  return requestState.run({ ninesLevel: 2, ballDropThreeNet: true, sixesLevel: 2, nassauStakes: true,
    gameSettings: true, gameRemoval: true, gameSides: true, wolfOrderChanges: true, sixesOrderChanges: true,
    rotationOrderChanges: true, nassauTurnPress: true, nassauDots: true, hoganMurphy: true, wolfDecline: supported,
    updateCode: null }, run);
}
