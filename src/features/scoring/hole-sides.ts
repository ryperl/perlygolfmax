import { churchiePairs, churchyV3Context, churchyV3Records } from '../../domain/churchie';
import type { ChurchieSpecialsV3 } from '../../domain/churchie';
import { dotsRotationContext } from '../../domain/dots';
import type { DotsGameDefinition, DotsHoleRecord } from '../../domain/dots';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';

/** Two sides of golfer IDs, as the hole's partnered game pairs them. */
export type HoleSides = readonly [readonly string[], readonly string[]];

/** Unsaved records for this hole, so a partner order chosen on the first hole shows before it saves. */
export interface StagedSideRecords {
  readonly dots?: readonly DotsHoleRecord[] | undefined;
  readonly churchie?: ChurchieSpecialsV3 | undefined;
}

/** The group's first card holds group-wide receipts such as the partner order. */
function anchorDotsRecords(round: RoundScores, game: DotsGameDefinition): readonly DotsHoleRecord[] {
  const anchor = round.groups.find((group) => group.number === game.groupNumber)?.playerIds[0];
  const card = round.cards.find((entry) => entry.playerId === anchor);
  if (!card) return [];
  return card.holes.flatMap((hole) => hole.score.dots ?? []).filter((record) => record.gameId === game.id);
}

/** Saved records with this hole's staged record in place of the saved one. */
function withStaged<T extends { readonly number: number }>(saved: readonly T[], staged: T | undefined,
  holeNumber: number): readonly T[] {
  if (!staged) return saved;
  return [...saved.filter((record) => record.number !== holeNumber), staged];
}

function twoSides(sides: readonly (readonly string[])[]): HoleSides | null {
  const [first, second] = sides;
  if (sides.length !== 2 || !first || !second || first.length === 0 || second.length === 0) return null;
  return [first, second];
}

function dotsSides(round: RoundScores, game: DotsGameDefinition, holeNumber: number,
  staged: StagedSideRecords): HoleSides | null {
  if (game.mode === 'fixed') {
    return twoSides([game.partnerIds.slice(0, 2), game.partnerIds.slice(2)]);
  }
  if (game.mode !== 'rotating') return null;
  const stagedRecord = staged.dots?.find((record) => record.gameId === game.id && record.number === holeNumber);
  const records = withStaged(anchorDotsRecords(round, game), stagedRecord, holeNumber);
  const context = dotsRotationContext(game, round, records).contexts.find((entry) => entry.number === holeNumber);
  if (context?.status !== 'ready') return null;
  return twoSides(context.sides);
}

function churchieSides(round: RoundScores, game: Extract<RoundGameDefinition, { readonly kind: 'churchy' }>,
  holeNumber: number, staged: StagedSideRecords): HoleSides | null {
  // Versions 1 and 2 pair the saved P1–P4 order by printed hole number, as their results do.
  if (game.version !== 3) return churchiePairs(game.playerIds, holeNumber);
  const stagedRecord = staged.churchie?.gameId === game.id ? staged.churchie : undefined;
  const records = withStaged(churchyV3Records(game, round.groups, round.cards), stagedRecord, holeNumber);
  const context = churchyV3Context(game, round, records).contexts.find((entry) => entry.number === holeNumber);
  if (context?.status !== 'ready') return null;
  return twoSides(context.sides);
}

function gameSides(round: RoundScores, game: RoundGameDefinition, groupNumber: number, holeNumber: number,
  staged: StagedSideRecords): HoleSides | null | undefined {
  if (game.kind === 'dots' && game.groupNumber === groupNumber) return dotsSides(round, game, holeNumber, staged);
  if (game.kind === 'churchy' && game.groupNumber === groupNumber && round.churchyEnabled === true) {
    return churchieSides(round, game, holeNumber, staged);
  }
  // Other games either have no sides or decide them on the hole (a Wolf's partner), so they say nothing here.
  return undefined;
}

function sameSides(a: HoleSides, b: HoleSides): boolean {
  const key = (sides: HoleSides) => sides.map((side) => [...side].sort().join(',')).sort().join('|');
  return key(a) === key(b);
}

/**
 * The two sides playing this hole for the group's partnered Dots or Churchie game, for the specials header.
 * Null when no such game pairs the group, its order is still pending, or two games pair it differently: the
 * header then shows nothing rather than one game's sides as if they were everyone's.
 */
export function holeSides(round: RoundScores, groupNumber: number, holeNumber: number,
  staged: StagedSideRecords = {}): HoleSides | null {
  let found: HoleSides | null = null;
  for (const game of round.games?.configuration.games ?? []) {
    const sides = gameSides(round, game, groupNumber, holeNumber, staged);
    if (sides === undefined) continue;
    if (sides === null) return null;
    if (found === null) found = sides;
    else if (!sameSides(found, sides)) return null;
  }
  return found;
}
