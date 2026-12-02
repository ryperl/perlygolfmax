import type { DotHoleContext, DotRoundInput } from './dot-context.js';
import type { DotsGameDefinition, DotsHoleRecord, DotsRotationStart } from './dots.js';
import type { PartnerOrderMode } from './partner-rotation.js';
import { groupFirstPlayedHole, isFourDistinct, partnerRotationHoles, playingCircuit } from './partner-rotation.js';

export interface DotsRotationContext {
  readonly firstHole: number | null;
  readonly rotation?: DotsRotationStart;
  readonly contexts: readonly DotHoleContext[];
}

function circuit(round: DotRoundInput, groupNumber: number): readonly number[] {
  const group = round.groups.find((entry) => entry.number === groupNumber);
  return playingCircuit(round.layout.map((hole) => hole.number), group);
}

export function dotsFirstPlayedHole(round: DotRoundInput, groupNumber: number): number | null {
  const group = round.groups.find((entry) => entry.number === groupNumber);
  return groupFirstPlayedHole(circuit(round, groupNumber), group, round.cards);
}

/** Version 2 always used the tee-flip cycle; version 3 chooses tee flip or approach rank. */
function dotsOrderMode(game: DotsGameDefinition): PartnerOrderMode {
  if (game.version === 3 && game.orderMode === 'approach') return 'approach';
  return 'tee-flip';
}

/**
 * The P1-P4 order in use: the saved receipt's, or after an order change the game's saved player order. The
 * receipt keeps fixing the first hole either way.
 */
function currentRotation(game: DotsGameDefinition, receipt: DotsHoleRecord | undefined): DotsRotationStart | undefined {
  if (!receipt?.rotation) return undefined;
  if (game.earlierOrders?.length) return { playerIds: game.playerIds };
  return receipt.rotation;
}

/** The P1-P4 order a rotating Dots game uses now, or null while it is still to be chosen on the first played hole. */
export function currentDotsOrder(game: DotsGameDefinition, round: DotRoundInput,
  records: readonly DotsHoleRecord[]): readonly string[] | null {
  if (game.mode !== 'rotating') return null;
  return dotsRotationContext(game, round, records).rotation?.playerIds ?? null;
}

/** A saved receipt fixes the cycle origin even when earlier raw scores are later corrected. */
export function dotsRotationContext(
  game: DotsGameDefinition, round: DotRoundInput, records: readonly DotsHoleRecord[],
): DotsRotationContext {
  const numbers = circuit(round, game.groupNumber);
  const receipts = records.filter((record) => record.gameId === game.id && record.rotation !== undefined);
  const receipt = receipts[0];
  const rotation = currentRotation(game, receipt);
  const firstHole = receipt?.number ?? dotsFirstPlayedHole(round, game.groupNumber);
  const group = round.groups.find((entry) => entry.number === game.groupNumber);
  const valid = game.mode === 'rotating' && receipts.length <= 1 && numbers.length > 0
    && new Set(numbers).size === numbers.length
    && isFourDistinct(group?.playerIds) && isFourDistinct(game.playerIds)
    && game.playerIds.every((id) => group?.playerIds.includes(id))
    && (!rotation || !receipt || isFourDistinct(rotation.playerIds)
      && rotation.playerIds.every((id) => game.playerIds.includes(id)) && numbers.includes(receipt.number));
  const holes = partnerRotationHoles({ circuit: numbers, firstHole, order: rotation?.playerIds, valid,
    rotationHoles: game.mode === 'rotating' ? game.rotationHoles : 3, orderMode: dotsOrderMode(game) });
  const contexts = holes.map((hole): DotHoleContext => {
    if (hole.status === 'ready') return { number: hole.number, status: 'ready', sides: hole.sides, multiplier: 1 };
    const reason = hole.status === 'pending' ? 'missing-dots-rotation' : 'invalid-dots-rotation';
    return { number: hole.number, status: hole.status, sides: [], multiplier: 1, reason };
  });
  return { firstHole, ...(rotation ? { rotation } : {}), contexts };
}
