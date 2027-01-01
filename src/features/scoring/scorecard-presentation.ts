import type { CourseHole } from '../../domain/catalog';
import type { RoundScores, Scorecard } from '../../domain/scoring';
import type { BallDropFormat, GamePlayerResult, GameTeamResult, RoundGameDefinition, RoundGameResult } from '../../domain/games';
import { gameDisplayName, gameUnavailableMessage } from '../games';
import { summarizeGross } from '../../domain/scoring';
import { ballDropCountingBases, visibleGames } from '../../domain/games';
import { handicapStrokesForHole } from '../../domain/stableford';
import { hasStrokeAllocation } from '../../domain/tees';
import { gameHandicap } from '../../domain/game-handicaps';
import type { PlayerCourseHandicap } from '../../domain/scoring';
import type { RoundGroup } from '../../domain/setup';
import type { WolfGameDefinition } from '../../domain/wolf';
import type { NinesGameDefinition } from '../../domain/nines';
import { linkedNinesGame, linkedSixesGame } from '../../domain/linked-dots';
import { isNassauLinkedDots } from '../../domain/dots';
import type { SixesGameDefinition } from '../../domain/sixes';
import { dotsSpecialCatalog } from '../../domain/dots';
import { combinedGamePlayers } from '../../domain/dots-high-low';

export function scorecardHandicapStrokes(
  handicap: number | null | undefined, layout: readonly CourseHole[], enabled: boolean | undefined,
): ReadonlyMap<number, number> | null {
  if (typeof handicap !== 'number' || !Number.isSafeInteger(handicap) || ![9, 18].includes(layout.length)) return null;
  if (handicap === 0) return new Map(layout.map((hole) => [hole.number, 0]));
  if (!hasStrokeAllocation({ holes: layout, strokeAllocation: enabled === true })) return null;
  return new Map(layout.map((hole) => [hole.number, handicapStrokesForHole(handicap, hole.allocation, layout.length)]));
}

export function summarizeCard(card: Scorecard, layout: readonly CourseHole[]) {
  const saved = new Map(card.holes.map((hole) => [hole.number, hole]));
  const entries = layout.flatMap((hole) => {
    const entry = saved.get(hole.number);
    return entry ? [entry] : [];
  });
  const summary = summarizeGross(entries);
  return {
    total: summary.recordedHoles === 0 ? null : summary.recordedStrokes,
    completed: summary.numericHoles,
    missing: entries.length !== layout.length,
    complete: entries.length === layout.length && summary.completeGross !== null,
  };
}

const genericRoundBonusNote = 'Total includes round bonuses';

function dotsAwardLabel(kind: string): string {
  return dotsSpecialCatalog.find((entry) => entry.kind === kind)?.label ?? 'Round bonus';
}

/**
 * The note under a golfer's Dots row. Round-only bonuses such as King of the Hill belong to no hole, so
 * Out plus In falls short of Total; naming the golfer's own bonuses explains the gap on the card itself.
 */
export function dotsRoundBonusNote(game: ScorecardGame | undefined, playerId: string): string {
  const awards = game?.result?.dots?.awards ?? [];
  const bonuses = awards.filter((award) => award.number === null && award.recipientIds.includes(playerId));
  if (bonuses.length === 0) return genericRoundBonusNote;
  const parts = bonuses.map((award) => `${dotsAwardLabel(award.kind)} +${String(award.dots)}`);
  return `Total includes ${parts.join(', ')}`;
}

export function cardTotalText(card: Scorecard, layout: readonly CourseHole[]): string {
  const summary = summarizeCard(card, layout);
  return summary.total === null ? '—' : `${String(summary.total)}${summary.complete ? '' : '*'}`;
}

export interface ScorecardGame {
  readonly definition: RoundGameDefinition;
  readonly result: RoundGameResult | undefined;
  /** The Wolf, Nines or Sixes game a linked Dots game takes its sides, handicaps and money from. */
  readonly linkedBase?: {
    readonly definition: WolfGameDefinition | NinesGameDefinition | SixesGameDefinition;
    readonly result: RoundGameResult | undefined;
  };
  /** Set when the result adds the linked base game to the Dots specials, rather than showing one game alone. */
  readonly combined?: CombinedScorecardGame;
}

/** A base game and the Dots game linked to it, offered on the scorecard as one choice. */
export interface CombinedScorecardGame {
  readonly id: string;
  readonly label: string;
  /** Wolf counts dots; Nines, Sixes and 3s count points. */
  readonly unit: 'dots' | 'points';
}

/** The value of this game in the scorecard's Game list. */
export function scorecardGameId(game: ScorecardGame): string {
  return game.combined?.id ?? game.definition.id;
}

export function scorecardGameName(game: ScorecardGame): string {
  return game.combined?.label ?? gameDisplayName(game.definition);
}

export function scorecardUsesStrokesOff(game: ScorecardGame | undefined): boolean {
  const definition = game?.linkedBase?.definition ?? game?.definition;
  if (definition?.kind === 'dots') return definition.highLow?.handicapRule === 'group-low-v1';
  return definition !== undefined && definition.basis === 'net'
    && (definition.handicapRule === 'group-low-v1'
      || definition.handicapRule === undefined && (definition.kind === 'churchy' || definition.kind === 'wolf'));
}

export function scorecardStrokeHandicap(
  game: ScorecardGame | undefined, playerId: string, courseHandicaps: readonly PlayerCourseHandicap[] | undefined,
  groups: readonly RoundGroup[],
): { readonly value: number | null | undefined; readonly basis: 'CH' | 'SO' } {
  const course = { value: courseHandicaps?.find((entry) => entry.playerId === playerId)?.courseHandicap, basis: 'CH' as const };
  if (!scorecardUsesStrokesOff(game)) return course;
  const source = game?.linkedBase ?? game;
  if (!source) return course;
  const definition = source.definition;
  if ('groupNumber' in definition && !groups.some((group) => group.number === definition.groupNumber
    && group.playerIds.includes(playerId))) return course;
  if (definition.kind !== 'dots' && definition.handicapRule === undefined) {
    return { value: source.result?.players.find((player) => player.playerId === playerId)?.playingHandicap ?? null, basis: 'SO' };
  }
  const value = gameHandicap('group-low-v1', playerId, courseHandicaps?.map((entry) => ({
    playerId: entry.playerId, handicap: entry.courseHandicap ?? entry.unavailableReason ?? null,
  })) ?? [], groups);
  return { value: typeof value === 'number' ? value : null, basis: 'SO' };
}

/**
 * Games whose golfers may be only part of their saved group: match games, and Dots linked to a Nassau, which plays
 * the Nassau's golfers. A scorecard shows them when any of its golfers plays, rather than requiring all of them.
 */
export function playsPartOfGroup(game: RoundGameDefinition): boolean {
  if (game.kind === 'nassau' || game.kind === 'match-play') return true;
  return game.kind === 'dots' && isNassauLinkedDots(game);
}

function gameGolfers(game: RoundGameDefinition): readonly string[] {
  if (game.kind === 'nassau' || game.kind === 'match-play') return game.sides.flatMap((side) => side.playerIds);
  if ('playerIds' in game) return game.playerIds;
  return [];
}

/** Whether the scorecard for these golfers offers a game: every golfer must play it, or any for a part-group game. */
function scorecardShowsGame(game: RoundGameDefinition, playerIds: readonly string[] | undefined): boolean {
  if (playerIds === undefined) return true;
  const golfers = gameGolfers(game);
  if (playsPartOfGroup(game)) return playerIds.some((id) => golfers.includes(id));
  const golferGame = game.kind === 'churchy' || game.kind === 'wolf' || game.kind === 'dots' || game.kind === 'nines'
    || game.kind === 'sixes';
  if (!golferGame) return true;
  return playerIds.length > 0 && playerIds.every((id) => golfers.includes(id));
}

function scorecardGames(round: RoundScores, playerIds: readonly string[] | undefined): readonly RoundGameDefinition[] {
  return visibleGames(round.games?.configuration.games ?? [], round.churchyEnabled)
    .filter((game) => scorecardShowsGame(game, playerIds));
}

/**
 * Both games' points for each golfer. As on the Board, a subtotal or total stays unknown until both games have
 * one, so a known part never passes for the combined number.
 */
function combinedPlayers(specials: readonly GamePlayerResult[],
  base: readonly GamePlayerResult[]): readonly GamePlayerResult[] {
  return combinedGamePlayers(specials, base).map((player) => {
    const parts = [specials, base].map((players) => players.find((entry) => entry.playerId === player.playerId));
    const bothKnow = (key: 'frontPoints' | 'backPoints' | 'totalPoints') =>
      parts.every((part) => part !== undefined && part[key] !== null);
    return { ...player,
      frontPoints: bothKnow('frontPoints') ? player.frontPoints : null,
      backPoints: bothKnow('backPoints') ? player.backPoints : null,
      totalPoints: bothKnow('totalPoints') ? player.totalPoints : null };
  });
}

/** Adds the linked base game to a Dots game's results, or undefined when the two do not count together. */
function combinedGame(game: ScorecardGame): ScorecardGame | undefined {
  const base = game.linkedBase;
  if (!base || game.definition.kind !== 'dots') return undefined;
  // Legacy Wolf keeps a signed transfer balance, which is not a count of earned dots.
  if (base.definition.kind === 'wolf' && base.definition.version !== 2) return undefined;
  const combined: CombinedScorecardGame = {
    id: `combined:${base.definition.id}:${game.definition.id}`,
    label: `${gameDisplayName(base.definition)} + ${gameDisplayName(game.definition)}`,
    unit: base.definition.kind === 'wolf' ? 'dots' : 'points',
  };
  if (!game.result || !base.result) return { ...game, result: undefined, combined };
  return { ...game, combined,
    result: { ...game.result, players: combinedPlayers(game.result.players, base.result.players) } };
}

/** Every base game with linked Dots these golfers play, each as one combined scorecard choice. */
export function combinedScorecardGames(round: RoundScores, playerIds?: readonly string[]): readonly ScorecardGame[] {
  return scorecardGames(round, playerIds).flatMap((definition) => {
    if (definition.kind !== 'dots' || definition.mode !== 'linked') return [];
    const combined = combinedGame(singleGame(round, definition));
    return combined ? [combined] : [];
  });
}

/**
 * The game a scorecard shows: the chosen one, or by default the combined total of a base game and its linked
 * Dots, then the first game. Null means strokes only.
 */
export function scorecardGame(round: RoundScores, gameId?: string | null, playerIds?: readonly string[]): ScorecardGame | undefined {
  if (gameId === null) return undefined;
  const games = scorecardGames(round, playerIds);
  const chosen = games.find((game) => game.id === gameId);
  if (chosen) return singleGame(round, chosen);
  const combinations = combinedScorecardGames(round, playerIds);
  const combined = combinations.find((game) => scorecardGameId(game) === gameId) ?? combinations[0];
  if (combined) return combined;
  const first = games.find((game) => game.kind !== 'nassau') ?? games[0];
  return first ? singleGame(round, first) : undefined;
}

/** One game alone, with the base game its linked Dots belongs to. */
function singleGame(round: RoundScores, definition: RoundGameDefinition): ScorecardGame {
  const linked = definition.kind === 'dots' && definition.mode === 'linked'
    ? round.games?.configuration.games.find((game) => game.id === definition.linkedGameId) : undefined;
  const compatibleWolf = linked?.kind === 'wolf' && definition.kind === 'dots'
    && linked.groupNumber === definition.groupNumber && linked.playerIds.length === definition.playerIds.length
    && linked.playerIds.every((id) => definition.playerIds.includes(id))
    && round.games?.configuration.games.filter((game) => game.kind === 'dots' && game.mode === 'linked'
      && game.linkedGameId === linked.id).length === 1;
  const linkedNines = definition.kind === 'dots'
    ? linkedNinesGame(definition, round.games?.configuration.games ?? [], round.groups) : undefined;
  const linkedSixes = definition.kind === 'dots'
    ? linkedSixesGame(definition, round.games?.configuration.games ?? [], round.groups) : undefined;
  const base = compatibleWolf ? linked : linkedNines ?? linkedSixes;
  return { definition, result: round.games?.results.find((result) => result.gameId === definition.id),
    ...(base ? { linkedBase: { definition: base,
      result: round.games?.results.find((result) => result.gameId === base.id) } } : {}) };
}

export function pointsTotalText(value: number | null, complete: boolean): string {
  return value === null ? '—' : `${String(value)}${complete ? '' : '*'}`;
}

export function scorecardGamePlayer(game: ScorecardGame | undefined, playerId: string): GamePlayerResult | GameTeamResult | undefined {
  return game?.definition.kind === 'ball-drop'
    ? game.result?.teams?.find((entry) => entry.playerIds.includes(playerId))
    : game?.result?.players.find((entry) => entry.playerId === playerId);
}

export function scorecardBallDropTeams(game: ScorecardGame | undefined, cards: readonly Scorecard[]): readonly GameTeamResult[] {
  if (game?.definition.kind !== 'ball-drop' || game.result?.teamSetupRequired) return [];
  const shown = new Set(cards.map((card) => card.playerId));
  return game.result?.teams?.filter((team) => team.playerIds.some((id) => shown.has(id))) ?? [];
}

export function ballDropContribution(game: ScorecardGame | undefined, playerId: string, holeNumber: number): {
  readonly teamName: string;
  readonly basis: 'net' | 'gross';
} | undefined {
  if (game?.definition.kind !== 'ball-drop' || game.result?.teamSetupRequired) return undefined;
  const team = game.result?.teams?.find((entry) => entry.playerIds.includes(playerId));
  const hole = team?.strokeGame?.holes.find((entry) => entry.number === holeNumber);
  // One basis per counting ball, in the order the server saved its counting golfers.
  const bases = ballDropCountingBases(game.definition.format);
  if (!team || team.status === 'unavailable' || hole?.status !== 'complete' || hole.value === null
    || hole.countingPlayerIds.length !== bases.length || new Set(hole.countingPlayerIds).size !== bases.length
    || hole.countingPlayerIds.some((id) => !team.playerIds.includes(id))) return undefined;
  const basis = bases[hole.countingPlayerIds.indexOf(playerId)];
  if (basis === undefined) return undefined;
  return { teamName: team.displayName, basis };
}

/** The scorecard legend for the markers on counting balls, such as "N net · G gross". */
export function ballDropCountingLegend(format: BallDropFormat): string {
  const bases = new Set(ballDropCountingBases(format));
  const parts: string[] = [];
  if (bases.has('net')) parts.push('N net');
  if (bases.has('gross')) parts.push('G gross');
  return parts.join(' · ');
}

export function ballDropScoreText(value: number | null | undefined, complete = true): string {
  return value == null ? '—' : `${value > 0 ? '+' : ''}${String(value)}${complete ? '' : '*'}`;
}

/**
 * Whether a golfer on the card plays the shown game. Dots linked to a singles or three-way Nassau shows on the
 * whole group's card, but golfers outside it keep only their gross scores: no game row and no unavailable warning.
 */
export function scorecardPlayerInGame(game: ScorecardGame | undefined, playerId: string): boolean {
  if (game === undefined) return false;
  const definition = game.definition;
  if (definition.kind !== 'dots' || !playsPartOfGroup(definition)) return true;
  return definition.playerIds.includes(playerId);
}

export function scorecardGameWarnings(game: ScorecardGame | undefined, cards: readonly Scorecard[]): readonly string[] {
  const unavailable = new Map<string, string[]>();
  if (game && game.definition.kind !== 'match-play' && game.definition.kind !== 'nassau') for (const card of cards) {
    if (!scorecardPlayerInGame(game, card.playerId)) continue;
    const player = scorecardGamePlayer(game, card.playerId);
    if (!player || player.status === 'unavailable') {
      const reason = game.result?.teamSetupRequired ? 'Update team assignments before relying on team scores.'
        : player ? gameUnavailableMessage(player.strokeGame?.unavailableReason ?? player.unavailableReason) : 'Game results are unavailable.';
      unavailable.set(reason, [...(unavailable.get(reason) ?? []), card.displayName]);
    }
  }
  return [...unavailable].map(([reason, names]) => `${names.join(', ')}: ${reason}`);
}
