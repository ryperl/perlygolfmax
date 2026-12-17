import type { RoundGameDefinition } from '../../../src/domain/games.js';
import { sameGameDefinitions } from '../../../src/domain/games.js';
import { changeAllowedAfterScoring, identicalGameDefinitions } from '../../../src/domain/game-money.js';
import type { RoundSnapshot } from '../../../src/domain/setup.js';
import type { Scorecard } from '../../../src/domain/scoring.js';
import type { DotRoundInput } from '../../../src/domain/dot-context.js';
import { dotsDefinitionMatchesRound } from '../../../src/contracts/dots.js';
import { ApiError } from '../errors.js';
import { isPublicInternalGameDefinition, preservesProtectedGameDefinitions, savedGameKindChangeAllowed }
  from '../../../src/domain/internal-game-management.js';
import { hasConflictingSweep } from '../../../src/domain/internal-games.js';
import { linkedNinesGame, linkedSixesGame, sixesLinkSpecialsSupported } from '../../../src/domain/linked-dots.js';
import { linkedNassauGame, nassauGolfers, nassauLinkSpecialsSupported } from '../../../src/domain/nassau-dots.js';
import { isNassauLinkedDots } from '../../../src/domain/dots.js';
import type { DotsGameDefinition } from '../../../src/domain/dots.js';
import type { NassauGameDefinition } from '../../../src/domain/nassau.js';

export function isPublicInternalGame(game: RoundGameDefinition): boolean {
  return isPublicInternalGameDefinition(game);
}

export function dotRound(round: RoundSnapshot, cards: readonly Scorecard[]): DotRoundInput {
  return { layout: round.teeProfile.holes, groups: round.groups, cards,
    playerLayouts: round.players.map((player) => ({ playerId: player.playerId,
      layout: round.playerTees?.find((tee) => tee.playerId === player.playerId)?.profile.holes ?? round.teeProfile.holes })) };
}

export function definitionCards(round: RoundSnapshot): readonly Scorecard[] {
  return round.players.map((player) => ({ playerId: player.playerId, displayName: player.displayName,
    holes: [], etag: null, updatedAt: null }));
}

/** The point games Dots may link to besides Wolf, each with its own link rules. */
const pointGameLinks = {
  nines: linkedNinesGame,
  sixes: linkedSixesGame,
} as const;

type PointGameKind = keyof typeof pointGameLinks;

function isPointGameKind(kind: RoundGameDefinition['kind']): kind is PointGameKind {
  return kind === 'nines' || kind === 'sixes';
}

/**
 * A Dots game linked to Nines or Sixes must be a valid link when this save creates or changes the
 * Dots game, or when its target only now became that game. A pair left stale by a later group change
 * stays saved (its results are unavailable) so unrelated edits still work, and it can be repaired one
 * game at a time: the point game first, then the Dots game. Sixes owns the High/Low Sweep, so a Dots
 * game linked to it may not add an automatic Sweep.
 */
function requireValidPointGameLinks(before: readonly RoundGameDefinition[], after: readonly RoundGameDefinition[],
  round: RoundSnapshot): void {
  for (const game of after) {
    if (game.kind !== 'dots' || game.mode !== 'linked') continue;
    const linked = after.find((entry) => entry.id === game.linkedGameId);
    if (!linked || !isPointGameKind(linked.kind)) continue;
    const previousDots = before.find((entry) => entry.id === game.id);
    // sameGameDefinitions ignores sweepRule, and dropping manual-v1 would turn Sweep automatic.
    const dotsUnchanged = previousDots?.kind === 'dots' && sameGameDefinitions([previousDots], [game])
      && previousDots.sweepRule === game.sweepRule;
    const wasSameKind = before.find((entry) => entry.id === linked.id)?.kind === linked.kind;
    if (dotsUnchanged && wasSameKind) continue;
    if (linked.kind === 'sixes' && !sixesLinkSpecialsSupported(game)) throw new ApiError(400, 'INCOMPATIBLE_SWEEP_RULES');
    if (!pointGameLinks[linked.kind](game, after, round.groups)) throw new ApiError(400, 'INVALID_DOTS_LINK');
  }
}

/** True when a save changes which golfers play a Nassau, not only how they are split into sides. */
function changesNassauGolfers(previous: RoundGameDefinition | undefined, next: NassauGameDefinition): boolean {
  if (previous?.kind !== 'nassau') return true;
  const before = [...nassauGolfers(previous)].sort().join('|');
  const after = [...nassauGolfers(next)].sort().join('|');
  return before !== after;
}

/**
 * The specials a Nassau cannot carry: an automatic Sweep (a Nassau plays no High/Low) and, without partners,
 * Assassin. Refused with the same codes as the Sixes and Nines links.
 */
function requireNassauLinkSpecials(game: DotsGameDefinition, nassau: NassauGameDefinition): void {
  if (nassauLinkSpecialsSupported(game, nassau)) return;
  const automaticSweep = game.specials.some((special) => special.kind === 'sweep') && game.sweepRule !== 'manual-v1';
  if (automaticSweep) throw new ApiError(400, 'INCOMPATIBLE_SWEEP_RULES');
  throw new ApiError(400, 'INVALID_DOTS_LINK');
}

/**
 * A Dots game linked to a Nassau must carry a price per dot, and only such a link may. It must be a valid link
 * when this save creates or changes the Dots game, makes its target a Nassau, or changes the Nassau's golfers:
 * linked Dots keeps its golfers once scored, so a Nassau that plays other golfers would leave it unavailable for
 * good. Rearranging the same golfers into new sides is fine; every hole is recalculated with them.
 */
function requireValidNassauLinks(before: readonly RoundGameDefinition[], after: readonly RoundGameDefinition[],
  round: RoundSnapshot): void {
  for (const game of after) {
    if (game.kind !== 'dots' || game.mode !== 'linked') continue;
    const linked = after.find((entry) => entry.id === game.linkedGameId);
    const priced = isNassauLinkedDots(game);
    if (linked?.kind !== 'nassau') {
      if (priced) throw new ApiError(400, 'INVALID_DOTS_LINK');
      continue;
    }
    if (!priced) throw new ApiError(400, 'INVALID_DOTS_LINK');
    const previousDots = before.find((entry) => entry.id === game.id);
    const dotsUnchanged = previousDots?.kind === 'dots' && identicalGameDefinitions(previousDots, game);
    const previousBase = before.find((entry) => entry.id === linked.id);
    if (dotsUnchanged && !changesNassauGolfers(previousBase, linked)) continue;
    requireNassauLinkSpecials(game, linked);
    if (!linkedNassauGame(game, after, round.groups)) throw new ApiError(400, 'INVALID_DOTS_LINK');
  }
}

/**
 * Deleting a Wolf, Nines, Sixes or Nassau game also deletes the Dots game linked to it in the same save:
 * linked Dots takes its sides, and its stake or price, from its base game, so it cannot stand alone.
 */
function requireLinkedDotsDeletedWithBase(before: readonly RoundGameDefinition[],
  after: readonly RoundGameDefinition[]): void {
  for (const game of after) {
    if (game.kind !== 'dots' || game.mode !== 'linked') continue;
    const baseWasSaved = before.some((entry) => entry.id === game.linkedGameId);
    const baseKept = after.some((entry) => entry.id === game.linkedGameId);
    if (baseWasSaved && !baseKept) throw new ApiError(400, 'INVALID_DOTS_LINK');
  }
}

function sameGameList(before: readonly RoundGameDefinition[], after: readonly RoundGameDefinition[]): boolean {
  return before.length === after.length && before.every((game, index) => {
    const other = after[index];
    return other !== undefined && identicalGameDefinitions(game, other);
  });
}

export function validateInternalGameChanges(
  before: readonly RoundGameDefinition[], after: readonly RoundGameDefinition[], round: RoundSnapshot,
  publicOnly: boolean,
): void {
  if (publicOnly && (!preservesProtectedGameDefinitions(before, after)
    || after.some((game) => {
      const previous = before.find((saved) => saved.id === game.id);
      return (!previous || !sameGameDefinitions([previous], [game]))
        && (!isPublicInternalGame(game) || previous !== undefined && !isPublicInternalGame(previous));
    }))) throw new ApiError(403, 'SCORES_OWNER_REQUIRED');
  const affected = new Set<number>();
  for (const game of after) {
    const previous = before.find((saved) => saved.id === game.id);
    if (publicOnly && previous && isPublicInternalGame(previous) && isPublicInternalGame(game)
      && (previous.kind === 'dots' || previous.kind === 'wolf' || previous.kind === 'churchy')
      && (game.kind === 'dots' || game.kind === 'wolf' || game.kind === 'churchy')
      && previous.groupNumber !== game.groupNumber) throw new ApiError(403, 'SCORES_OWNER_REQUIRED');
    if (previous?.kind === 'wolf' && game.kind === 'wolf' && previous.version !== game.version) {
      throw new ApiError(400, 'WOLF_REQUIRES_NEW_GAME');
    }
    if (previous?.kind === 'dots' && game.kind === 'dots' && previous.version !== game.version) {
      if (previous.version !== 2 || game.version !== 3) {
        throw new ApiError(400, 'DOTS_REQUIRES_NEW_GAME');
      }
      if (round.scoringStarted) throw new ApiError(409, 'MATCH_SETUP_LOCKED');
    }
    const lockedOnceScored = game.kind === 'dots' || game.kind === 'wolf' && game.version === 2
      || previous?.kind === 'dots' || previous?.kind === 'wolf' && previous.version === 2;
    // sameGameDefinitions skips the Sweep rules, so a Sweep-only change is still checked below.
    if (previous && identicalGameDefinitions(previous, game)) continue;
    if (previous && !savedGameKindChangeAllowed(previous.kind ?? 'stableford', game.kind ?? 'stableford')) {
      throw new ApiError(400, 'INTERNAL_GAME_REQUIRES_NEW_GAME');
    }
    if (game.kind === 'dots' || game.kind === 'wolf' || game.kind === 'churchy') {
      if (previous && previous.kind !== game.kind) throw new ApiError(400, 'INTERNAL_GAME_REQUIRES_NEW_GAME');
      affected.add(game.groupNumber);
      if (previous) {
        affected.add(previous.groupNumber);
      }
    }
    const allowedAfterScoring = previous !== undefined && changeAllowedAfterScoring(previous, game);
    if (round.scoringStarted && lockedOnceScored && !allowedAfterScoring) {
      throw new ApiError(409, 'MATCH_SETUP_LOCKED');
    }
    if (game.kind === 'dots' && !dotsDefinitionMatchesRound(game, dotRound(round, definitionCards(round)))) {
      throw new ApiError(400, 'INVALID_DOTS_GROUP');
    }
  }
  // Organizer-run events keep game settings with the organizer once scoring starts, Sweep rules included.
  if (publicOnly && round.scoringStarted && !sameGameList(before, after)) {
    throw new ApiError(409, 'MATCH_SETUP_LOCKED');
  }
  requireLinkedDotsDeletedWithBase(before, after);
  requireValidPointGameLinks(before, after, round);
  requireValidNassauLinks(before, after, round);
  for (const groupNumber of affected) {
    const peers = after.filter((game) => (game.kind === 'dots' || game.kind === 'wolf' || game.kind === 'churchy')
      && game.groupNumber === groupNumber);
    const bases = peers.filter((game) => game.kind === 'wolf' || game.kind === 'churchy');
    if (bases.some((game) => game.kind === 'wolf' && hasConflictingSweep(after, game.id))) {
      throw new ApiError(400, 'INCOMPATIBLE_SWEEP_RULES');
    }
    if (bases.length > 1 || peers.some((game) => game.kind === 'churchy')
      && peers.some((game) => game.kind === 'dots')) throw new ApiError(400, 'INCOMPATIBLE_INTERNAL_GAMES');
    for (const game of peers) {
      if (game.kind !== 'dots') continue;
      const linked = game.mode === 'linked' ? after.find((entry) => entry.id === game.linkedGameId) : undefined;
      // Dots linked to Nines or Sixes is checked by requireValidPointGameLinks, and to a Nassau by
      // requireValidNassauLinks.
      const checkedElsewhere = linked?.kind === 'nines' || linked?.kind === 'sixes' || linked?.kind === 'nassau';
      if (game.mode === 'linked' && checkedElsewhere) continue;
      if (game.mode === 'linked' && (linked?.kind !== 'wolf' || linked.version !== 2
        || linked.groupNumber !== game.groupNumber || linked.playerIds.length !== game.playerIds.length
        || !linked.playerIds.every((id) => game.playerIds.includes(id))
        || after.filter((entry) => entry.kind === 'dots' && entry.mode === 'linked'
          && entry.linkedGameId === game.linkedGameId).length !== 1)) {
        throw new ApiError(400, 'INVALID_DOTS_LINK');
      }
    }
  }
}
