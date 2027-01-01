import type { Scorecard } from '../../domain/scoring';
import type { DotAward } from '../../domain/dot-context';
import type { RoundGameResult } from '../../domain/games';
import type { WolfGameDefinition } from '../../domain/wolf';
import type { DotsGameDefinition } from '../../domain/dots';
import type { ChurchieAward } from '../../domain/churchie';
import type { ScorecardGame } from './scorecard-presentation';
import { dotsSpecialCatalog, isNassauLinkedDots } from '../../domain/dots';
import { churchieSpecialLabel, isLongDriveAssassin, longDriveAssassinLabel } from '../../domain/dot-award-labels';
import { sixesGameName } from '../../domain/sixes';

type BreakdownStatus = 'complete' | 'pending' | 'unavailable';
type BreakdownLane = 'base' | 'specials';
type WolfMode = 'partner' | 'declined' | 'blind' | 'pig';
type Players = readonly Pick<Scorecard, 'playerId' | 'displayName'>[];

/** One awarded line in a hole breakdown, with the golfer who earned it when the award is shared. */
export interface DotHoleBreakdownEntry {
  readonly label: string;
  readonly dots: number;
  readonly source: string | null;
  readonly lane: BreakdownLane;
}

/**
 * A saved per-hole dot breakdown for one golfer, built only from already-loaded results.
 * Base, specials and total are null unless every input is saved and the parts add up to the total.
 */
export interface DotHoleBreakdown {
  readonly status: BreakdownStatus;
  readonly base: number | null;
  readonly specials: number | null;
  readonly total: number | null;
  readonly entries: readonly DotHoleBreakdownEntry[];
  readonly context: string;
}

interface Draft {
  status: BreakdownStatus;
  total: number | null;
  context: string;
  readonly entries: DotHoleBreakdownEntry[];
}

interface HoleTarget {
  readonly playerId: string;
  readonly number: number;
  readonly players: Players;
}

const awardLabels: Readonly<Record<string, string>> = {
  'wolf-high': 'High',
  'wolf-low': 'Low',
  'wolf-solo': 'Solo Wolf',
  'wolf-sweep': 'High/Low Sweep',
  high: 'Net High',
  low: 'Net Low',
  'high-low-sweep': 'High/Low Sweep',
  'category-sweep': 'Category Sweep',
};

/** Sums with BigInt so an overflowing total becomes unavailable instead of an imprecise number. */
function exactSum(values: readonly number[]): number | null {
  const total = values.reduce((sum, value) => sum + BigInt(value), 0n);
  const inRange = total >= BigInt(Number.MIN_SAFE_INTEGER) && total <= BigInt(Number.MAX_SAFE_INTEGER);
  return inRange ? Number(total) : null;
}

function awardLabel(kind: string, mode?: WolfMode): string {
  // A solo Wolf's low-ball award is the Blind Wolf or PIG declaration, not an ordinary Low.
  if (kind === 'wolf-low' && mode === 'pig') return 'PIG';
  if (kind === 'wolf-low' && mode === 'blind') return 'Blind Wolf';
  if (kind === 'wolf-low' && mode === 'declined') return 'Partner declined';
  const named = awardLabels[kind];
  if (named) return named;
  return dotsSpecialCatalog.find((special) => special.kind === kind)?.label ?? kind;
}

/** Manual and automatic Sweep share a kind; name the source so they read apart from Category Sweep. */
function dotsAwardLabel(award: DotAward, mode?: WolfMode): string {
  if (isLongDriveAssassin(award)) return longDriveAssassinLabel;
  if (award.kind !== 'sweep') return awardLabel(award.kind, mode);
  if (award.source === 'manual') return 'Manual Sweep';
  return 'High/Low Sweep';
}

function golferName(players: Players, playerId: string): string {
  return players.find((player) => player.playerId === playerId)?.displayName ?? 'Golfer unavailable';
}

function toStatus(status: string | undefined): BreakdownStatus {
  if (status === 'complete') return 'complete';
  if (status === 'pending') return 'pending';
  return 'unavailable';
}

/** Wolf holes report a settled outcome such as won or tied; anything not pending or unavailable is complete. */
function wolfHoleStatus(status: string | undefined): BreakdownStatus {
  if (status === undefined || status === 'unavailable') return 'unavailable';
  if (status === 'pending') return 'pending';
  return 'complete';
}

/** The weakest of two statuses: unavailable beats pending, pending beats complete. */
function weakerStatus(a: BreakdownStatus, b: BreakdownStatus): BreakdownStatus {
  if (a === 'unavailable' || b === 'unavailable') return 'unavailable';
  if (a === 'pending' || b === 'pending') return 'pending';
  return 'complete';
}

function addAwards(draft: Draft, target: HoleTarget, awards: readonly DotAward[], lane: BreakdownLane, mode?: WolfMode) {
  for (const award of awards) {
    if (award.number !== target.number || !award.recipientIds.includes(target.playerId)) continue;
    const missedCall = award.reason.includes('call: failure') ? ' · missed call' : '';
    const source = award.earnedBy ? golferName(target.players, award.earnedBy) : null;
    draft.entries.push({ label: `${dotsAwardLabel(award, mode)}${missedCall}`, dots: award.dots, source, lane });
  }
}

/** The point game (Nines, Sixes or 3s) a linked Dots game settles with, or null for a Wolf link. */
function pointGameName(game: ScorecardGame): string | null {
  const base = game.linkedBase?.definition;
  if (base?.kind === 'nines') return 'Nines';
  if (base?.kind === 'sixes') return sixesGameName(base.rotationHoles);
  return null;
}

/** A linked Dots game shows its base only from a version-2 Wolf; other links have no per-hole base dots. */
function addLinkedWolfBase(draft: Draft, target: HoleTarget, game: ScorecardGame) {
  const base = game.linkedBase;
  if (base?.definition.kind !== 'wolf' || base.definition.version !== 2) {
    draft.status = 'unavailable';
    draft.total = null;
    draft.context = 'Linked base results unavailable';
    return;
  }
  const wolf = base.result?.wolf;
  const baseHole = wolf?.holes.find((hole) => hole.number === target.number);
  addAwards(draft, target, wolf?.awards ?? [], 'base', baseHole?.mode ?? undefined);
  draft.status = weakerStatus(draft.status, wolfHoleStatus(baseHole?.status));
  const baseDots = baseHole?.transfers.find((point) => point.playerId === target.playerId)?.dots;
  draft.total = draft.total !== null && baseDots !== undefined ? exactSum([draft.total, baseDots]) : null;
  const names = `${base.definition.name} + ${game.definition.name}`;
  draft.context = game.combined ? names : `${names} · Cell shows specials; breakdown includes linked base`;
}

/** A combined Nines, Sixes or 3s cell counts the golfer's points in that game beside the Dots specials. */
function addCombinedPointBase(draft: Draft, target: HoleTarget, game: ScorecardGame, baseName: string) {
  const player = game.linkedBase?.result?.players.find((entry) => entry.playerId === target.playerId);
  const points = player?.holes.find((hole) => hole.number === target.number)?.points ?? null;
  draft.context = `${baseName} + ${game.definition.name}`;
  if (points === null) {
    const unavailable = !player || player.status === 'unavailable';
    draft.status = weakerStatus(draft.status, unavailable ? 'unavailable' : 'pending');
    draft.total = null;
    return;
  }
  draft.entries.push({ label: `${baseName} points`, dots: points, lane: 'base', source: null });
  draft.total = draft.total === null ? null : exactSum([draft.total, points]);
}

/**
 * Rotating Sixes and 3s may score net High/Low beside the specials. The scorecard cell shows
 * both together, so the breakdown counts High/Low (and its automatic Sweep) as the base lane.
 */
function addRotatingHighLowBase(draft: Draft, target: HoleTarget, result: RoundGameResult | undefined) {
  const highLow = result?.dotsHighLow;
  if (!highLow) {
    draft.status = 'unavailable';
    draft.total = null;
    return;
  }
  const baseHole = highLow.holes.find((hole) => hole.number === target.number);
  addAwards(draft, target, highLow.awards, 'base');
  draft.status = baseHole ? weakerStatus(draft.status, toStatus(baseHole.status)) : 'unavailable';
  const basePlayer = highLow.players.find((player) => player.playerId === target.playerId);
  const baseDots = basePlayer?.holes.find((hole) => hole.number === target.number)?.points ?? null;
  draft.total = draft.total !== null && baseDots !== null ? exactSum([draft.total, baseDots]) : null;
}

function addDots(draft: Draft, target: HoleTarget, game: ScorecardGame, definition: DotsGameDefinition) {
  const result = game.result;
  const hole = result?.dots?.holes.find((entry) => entry.number === target.number);
  draft.status = toStatus(hole?.status);
  draft.total = hole?.points.find((point) => point.playerId === target.playerId)?.dots ?? null;
  addAwards(draft, target, hole?.awards ?? [], 'specials');
  if (definition.mode === 'rotating' && definition.highLow !== undefined) {
    addRotatingHighLowBase(draft, target, result);
    draft.context = `${definition.name} · Net High/Low + specials`;
    return;
  }
  const pointBase = definition.mode === 'linked' ? pointGameName(game) : null;
  if (pointBase && game.combined) {
    addCombinedPointBase(draft, target, game, pointBase);
    return;
  }
  if (pointBase) {
    // Nines and Sixes points are settled with these dots, but the cell and this breakdown show the Dots specials only.
    draft.context = `${definition.name} · Specials only; ${pointBase} points are in the ${pointBase} game`;
    return;
  }
  if (isNassauLinkedDots(definition)) {
    // Dots on a Nassau has no base dots: the Nassau bets settle in the Nassau game, apart from these specials.
    draft.context = `${definition.name} · Specials only; the Nassau bets are in the Nassau game`;
    return;
  }
  if (definition.mode === 'linked') {
    addLinkedWolfBase(draft, target, game);
    return;
  }
  draft.context = `${definition.name} · Specials-only game`;
}

function addWolf(draft: Draft, target: HoleTarget, definition: WolfGameDefinition,
  result?: RoundGameResult) {
  const hole = result?.wolf?.holes.find((entry) => entry.number === target.number);
  draft.status = wolfHoleStatus(hole?.status);
  draft.total = hole?.transfers.find((point) => point.playerId === target.playerId)?.dots ?? null;
  if (definition.version === 2) {
    addAwards(draft, target, result?.wolf?.awards ?? [], 'base', hole?.mode ?? undefined);
    return;
  }
  // Legacy Wolf version 1 stores signed transfers, not earned awards, so show the balance as one line.
  draft.context += ' · Legacy signed dot balance';
  if (draft.total !== null) {
    draft.entries.push({ label: 'Wolf transfer balance', dots: draft.total, lane: 'base', source: null });
  }
}

// Saved Churchie names, not on-screen labels: Pully Murphy keeps its original spelling in saved results.
const churchieCallLabels: ReadonlySet<string> = new Set(['Paree', 'Murphy', 'Pully Murphy']);

/**
 * Churchie saves every award as made, so a failed call shows up as a call award that went to the opponents
 * instead of the golfer who called it. A 'missed' outcome is still read as missed.
 */
function isMissedChurchieCall(award: ChurchieAward): boolean {
  if (award.outcome === 'missed') return true;
  if (!churchieCallLabels.has(award.special) || award.playerId === null) return false;
  return !award.winners.includes(award.playerId);
}

const assassinLabel = awardLabel('assassin');

/**
 * Churchie v3 hole specials carry only the saved special name, so each Assassin special is paired with the saved Assassin
 * award its golfer earned on that hole, in the same order, to tell a Long Drive Assassin apart. Without the saved
 * awards every special shows under its on-screen name, so a saved Pully shows as Poley.
 */
function churchieSpecialLabels(specials: readonly ChurchieAward[], holeNumber: number,
  awards: readonly DotAward[]): readonly string[] {
  const assassinsSeen = new Map<string, number>();
  return specials.map((special) => {
    if (special.special !== assassinLabel || special.playerId === null) return churchieSpecialLabel(special.special);
    const index = assassinsSeen.get(special.playerId) ?? 0;
    assassinsSeen.set(special.playerId, index + 1);
    const earned = awards.filter((award) => award.kind === 'assassin' && award.number === holeNumber
      && award.earnedBy === special.playerId);
    const match = earned[index];
    if (match && isLongDriveAssassin(match)) return longDriveAssassinLabel;
    return churchieSpecialLabel(special.special);
  });
}

function addChurchie(draft: Draft, target: HoleTarget, result?: RoundGameResult) {
  const hole = result?.churchy?.holes.find((entry) => entry.number === target.number);
  // Churchie reports a partly decided hole as partial; until every input is saved it is still pending.
  draft.status = toStatus(hole?.dotStatus === 'partial' ? 'pending' : hole?.dotStatus);
  draft.total = hole?.awards.find((point) => point.playerId === target.playerId)?.dots ?? null;
  if (!hole) return;
  for (const lane of ['high', 'low'] as const) {
    const contest = hole[lane];
    if (contest.dots === null || !contest.winners.includes(target.playerId)) continue;
    draft.entries.push({ label: lane === 'high' ? 'High' : 'Low', dots: contest.dots, lane: 'base', source: null });
  }
  const labels = churchieSpecialLabels(hole.specials, hole.number, result?.churchy?.awards ?? []);
  for (const [index, award] of hole.specials.entries()) {
    if (!award.winners.includes(target.playerId) || award.dots === 0) continue;
    const missedCall = isMissedChurchieCall(award) ? ' · missed call' : '';
    const source = award.playerId ? golferName(target.players, award.playerId) : null;
    const label = labels[index] ?? award.special;
    draft.entries.push({ label: `${label}${missedCall}`, dots: award.dots, lane: 'specials', source });
  }
}

function laneTotal(entries: readonly DotHoleBreakdownEntry[], lane: BreakdownLane): number | null {
  return exactSum(entries.filter((entry) => entry.lane === lane).map((entry) => entry.dots));
}

/** Only a complete hole whose listed parts add up to the saved total publishes numbers. */
function finish(draft: Draft): DotHoleBreakdown {
  const unknown = { base: null, specials: null, total: null, entries: draft.entries, context: draft.context };
  if (draft.status !== 'complete') return { status: draft.status, ...unknown };
  const base = laneTotal(draft.entries, 'base');
  const specials = laneTotal(draft.entries, 'specials');
  if (base === null || specials === null || draft.total === null) return { status: 'unavailable', ...unknown };
  if (exactSum([base, specials]) !== draft.total) return { status: 'unavailable', ...unknown };
  return { status: 'complete', base, specials, total: draft.total, entries: draft.entries, context: draft.context };
}

/** Explains one golfer's saved dots on one hole for Dots, Wolf and Churchie, without any extra reads. */
export function dotHoleBreakdown(game: ScorecardGame, playerId: string, number: number, players: Players): DotHoleBreakdown {
  const target: HoleTarget = { playerId, number, players };
  const draft: Draft = { status: 'unavailable', total: null, context: game.definition.name, entries: [] };
  const definition = game.definition;
  if (definition.kind === 'dots') addDots(draft, target, game, definition);
  else if (definition.kind === 'wolf') addWolf(draft, target, definition, game.result);
  else if (definition.kind === 'churchy') addChurchie(draft, target, game.result);
  return finish(draft);
}
