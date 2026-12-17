import type { PressMatchGameDefinition, NassauHoleRecord, NassauManualPress, NassauRoundContext, NassauTurnPress }
  from './nassau.js';
import type { WolfGameDefinition, WolfHoleRecord, WolfRoundInput } from './wolf.js';
import { sameWolfChoice } from './wolf.js';
import type { HoleScore, RoundScores, Scorecard } from './scoring.js';
import type { RoundGroup } from './setup.js';
import type { GamePlayerResult } from './games.js';
import type { WolfResults } from './wolf.js';
import type { DotsGameDefinition, DotsHoleRecord } from './dots.js';
import type { SixesHoleRecord } from './sixes.js';
import type { DotRoundInput } from './dot-context.js';
import { sameChurchieSpecials } from './churchie.js';

function sameValue(left: unknown, right: unknown): boolean {
  if (Array.isArray(left)) return Array.isArray(right) && left.length === right.length
    && left.every((value: unknown, index: number) => sameValue(value, right[index]));
  if (left !== null && typeof left === 'object') {
    if (right === null || typeof right !== 'object' || Array.isArray(right)) return false;
    const entries = Object.entries(left), other = Object.entries(right);
    return entries.length === other.length && entries.every(([key, value]) => other.some(([name, entry]) => name === key && sameValue(value, entry)));
  }
  return left === right;
}

export function sameDotsRecords(a: readonly DotsHoleRecord[] | undefined, b: readonly DotsHoleRecord[] | undefined): boolean {
  return (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((record) =>
    sameValue(record, b?.find((other) => other.gameId === record.gameId)));
}

export function mergeDotsRecords(edits: readonly DotsHoleRecord[], saved: readonly DotsHoleRecord[] = []): readonly DotsHoleRecord[] {
  const result = new Map(saved.map((record) => [record.gameId, record]));
  for (const edit of edits) {
    const previous = result.get(edit.gameId);
    if (previous?.rotation && (previous.number !== edit.number || !edit.rotation
      || !sameValue(previous.rotation.playerIds, edit.rotation.playerIds))) {
      throw new GameDeclarationConflictError('A saved Dots rotation cannot be replaced.', 'DOTS_ROTATION_CONFLICT');
    }
    const rotation = previous?.rotation ?? edit.rotation;
    result.set(edit.gameId, { ...edit, ...(rotation ? { rotation } : {}) });
  }
  return [...result.values()];
}

export function sameSixesRecords(a: readonly SixesHoleRecord[] | undefined, b: readonly SixesHoleRecord[] | undefined): boolean {
  if ((a?.length ?? 0) !== (b?.length ?? 0)) return false;
  return (a ?? []).every((record) => sameValue(record, b?.find((other) => other.gameId === record.gameId)));
}

/**
 * Applies Sixes edits to a hole's saved records. The P1-P4 order is immutable once saved: resending
 * the same order (with or without the server's late marker) keeps the saved receipt, and a different
 * order or hole is a conflict.
 */
export function mergeSixesRecords(edits: readonly SixesHoleRecord[], saved: readonly SixesHoleRecord[] = []): readonly SixesHoleRecord[] {
  const result = new Map(saved.map((record) => [record.gameId, record]));
  for (const edit of edits) {
    const previous = result.get(edit.gameId);
    if (!previous) {
      result.set(edit.gameId, edit);
      continue;
    }
    if (previous.number !== edit.number || !sameValue(previous.order.playerIds, edit.order.playerIds)) {
      throw new GameDeclarationConflictError('A saved Sixes order cannot be replaced.', 'SIXES_ORDER_CONFLICT');
    }
  }
  return [...result.values()];
}

export type RoundGameScoringContext = Pick<RoundScores, 'roundId' | 'layout' | 'groups' | 'cards' | 'playerTees'
  | 'courseHandicaps' | 'teeStrokeAllocation' | 'gameInputContext' | 'inputRevision'>
  & { readonly stringRulesVersion?: 1 | 2; readonly dotsCategorySweepsVersion?: 0 | 1 };

export class GameDeclarationConflictError extends Error {
  constructor(message: string, readonly code: 'NASSAU_PRESS_CONFLICT' | 'NASSAU_TURN_PRESS_CONFLICT'
    | 'WOLF_COMEBACK_CONFLICT' | 'WOLF_ORDER_CONFLICT' | 'DOTS_ROTATION_CONFLICT' | 'CHURCHY_ORDER_CONFLICT'
    | 'SIXES_ORDER_CONFLICT' = 'NASSAU_PRESS_CONFLICT') { super(message); }
}

function samePress(a: NassauManualPress, b: NassauManualPress): boolean {
  return a.id === b.id && a.parentBetId === b.parentBetId && a.matchId === b.matchId
    && a.startHole === b.startHole && a.declaredAfterHole === b.declaredAfterHole
    && a.pressingSide === b.pressingSide && a.proof === b.proof;
}

function sameTurnPress(a: NassauTurnPress, b: NassauTurnPress): boolean {
  return a.id === b.id && a.matchId === b.matchId && a.betId === b.betId
    && a.startHole === b.startHole && a.declaredAfterHole === b.declaredAfterHole
    && a.pressingSide === b.pressingSide && a.proof === b.proof;
}

/** True when two lists hold the same turn-press receipts; an absent list is an empty one. */
function sameTurnPresses(a: readonly NassauTurnPress[] = [], b: readonly NassauTurnPress[] = []): boolean {
  if (a.length !== b.length) return false;
  return a.every((press) => {
    const counterpart = b.find((entry) => entry.id === press.id);
    return counterpart !== undefined && sameTurnPress(press, counterpart);
  });
}

export function sameNassauRecords(a: readonly NassauHoleRecord[] | undefined, b: readonly NassauHoleRecord[] | undefined): boolean {
  return (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((record) => {
    const other = b?.find((entry) => entry.gameId === record.gameId);
    return other !== undefined && record.number === other.number && record.gameEtag === other.gameEtag
      && record.outcomes.length === other.outcomes.length && record.outcomes.every((outcome) =>
        other.outcomes.some((entry) => outcome.matchId === entry.matchId && outcome.outcome === entry.outcome))
      && record.presses.length === other.presses.length && record.presses.every((press) => {
        const counterpart = other.presses.find((entry) => entry.id === press.id);
        return counterpart !== undefined && samePress(press, counterpart);
      })
      && sameTurnPresses(record.turnPresses, other.turnPresses);
  });
}

/**
 * Adds a record edit's turn presses to the saved ones. Receipts are append-only: a raw-only save or a clear
 * never drops one, and a different receipt under a saved ID is a conflict.
 */
function mergeTurnPresses(
  edits: readonly NassauTurnPress[] = [], saved: readonly NassauTurnPress[] = [],
): readonly NassauTurnPress[] {
  const merged = new Map(saved.map((press) => [press.id, press]));
  for (const press of edits) {
    const old = merged.get(press.id);
    if (old && !sameTurnPress(old, press)) {
      const message = 'A saved Nassau turn press cannot be replaced.';
      throw new GameDeclarationConflictError(message, 'NASSAU_TURN_PRESS_CONFLICT');
    }
    merged.set(press.id, press);
  }
  return [...merged.values()];
}

export function sameWolfRecords(a: readonly WolfHoleRecord[] | undefined, b: readonly WolfHoleRecord[] | undefined): boolean {
  return (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((record) => {
    const other = b?.find((entry) => entry.choice.gameId === record.choice.gameId);
    return other !== undefined && record.number === other.number && record.outcome === other.outcome
      && record.recordedLate === other.recordedLate
      && sameValue(record.comeback, other.comeback)
      && sameValue(record.order, other.order)
      && sameWolfChoice(record.choice, other.choice);
  });
}

export function mergeNassauRecords(edits: readonly NassauHoleRecord[], saved: readonly NassauHoleRecord[] = []): readonly NassauHoleRecord[] {
  const result = new Map(saved.map((record) => [record.gameId, record]));
  for (const edit of edits) {
    const previous = result.get(edit.gameId);
    const outcomes = new Map(previous?.outcomes.map((outcome) => [outcome.matchId, outcome]) ?? []);
    const presses = new Map(previous?.presses.map((press) => [press.id, press]) ?? []);
    for (const outcome of edit.outcomes) {
      if (outcome.outcome === 'scores') outcomes.delete(outcome.matchId);
      else outcomes.set(outcome.matchId, outcome);
    }
    for (const press of edit.presses) {
      const old = presses.get(press.id);
      if (old && !samePress(old, press)) throw new GameDeclarationConflictError('A saved Nassau press cannot be replaced.');
      presses.set(press.id, press);
    }
    const turnPresses = mergeTurnPresses(edit.turnPresses, previous?.turnPresses);
    const { turnPresses: _sent, ...rest } = edit;
    void _sent;
    // Records without a turn press keep the shape they had before the rule existed.
    const turnPressField = turnPresses.length ? { turnPresses } : {};
    if (outcomes.size || presses.size || turnPresses.length) {
      const merged = { ...rest, outcomes: [...outcomes.values()], presses: [...presses.values()], ...turnPressField };
      result.set(edit.gameId, merged);
    } else result.delete(edit.gameId);
  }
  return [...result.values()];
}

export function mergeWolfRecords(edits: readonly WolfHoleRecord[], saved: readonly WolfHoleRecord[] = []): readonly WolfHoleRecord[] {
  const result = new Map(saved.map((record) => [record.choice.gameId, record]));
  for (const edit of edits) {
    const previous = result.get(edit.choice.gameId);
    if (previous?.order && (previous.number !== edit.number
      || edit.order && !sameValue(previous.order.playerIds, edit.order.playerIds))) {
      throw new GameDeclarationConflictError('A saved Wolf order cannot be replaced.', 'WOLF_ORDER_CONFLICT');
    }
    if (previous?.comeback && edit.comeback && !sameValue(previous.comeback, edit.comeback)) {
      throw new GameDeclarationConflictError('A saved Wolf comeback selection cannot be replaced.', 'WOLF_COMEBACK_CONFLICT');
    }
    const outcome = edit.outcome ?? previous?.outcome;
    result.set(edit.choice.gameId, { number: edit.number, choice: edit.choice,
      ...(previous?.order || edit.order ? { order: previous?.order ?? edit.order } : {}),
      ...(previous?.recordedLate || edit.recordedLate ? { recordedLate: true as const } : {}),
      ...(previous?.comeback || edit.comeback ? { comeback: previous?.comeback ?? edit.comeback } : {}),
      ...(outcome && outcome !== 'scores' ? { outcome } : {}) });
  }

  return [...result.values()];
}

export function scoreMatchesIntent(saved: HoleScore, intent: HoleScore): boolean {
  try {
    if (intent.churchy?.version === 3) {
      if (saved.churchy?.version !== 3 || saved.churchy.gameId !== intent.churchy.gameId
        || saved.churchy.number !== intent.churchy.number
        || intent.churchy.rotation && !sameValue(intent.churchy.rotation.playerIds, saved.churchy.rotation?.playerIds)
        || !sameChurchieSpecials(saved.churchy, { ...intent.churchy,
          ...(saved.churchy.rotation ? { rotation: saved.churchy.rotation } : {}) })) return false;
    } else if (intent.churchy && saved.churchy?.version === 3) return false;
    return sameNassauRecords(mergeNassauRecords(intent.nassau ?? [], saved.nassau), saved.nassau)
      && sameWolfRecords(mergeWolfRecords(intent.wolf ?? [], saved.wolf), saved.wolf)
      && sameDotsRecords(mergeDotsRecords(intent.dots ?? [], saved.dots), saved.dots)
      && sameSixesRecords(mergeSixesRecords(intent.sixes ?? [], saved.sixes), saved.sixes);
  } catch (error) {
    if (error instanceof GameDeclarationConflictError) return false;
    throw error;
  }
}

export function gameAnchorPlayerId(game: WolfGameDefinition | PressMatchGameDefinition | DotsGameDefinition, groups: readonly RoundGroup[]): string | undefined {
  return groups.find((group) => group.number === game.groupNumber)?.playerIds[0];
}

export function dotsRecordsFor(game: DotsGameDefinition, groups: readonly RoundGroup[], cards: readonly Scorecard[]): readonly DotsHoleRecord[] {
  return cards.find((card) => card.playerId === gameAnchorPlayerId(game, groups))?.holes
    .flatMap((hole) => hole.score.dots?.filter((record) => record.gameId === game.id) ?? []) ?? [];
}

export function dotsInputFromScores(round: RoundGameScoringContext): DotRoundInput {
  return { layout: round.layout, groups: round.groups, cards: round.cards,
    stringRulesVersion: round.stringRulesVersion ?? 2,
    dotsCategorySweepsVersion: round.dotsCategorySweepsVersion ?? 1,
    ...(round.playerTees?.length ? { playerLayouts: round.playerTees.map((entry) => ({ playerId: entry.playerId, layout: entry.profile.holes })) } : {}) };
}

export function nassauRecordsFor(game: PressMatchGameDefinition, groups: readonly RoundGroup[], cards: readonly Scorecard[]): readonly NassauHoleRecord[] {
  return cards.find((card) => card.playerId === gameAnchorPlayerId(game, groups))?.holes
    .flatMap((hole) => hole.score.nassau?.filter((record) => record.gameId === game.id) ?? []) ?? [];
}

export function wolfRecordsFor(game: WolfGameDefinition, groups: readonly RoundGroup[], cards: readonly Scorecard[]): readonly WolfHoleRecord[] {
  return cards.find((card) => card.playerId === gameAnchorPlayerId(game, groups))?.holes
    .flatMap((hole) => hole.score.wolf?.filter((record) => record.choice.gameId === game.id) ?? []) ?? [];
}

export function wolfInputFromScores(round: RoundGameScoringContext): WolfRoundInput {
  return { layout: round.layout, groups: round.groups, players: round.cards.map((card) => {
    const tee = round.playerTees?.find((entry) => entry.playerId === card.playerId)?.profile;
    const handicap = round.courseHandicaps?.find((entry) => entry.playerId === card.playerId);
    return { playerId: card.playerId, displayName: card.displayName, layout: tee?.holes ?? round.layout,
      strokeAllocation: tee?.strokeAllocation ?? round.teeStrokeAllocation,
      handicap: handicap?.courseHandicap ?? handicap?.unavailableReason ?? 'missing-handicap-index' };
  }) };
}

export function nassauContextFromScores(round: RoundGameScoringContext): NassauRoundContext | null {
  const context = round.gameInputContext;
  if (!context) return null;
  return { id: round.roundId, courseVersionId: context.courseVersionId,
    ...(round.inputRevision ? { inputRevision: round.inputRevision } : {}),
    teeProfile: { id: context.teeProfileId, holeCount: round.layout.length, holes: round.layout,
      strokeAllocation: round.teeStrokeAllocation === true },
    playerTees: round.playerTees ?? [], groups: round.groups,
    players: round.cards.map((card) => ({ playerId: card.playerId, displayName: card.displayName })) };
}

export function wolfResultPlayers(wolf: WolfResults): readonly GamePlayerResult[] {
  const total = (holes: GamePlayerResult['holes']) => holes.some((hole) => hole.points !== null)
    ? holes.reduce((sum, hole) => sum + (hole.points ?? 0), 0) : null;
  return wolf.players.map((player) => {
    const holes = wolf.holes.map((hole) => ({ number: hole.number,
      points: hole.transfers.find((entry) => entry.playerId === player.playerId)?.dots ?? null, strokesReceived: null }));
    return { playerId: player.playerId, displayName: player.displayName, playingHandicap: player.playingHandicap,
      status: player.status, holes, holesScored: player.holesScored, totalHoles: player.totalHoles,
      frontPoints: total(holes.filter((hole) => hole.number <= 9)),
      backPoints: total(holes.filter((hole) => hole.number > 9)), totalPoints: player.balance };
  });
}

/** Unchanged namespaces need not be echoed into bounded raw-score requests. */
export function scoreDeclarationIntent(score: HoleScore, saved: HoleScore): HoleScore {
  const { nassau, wolf, dots, sixes, churchy, ...raw } = score;
  return { ...raw,
    ...(churchy && !sameChurchieSpecials(churchy, saved.churchy) ? { churchy } : {}),
    ...(nassau && !sameNassauRecords(mergeNassauRecords(nassau, saved.nassau), saved.nassau) ? { nassau } : {}),
    ...(wolf && !sameWolfRecords(mergeWolfRecords(wolf, saved.wolf), saved.wolf) ? { wolf } : {}),
    ...(dots && !sameDotsRecords(mergeDotsRecords(dots, saved.dots), saved.dots) ? { dots } : {}),
    ...(sixes && !sameSixesRecords(mergeSixesRecords(sixes, saved.sixes), saved.sixes) ? { sixes } : {}),
  };
}
