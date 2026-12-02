/**
 * Order changes after scoring for rotating Dots (versions 2 and 3) and Churchie version 3. Both choose
 * P1-P4 on the group's first hole (or, for tee-order Churchie, in setup) and derive each hole's teams from it,
 * so a new order recalculates every played hole and no hole record needs review. See `order-history.ts`.
 */
import type { ChurchieGameDefinitionV3 } from './churchie.js';
import { currentChurchieOrder } from './churchie-v3.js';
import type { DotRoundInput } from './dot-context.js';
import type { DotsGameDefinition } from './dots.js';
import { currentDotsOrder } from './dots-rotation.js';
import { dotsRecordsFor } from './game-declarations.js';
import type { RoundGameDefinition } from './games.js';
import { changesOrder, chosenOrder, orderChangeProblem } from './order-history.js';
import type { OrderChangeProblem, OrderHistory } from './order-history.js';

/** A game whose P1-P4 rotation order may change after scoring. */
export type RotationOrderGame = Extract<DotsGameDefinition, { readonly mode: 'rotating' }> | ChurchieGameDefinitionV3;

export function hasRotationOrder(game: RoundGameDefinition | undefined): game is RotationOrderGame {
  if (game?.kind === 'dots') return game.mode === 'rotating';
  return game?.kind === 'churchy' && game.version === 3;
}

/** The P1-P4 order the game uses now, or null while it is still to be chosen on the first hole. */
export function currentRotationOrder(game: RotationOrderGame, round: DotRoundInput): readonly string[] | null {
  if (game.kind === 'dots') return currentDotsOrder(game, round, dotsRecordsFor(game, round.groups, round.cards));
  return currentChurchieOrder(game, round);
}

/** True when a rotating Dots or Churchie version 3 game changes its order history or saved player order. */
export function changesRotationOrder(previous: RoundGameDefinition, next: RoundGameDefinition): boolean {
  if (!hasRotationOrder(previous) || !hasRotationOrder(next) || previous.kind !== next.kind) return false;
  return changesOrder(previous, next);
}

/** Checks the order history of a rotating Dots or Churchie version 3 game saved after `previous`. */
export function rotationOrderProblem(previous: RotationOrderGame, next: RotationOrderGame, round: DotRoundInput,
  scoringStarted: boolean): OrderChangeProblem | null {
  return orderChangeProblem(previous, next, currentRotationOrder(previous, round), scoringStarted);
}

/** Returns `next` ready to save after `previous`, where `next.playerIds` is the P1-P4 order the scorer chose. */
export function withRotationOrder(previous: RotationOrderGame, next: RotationOrderGame, round: DotRoundInput,
  scoringStarted: boolean): RotationOrderGame {
  const chosen = chosenOrder(previous, next.playerIds, currentRotationOrder(previous, round), scoringStarted);
  return withEarlierOrders({ ...next, playerIds: chosen.playerIds }, chosen.earlierOrders);
}

function withEarlierOrders(game: RotationOrderGame, earlierOrders: OrderHistory | undefined): RotationOrderGame {
  if (earlierOrders?.length) return { ...game, earlierOrders };
  if (game.kind === 'churchy') {
    const { earlierOrders: _replaced, ...original } = game;
    void _replaced;
    return original;
  }
  const { earlierOrders: _replaced, ...original } = game;
  void _replaced;
  return original;
}
