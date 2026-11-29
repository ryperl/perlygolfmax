/**
 * Server checks for a hole save that carries a Sixes P1-P4 order receipt.
 *
 * The order is saved once, on the group-first golfer's card, on the group's first played hole.
 * It can never be replaced. When the group already had scores before the order arrives, the server
 * marks the receipt `recordedLate`, so the late recovery is visible rather than silent.
 */
import type { RoundGameDefinition } from '../../../src/domain/games.js';
import { sameSixesRecords } from '../../../src/domain/game-declarations.js';
import type { HoleScore, Scorecard } from '../../../src/domain/scoring.js';
import type { RoundGroup } from '../../../src/domain/setup.js';
import type { SixesHoleRecord } from '../../../src/domain/sixes.js';
import { sixesAnchorPlayerId, sixesFirstPlayedHole, sixesGroupMatches, sixesRecordsFor } from '../../../src/domain/sixes.js';
import { ApiError } from '../errors.js';

export interface SixesWriteInput {
  readonly games: readonly RoundGameDefinition[];
  /** The saved game configuration revision; receipts must name it. */
  readonly gameEtag: string | undefined;
  readonly groups: readonly RoundGroup[];
  readonly layoutNumbers: readonly number[];
  /** Saved cards before this write. */
  readonly cards: readonly Scorecard[];
  readonly playerId: string;
  readonly holeNumber: number;
  /** What the client sent. */
  readonly sent: HoleScore;
  /** The hole as saved before this write. */
  readonly before: HoleScore;
  /** The hole about to be saved, with earlier extras already preserved. */
  readonly next: HoleScore;
}

/** Refuses a receipt that does not fit the saved game, group, hole or card. */
function checkNewReceipt(record: SixesHoleRecord, input: SixesWriteInput): void {
  const game = input.games.find((entry) => entry.id === record.gameId);
  if (game?.kind !== 'sixes' || record.gameEtag !== input.gameEtag || record.number !== input.holeNumber
    || sixesAnchorPlayerId(game, input.groups) !== input.playerId || !sixesGroupMatches(game, input.groups)
    || !record.order.playerIds.every((id) => game.playerIds.includes(id))) {
    throw new ApiError(409, 'SIXES_SETUP_CHANGED');
  }
  const round = { layoutNumbers: input.layoutNumbers, groups: input.groups, cards: input.cards };
  const saved = sixesRecordsFor(game, input.groups, input.cards)[0];
  if (saved && saved.number !== input.holeNumber) throw new ApiError(409, 'SIXES_ORDER_CONFLICT');
  const firstPlayed = sixesFirstPlayedHole(game, round);
  if (firstPlayed !== null && firstPlayed !== input.holeNumber) throw new ApiError(409, 'SIXES_SETUP_CHANGED');
}

/** True when any of the game's golfers already had a saved score before this order arrived. */
function scoredBeforeOrder(record: SixesHoleRecord, input: SixesWriteInput): boolean {
  const game = input.games.find((entry) => entry.id === record.gameId);
  if (game?.kind !== 'sixes') return false;
  const round = { layoutNumbers: input.layoutNumbers, groups: input.groups, cards: input.cards };
  return sixesFirstPlayedHole(game, round) !== null;
}

/**
 * Validates the Sixes receipts in a hole save and returns the hole to store, with new late
 * receipts marked by the server. Raw-only saves and resent receipts keep the saved receipt as is.
 */
export function applySixesWrite(input: SixesWriteInput): HoleScore {
  if (sameSixesRecords(input.next.sixes, input.before.sixes)) return input.next;
  // Clients never mark lateness themselves; the server decides it from saved scores.
  const claimsLate = input.sent.sixes?.some((record) => record.order.recordedLate !== undefined
    && !input.before.sixes?.some((entry) => entry.gameId === record.gameId));
  if (claimsLate) throw new ApiError(400, 'INVALID_SIXES_ORDER');
  const stored: SixesHoleRecord[] = [];
  for (const record of input.next.sixes ?? []) {
    const previous = input.before.sixes?.find((entry) => entry.gameId === record.gameId);
    if (previous) {
      stored.push(previous);
      continue;
    }
    checkNewReceipt(record, input);
    const order = { playerIds: record.order.playerIds,
      ...(scoredBeforeOrder(record, input) ? { recordedLate: true as const } : {}) };
    stored.push({ number: record.number, gameId: record.gameId, gameEtag: record.gameEtag, order });
  }
  return { ...input.next, sixes: stored };
}
