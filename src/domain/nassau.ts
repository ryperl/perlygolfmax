import type { PlayerCourseHandicap, Scorecard } from './scoring.js';
import type { TeeProfile } from './catalog.js';
import type { RoundSnapshot } from './setup.js';
import { publishedCourseHandicaps } from './playing-handicaps.js';
import { handicapStrokesForHole } from './stableford.js';
import { compatibleTeeLayouts, hasStrokeAllocation } from './tees.js';
import { gameHandicap } from './game-handicaps.js';
import type { GameHandicapSettings } from './game-handicaps.js';

export type NassauVariant = 'singles' | 'three-way' | 'one-v-two' | 'two-v-two-best-ball' | 'two-v-two-aggregate';
export type NassauSideKey = 'a' | 'b';
export type NassauSegment = 'front' | 'back' | 'overall';
export type NassauOutcome = 'scores' | 'side-a' | 'side-b' | 'halved';

export interface NassauSide {
  readonly id: string;
  readonly name: string;
  readonly playerIds: readonly string[];
}

/**
 * The turn-press rule: the side exactly 1 down after the group's first nine may double its second nine.
 * Versioned so a later rule change never rescores games saved under this one.
 */
export type NassauTurnPressRule = 'one-down-v1';

interface MatchGameDefinition extends GameHandicapSettings {
  readonly playOrder?: 'shared-group-v1';
  /**
   * Counts how often the sides changed after scoring started; absent until the first change. Each version
   * has its own match IDs, so hole decisions and presses saved for earlier sides are never reused.
   */
  readonly sidesVersion?: number;
  readonly id: string;
  readonly name: string;
  readonly kind: 'nassau' | 'match-play';
  readonly version: 1;
  readonly basis: 'gross' | 'net';
  readonly groupNumber: number;
  readonly variant: NassauVariant;
  readonly sides: readonly NassauSide[];
  readonly stakes: {
    readonly frontMinor: number;
    readonly backMinor: number;
    readonly overallMinor: number;
    readonly currency: 'USD';
  };
  readonly automaticPresses: boolean;
  /**
   * Opt-in Nassau turn press. With it, Front and Back are the group's first and second nine from its starting
   * hole. Without it (every game saved before the rule existed), the nines stay printed holes 1–9 and 10–18.
   * Match Play has no Front or Back bet, so a value there is an invalid definition.
   */
  readonly turnPress?: NassauTurnPressRule;
  readonly format?: never;
  readonly teams?: never;
  readonly preset?: never;
  readonly points?: never;
  readonly handicapAllowancePercent?: never;
}

export interface NassauGameDefinition extends MatchGameDefinition {
  readonly kind: 'nassau';
}

export interface MatchPlayGameDefinition extends MatchGameDefinition {
  readonly kind: 'match-play';
}

export type PressMatchGameDefinition = NassauGameDefinition | MatchPlayGameDefinition;

export interface NassauManualPress {
  readonly id: string;
  readonly parentBetId: string;
  readonly matchId: string;
  readonly startHole: number;
  readonly declaredAfterHole: number;
  readonly pressingSide: NassauSideKey;
  readonly proof: string;
}

/**
 * A receipt that the side 1 down after the first nine pressed the second nine, doubling its stake.
 * Its proof records the first-nine result; stakes are compared without their values, as for manual presses.
 */
export interface NassauTurnPress {
  readonly id: string;
  readonly matchId: string;
  /** The second-nine bet it doubles. */
  readonly betId: string;
  readonly startHole: number;
  readonly declaredAfterHole: number;
  readonly pressingSide: NassauSideKey;
  readonly proof: string;
}

/** A turn press score entry may offer: the receipt without its ID. */
export type NassauTurnPressOption = Omit<NassauTurnPress, 'id'>;

export interface NassauHoleRecord {
  /** Press declarations live on their starting hole's canonical card. */
  readonly number: number;
  readonly gameId: string;
  readonly gameEtag: string;
  readonly outcomes: readonly { readonly matchId: string; readonly outcome: NassauOutcome }[];
  readonly presses: readonly NassauManualPress[];
  /** Turn presses live on the second nine's first hole. Absent on records saved before the rule existed. */
  readonly turnPresses?: readonly NassauTurnPress[];
}

/** Public projections may supply full captured CH without reconstructing private HI observations. */
export interface NassauHandicapInputs {
  readonly courseHandicaps: readonly PlayerCourseHandicap[];
}

export interface NassauRoundContext {
  readonly id: string;
  readonly inputRevision?: string;
  readonly courseVersionId: string;
  readonly teeProfile: Pick<TeeProfile, 'id' | 'holeCount' | 'holes' | 'strokeAllocation'>;
  readonly playerTees?: readonly {
    readonly playerId: string;
    readonly profile: NassauRoundContext['teeProfile'];
  }[];
  readonly groups: RoundSnapshot['groups'];
  readonly players: readonly { readonly playerId: string; readonly displayName: string }[];
}

export interface NassauHoleResult {
  readonly number: number;
  readonly status: 'complete' | 'pending' | 'unavailable';
  readonly outcome: Exclude<NassauOutcome, 'scores'> | null;
  readonly source: 'scores' | 'override';
  readonly sideAScore: number | null;
  readonly sideBScore: number | null;
}

export interface NassauPlayerSettlement {
  readonly playerId: string;
  readonly netMinor: number | null;
  readonly paysMinor: number | null;
  readonly collectsMinor: number | null;
}

export interface NassauBetSettlement {
  readonly status: 'complete' | 'pending' | 'unavailable';
  readonly players: readonly NassauPlayerSettlement[];
  readonly unallocatedMinor: number | null;
}

export interface NassauBetResult {
  readonly id: string;
  readonly matchId: string;
  readonly segment: NassauSegment;
  readonly origin: 'primary' | 'automatic' | 'manual';
  readonly parentBetId: string | null;
  readonly manualPress: NassauManualPress | null;
  readonly startHole: number;
  readonly endHole: number;
  readonly stakeMinor: number | null;
  /** Positive means side A leads; this includes known holes beyond a pending gap. */
  readonly currentPosition: number | null;
  readonly holesResolved: number;
  readonly remainingHoles: number;
  readonly status: 'won' | 'push' | 'pending' | 'unavailable' | 'stale';
  readonly winner: NassauSideKey | null;
  readonly settlement: NassauBetSettlement;
  /** Present only on a second-nine bet doubled by a counted turn press. */
  readonly turnPress?: NassauTurnPress;
}

export interface NassauPressOption {
  readonly parentBetId: string;
  readonly matchId: string;
  readonly startHole: number;
  readonly declaredAfterHole: number;
  readonly pressingSide: NassauSideKey;
  readonly proof: string;
}

export interface NassauMatchResult {
  readonly id: string;
  readonly sideA: NassauSide;
  readonly sideB: NassauSide;
  readonly holes: readonly NassauHoleResult[];
  readonly bets: readonly NassauBetResult[];
}

export interface NassauIssue {
  /**
   * `superseded-outcome`, `superseded-press` and `superseded-turn-press` mark a hole decision or press saved for
   * sides that have since changed. They need review but are not counted, so unlike the other codes they leave
   * the game available. `stale-turn-press` is a turn press that no longer fits the first nine: like a stale
   * press, it is kept, not counted, and blocks the settlement until reviewed.
   */
  readonly code: 'invalid-definition' | 'invalid-layout' | 'invalid-group' | 'invalid-record'
    | 'unknown-match' | 'stale-press' | 'arithmetic-range' | 'superseded-outcome' | 'superseded-press'
    | 'stale-turn-press' | 'superseded-turn-press';
  readonly number?: number;
  readonly pressId?: string;
}

export interface NassauResults {
  readonly gameId: string;
  readonly kind: 'nassau' | 'match-play';
  readonly version: 1;
  readonly status: 'complete' | 'in-progress' | 'unavailable';
  readonly matches: readonly NassauMatchResult[];
  /** Invalid/orphaned declarations stay visible even when their match no longer exists. */
  readonly stalePresses: readonly NassauManualPress[];
  readonly pressOptions: readonly NassauPressOption[];
  /** Present only for games with the turn-press rule, or rounds holding a turn-press receipt. */
  readonly turnPressOptions?: readonly NassauTurnPressOption[];
  /** Turn presses kept for review and not counted; present alongside `turnPressOptions`. */
  readonly staleTurnPresses?: readonly NassauTurnPress[];
  readonly issues: readonly NassauIssue[];
  readonly settlement: {
    readonly currency: 'USD';
    readonly status: 'complete' | 'partial' | 'pending' | 'unavailable';
    readonly resolvedBetCount: number;
    readonly pendingBetCount: number;
    readonly players: readonly NassauPlayerSettlement[];
    readonly unallocatedMinor: number | null;
  };
}

export type NassauPressValidation =
  | { readonly valid: true }
  | { readonly valid: false; readonly reason: 'duplicate-id' | 'ineligible-or-stale' };

export type NassauTurnPressValidation =
  | { readonly valid: true }
  | { readonly valid: false; readonly reason: 'duplicate-id' | 'already-pressed' | 'ineligible-or-stale' };

/**
 * How a Nassau splits its holes into Front and Back. `printed`: holes 1–9 and 10–18, each walked in played
 * order. `played`: the group's first nine holes from its starting hole, then the rest (turn-press games only).
 */
type NineOrder = 'printed' | 'played';

const holesPerNine = 9;
const turnPressStakeMultiplier = 2n;
const turnPressProofLabel = 'nassau-turn-v1';
const knownTurnPressRules: readonly string[] = ['one-down-v1'];

function nineOrder(game: PressMatchGameDefinition): NineOrder {
  if (game.kind === 'nassau' && game.turnPress !== undefined) return 'played';
  return 'printed';
}

/** The holes of one segment, in played order. */
function segmentHoles(holes: readonly NassauHoleResult[], segment: NassauSegment, nines: NineOrder): readonly NassauHoleResult[] {
  if (segment === 'overall') return holes;
  if (nines === 'played') {
    if (segment === 'front') return holes.slice(0, holesPerNine);
    return holes.slice(holesPerNine);
  }
  if (segment === 'front') return holes.filter((hole) => hole.number <= holesPerNine);
  return holes.filter((hole) => hole.number > holesPerNine);
}

/**
 * The ID of the match between two sides. Sides changed after scoring (`sidesVersion`) get new match IDs, so
 * a decision or press saved for the earlier sides no longer names a current match.
 */
export function nassauMatchId(gameId: string, sideAIndex: number, sideBIndex: number, sidesVersion?: number): string {
  const match = `${gameId}:match:${String(sideAIndex)}:${String(sideBIndex)}`;
  if (sidesVersion === undefined) return match;
  return `${match}:sides:${String(sidesVersion)}`;
}

/** The side index pairs that play a match: three pairwise matches for three-way, otherwise one. */
function matchPairs(game: Pick<PressMatchGameDefinition, 'variant'>): readonly (readonly [number, number])[] {
  if (game.variant === 'three-way') return [[0, 1], [0, 2], [1, 2]];
  return [[0, 1]];
}

/** The IDs of the game's current matches. */
export function nassauMatchIds(game: Pick<PressMatchGameDefinition, 'id' | 'variant' | 'sidesVersion'>): readonly string[] {
  return matchPairs(game).map(([a, b]) => nassauMatchId(game.id, a, b, game.sidesVersion));
}

/**
 * True when a match ID is one of this game's matches under an earlier sides version: the same side-index pairs
 * for its format, which stays locked after scoring. Any other ID never existed, so it is not merely superseded.
 */
export function isSupersededNassauMatch(game: Pick<PressMatchGameDefinition, 'id' | 'variant' | 'sidesVersion'>,
  matchId: string): boolean {
  const current = game.sidesVersion ?? 0;
  for (let version = 0; version < current; version += 1) {
    const earlier = { id: game.id, variant: game.variant, ...(version > 0 ? { sidesVersion: version } : {}) };
    if (nassauMatchIds(earlier).includes(matchId)) return true;
  }
  return false;
}

/** True when two versions of a game put the same golfers, in the same order, on the same sides. */
export function sameNassauSides(previous: Pick<PressMatchGameDefinition, 'sides'>, next: Pick<PressMatchGameDefinition, 'sides'>): boolean {
  if (previous.sides.length !== next.sides.length) return false;
  return previous.sides.every((side, index) => {
    const other = next.sides[index];
    if (other === undefined || other.id !== side.id || other.playerIds.length !== side.playerIds.length) return false;
    return side.playerIds.every((playerId, position) => other.playerIds[position] === playerId);
  });
}

/**
 * The `sidesVersion` a saved game must have after a change from `previous`: unchanged, or one higher when the
 * sides changed after scoring started. Before scoring no hole records exist, so nothing needs a new version.
 */
export function expectedNassauSidesVersion(previous: PressMatchGameDefinition, next: PressMatchGameDefinition,
  scoringStarted: boolean): number | undefined {
  if (!scoringStarted || sameNassauSides(previous, next)) return previous.sidesVersion;
  return (previous.sidesVersion ?? 0) + 1;
}

/** Returns the game with the given sides version, or with none for its original sides. */
function withSidesVersion(game: PressMatchGameDefinition, version: number | undefined): PressMatchGameDefinition {
  if (version !== undefined) return { ...game, sidesVersion: version };
  const { sidesVersion: _replaced, ...original } = game;
  void _replaced;
  return original;
}

/** Returns `next` with the sides version it must be saved with after `previous`. */
export function withNassauSidesVersion(previous: PressMatchGameDefinition, next: PressMatchGameDefinition,
  scoringStarted: boolean): PressMatchGameDefinition {
  return withSidesVersion(next, expectedNassauSidesVersion(previous, next, scoringStarted));
}

/** True when a saved hole record holds a manual press on one of the game's current matches. */
/**
 * True when a saved hole record holds a manual or turn press on one of the game's current matches. Both
 * proofs record the match position under the saved handicap rule.
 */
export function hasCurrentNassauPress(game: PressMatchGameDefinition, records: readonly NassauHoleRecord[]): boolean {
  const current = nassauMatchIds(game);
  return records.some((record) => {
    if (record.gameId !== game.id) return false;
    const presses = [...record.presses, ...(record.turnPresses ?? [])];
    return presses.some((press) => current.includes(press.matchId));
  });
}

/** True for issues that need review but leave the rest of the game counted. */
function reviewOnly(issue: NassauIssue): boolean {
  return issue.code === 'superseded-outcome' || issue.code === 'superseded-press'
    || issue.code === 'superseded-turn-press';
}

export function nassauManualBetId(gameId: string, pressId: string): string {
  return `${gameId}:manual:${pressId}`;
}

export function selectedTee(round: NassauRoundContext, playerId: string): NassauRoundContext['teeProfile'] {
  return round.playerTees?.find((entry) => entry.playerId === playerId)?.profile ?? round.teeProfile;
}

export function nassauConfigurationIssues(game: PressMatchGameDefinition, round: NassauRoundContext): readonly NassauIssue[] {
  const issues: NassauIssue[] = [];
  const sizes = game.sides.map((side) => side.playerIds.length).sort((a, b) => a - b).join(',');
  const expected = game.variant === 'singles' ? '1,1' : game.variant === 'three-way' ? '1,1,1'
    : game.variant === 'one-v-two' ? '1,2' : '2,2';
  const ids = game.sides.flatMap((side) => side.playerIds);
  if (sizes !== expected
    || !['gross', 'net'].includes(game.basis) || typeof game.automaticPresses !== 'boolean'
    || new Set(ids).size !== ids.length || new Set(game.sides.map((side) => side.id)).size !== game.sides.length
    || ![game.stakes.frontMinor, game.stakes.backMinor, game.stakes.overallMinor]
      .every((amount) => Number.isSafeInteger(amount) && amount >= 0)) issues.push({ code: 'invalid-definition' });
  const group = round.groups.filter((entry) => entry.number === game.groupNumber);
  if (!Number.isSafeInteger(game.groupNumber) || game.groupNumber < 1 || group.length !== 1
    || ids.some((id) => !group[0]?.playerIds.includes(id) || round.players.filter((p) => p.playerId === id).length !== 1)) {
    issues.push({ code: 'invalid-group' });
  }
  const tee = round.teeProfile;
  const count = tee.holes.length;
  const start = group[0]?.startingHole ?? tee.holes[0]?.number;
  if ((game.kind === 'nassau' ? count !== 18 : count !== 9 && count !== 18)
    || tee.holeCount !== count || new Set(tee.holes.map((hole) => hole.number)).size !== count
    || tee.holes.some((hole) => !Number.isInteger(hole.number) || hole.number < 1 || hole.number > 18)
    || count === 9 && !tee.holes.every((hole) => hole.number <= 9) && !tee.holes.every((hole) => hole.number >= 10)
    || followsStartingHole(game) && !tee.holes.some((hole) => hole.number === start)
    || ids.some((id) => !compatibleTeeLayouts(tee, selectedTee(round, id))
      || (round.playerTees?.filter((entry) => entry.playerId === id).length ?? 0) > 1)) issues.push({ code: 'invalid-layout' });
  if (game.kind === 'match-play' && (game.stakes.frontMinor !== 0 || game.stakes.backMinor !== 0)) {
    issues.push({ code: 'invalid-definition' });
  }
  if (hasUnknownTurnPressRule(game)) issues.push({ code: 'invalid-definition' });
  return issues;
}

/** Saved definitions are decoded elsewhere; an unknown rule value, or one on Match Play, fails closed. */
function hasUnknownTurnPressRule(game: PressMatchGameDefinition): boolean {
  if (game.turnPress === undefined) return false;
  return game.kind !== 'nassau' || !knownTurnPressRules.includes(game.turnPress);
}

/** True when holes are walked from the group's starting hole rather than in printed order. */
function followsStartingHole(game: PressMatchGameDefinition): boolean {
  if (game.kind === 'match-play') return true;
  return game.playOrder !== undefined || game.turnPress !== undefined;
}

function playingNumbers(game: PressMatchGameDefinition, round: NassauRoundContext): readonly number[] {
  const numbers = [...round.teeProfile.holes].sort((a, b) => a.number - b.number).map((hole) => hole.number);
  if (!followsStartingHole(game)) return Array.from({ length: 18 }, (_, index) => index + 1);
  const start = round.groups.find((group) => group.number === game.groupNumber)?.startingHole ?? round.teeProfile.holes[0]?.number;
  const index = numbers.indexOf(start ?? 0);
  return index < 0 ? numbers : [...numbers.slice(index), ...numbers.slice(0, index)];
}

function exact(value: bigint): number | null {
  return value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER) ? null : Number(value);
}

function playerSettlement(playerId: string, amount: number | null): NassauPlayerSettlement {
  return { playerId, netMinor: amount, paysMinor: amount === null ? null : Math.max(0, -amount),
    collectsMinor: amount === null ? null : Math.max(0, amount) };
}

function settleBet(
  sides: readonly NassauSide[], stake: number | null, winner: NassauSideKey | null,
  status: NassauBetResult['status'],
): NassauBetSettlement {
  const ids = sides.flatMap((side) => side.playerIds);
  const unavailable = status === 'unavailable' || status === 'stale' || stake === null;
  if (unavailable || status === 'pending') return { status: unavailable ? 'unavailable' : 'pending',
    players: ids.map((id) => playerSettlement(id, null)), unallocatedMinor: null };
  if (status === 'push') return { status: 'complete', players: ids.map((id) => playerSettlement(id, 0)), unallocatedMinor: 0 };
  const [a, b] = sides;
  if (!a || !b || !a.playerIds.length || !b.playerIds.length) {
    return { status: 'unavailable', players: ids.map((id) => playerSettlement(id, null)), unallocatedMinor: null };
  }
  const gcd = (x: number, y: number): number => y === 0 ? x : gcd(y, x % y);
  const multiple = a.playerIds.length / gcd(a.playerIds.length, b.playerIds.length) * b.playerIds.length;
  const payable = BigInt(stake) / BigInt(multiple) * BigInt(multiple);
  return { status: 'complete', unallocatedMinor: Number(BigInt(stake) - payable),
    players: [a, b].flatMap((side, index) => side.playerIds.map((id) => playerSettlement(id,
      Number(payable / BigInt(side.playerIds.length)) * (winner === (index === 0 ? 'a' : 'b') ? 1 : -1)))) };
}

/**
 * Each match golfer's net handicap: the game's handicap rule, or, for older games without one, strokes off the
 * lowest Course Handicap in the match. Shared by match results and the score entry stroke marks.
 */
export function nassauMatchHandicaps(
  game: PressMatchGameDefinition, round: NassauRoundContext, published: NassauHandicapInputs, ids: readonly string[],
): { readonly relative: ReadonlyMap<string, ReturnType<typeof gameHandicap> | null>; readonly relativeValid: boolean } {
  const handicaps = published.courseHandicaps;
  const values = ids.map((id) => {
    const entries = handicaps.filter((entry) => entry.playerId === id);
    return entries.length === 1 && entries[0]?.unavailableReason === undefined ? entries[0]?.courseHandicap : null;
  });
  const netValid = values.every((value) => typeof value === 'number' && Number.isSafeInteger(value))
    && ids.every((id) => hasStrokeAllocation(selectedTee(round, id)));
  const lowest = netValid ? Math.min(...values.flatMap((value) => typeof value === 'number' ? [value] : [])) : null;
  const inputs = handicaps.map((entry) => ({ playerId: entry.playerId,
    handicap: entry.courseHandicap ?? entry.unavailableReason ?? null }));
  const relative = new Map(ids.map((id) => [id, game.handicapRule
    ? gameHandicap(game.handicapRule, id, inputs, round.groups)
    : (() => {
      const handicap = handicaps.find((entry) => entry.playerId === id)?.courseHandicap;
      return typeof handicap === 'number' && lowest !== null ? exact(BigInt(handicap) - BigInt(lowest)) : null;
    })()]));
  const relativeValid = netValid && [...relative.values()].every((value) => typeof value === 'number');
  return { relative, relativeValid };
}

function holeResults(
  game: PressMatchGameDefinition, round: NassauRoundContext, cards: readonly Scorecard[],
  records: readonly NassauHoleRecord[], matchId: string, a: NassauSide, b: NassauSide, invalid: boolean,
  published: NassauHandicapInputs,
): readonly NassauHoleResult[] {
  const ids = [...a.playerIds, ...b.playerIds];
  const { relative, relativeValid } = nassauMatchHandicaps(game, round, published, ids);
  return playingNumbers(game, round).map((number): NassauHoleResult => {
    const matching = records.filter((record) => record.number === number);
    const overrides = matching.flatMap((record) => record.outcomes.filter((entry) => entry.matchId === matchId));
    const base = { number, source: 'scores' as const, sideAScore: null, sideBScore: null };
    if (invalid || matching.length > 1 || overrides.length > 1) return { ...base, status: 'unavailable', outcome: null };
    const override = overrides[0]?.outcome;
    if (override && override !== 'scores') return { ...base, source: 'override', status: 'complete', outcome: override };
    const scores = ids.map((id) => {
      const selected = cards.filter((card) => card.playerId === id);
      const holes = selected[0]?.holes.filter((hole) => hole.number === number) ?? [];
      return { id, ambiguous: selected.length > 1 || holes.length > 1, score: holes[0]?.score };
    });
    if (scores.some((entry) => entry.ambiguous)) return { ...base, status: 'unavailable', outcome: null };
    if (scores.some((entry) => !entry.score || entry.score.kind === 'unplayed')) return { ...base, status: 'pending', outcome: null };
    if (scores.some(({ score }) => score?.kind === 'strokes' && (!Number.isSafeInteger(score.strokes) || score.strokes < 1))
      || game.basis === 'net' && !relativeValid) return { ...base, status: 'unavailable', outcome: null };
    const numeric = new Map(scores.map(({ id, score }) => {
      if (score?.kind !== 'strokes' || !Number.isSafeInteger(score.strokes) || score.strokes < 1) return [id, null];
      const tee = selectedTee(round, id);
      const handicap = relative.get(id);
      const allocation = tee.holes.find((hole) => hole.number === number)?.allocation;
      const received = game.basis === 'gross' ? 0 : typeof handicap === 'number' && allocation !== undefined
        ? handicapStrokesForHole(handicap, allocation, tee.holes.length) : null;
      return [id, received === null || !Number.isSafeInteger(received) ? null : exact(BigInt(score.strokes) - BigInt(received))];
    }));
    const sideScore = (side: NassauSide): number | null => {
      const balls = side.playerIds.map((id) => numeric.get(id) ?? null);
      if (game.variant === 'two-v-two-aggregate') return balls.some((ball) => ball === null) ? null
        : exact(balls.reduce<bigint>((sum, ball) => sum + BigInt(ball ?? 0), 0n));
      const eligible = balls.flatMap((ball) => ball === null ? [] : [ball]);
      return eligible.length ? Math.min(...eligible) : null;
    };
    const sideAScore = sideScore(a);
    const sideBScore = sideScore(b);
    if (sideAScore === null || sideBScore === null) return { ...base, sideAScore, sideBScore, status: 'unavailable', outcome: null };
    return { ...base, sideAScore, sideBScore, status: 'complete',
      outcome: sideAScore === sideBScore ? 'halved' : sideAScore < sideBScore ? 'side-a' : 'side-b' };
  });
}

function delta(hole: NassauHoleResult): number {
  return hole.outcome === 'side-a' ? 1 : hole.outcome === 'side-b' ? -1 : 0;
}

type BetInput = Pick<NassauBetResult,
  'id' | 'matchId' | 'segment' | 'origin' | 'parentBetId' | 'manualPress' | 'startHole' | 'endHole' | 'stakeMinor'
  | 'turnPress'>;

function betHoles(
  holes: readonly NassauHoleResult[], bet: Pick<BetInput, 'startHole' | 'endHole' | 'segment'>, nines: NineOrder,
): readonly NassauHoleResult[] {
  const segment = segmentHoles(holes, bet.segment, nines);
  const first = segment.findIndex((hole) => hole.number === bet.startHole);
  const last = segment.findIndex((hole) => hole.number === bet.endHole);
  return first < 0 || last < first ? [] : segment.slice(first, last + 1);
}

function betResult(
  input: BetInput, holes: readonly NassauHoleResult[], nines: NineOrder, sides: readonly NassauSide[], stale = false,
  blocked = false,
): NassauBetResult {
  const window = betHoles(holes, input, nines);
  const known = window.filter((hole) => hole.status === 'complete');
  const remainingHoles = window.length - known.length;
  const lead = known.reduce((position, hole) => position + delta(hole), 0);
  const blockedInputs = blocked || input.stakeMinor === null || window.length === 0;
  const unavailable = blockedInputs || window.some((hole) => hole.status === 'unavailable') && Math.abs(lead) <= remainingHoles;
  const status = stale ? 'stale' : unavailable ? 'unavailable'
    : Math.abs(lead) > remainingHoles ? 'won' : remainingHoles === 0 ? 'push' : 'pending';
  const winner = status === 'won' ? lead > 0 ? 'a' : 'b' : null;
  return { ...input, currentPosition: stale || unavailable ? null : lead, holesResolved: known.length,
    remainingHoles, status, winner, settlement: settleBet(sides, input.stakeMinor, winner, status) };
}

function prefixAt(holes: readonly NassauHoleResult[], bet: NassauBetResult, after: number, nines: NineOrder): number | null {
  const window = betHoles(holes, bet, nines);
  const index = window.findIndex((hole) => hole.number === after);
  if (index < 0 || index === window.length - 1) return null;
  const prefix = window.slice(0, index + 1);
  return prefix.some((hole) => hole.status !== 'complete')
    ? null : prefix.reduce((position, hole) => position + delta(hole), 0);
}

type ProofBet = Pick<NassauBetResult, 'id' | 'parentBetId' | 'segment' | 'startHole' | 'endHole' | 'stakeMinor'>;

function pressProofLabel(game: PressMatchGameDefinition): string {
  if (game.kind === 'match-play') return 'match-play-v1';
  return 'nassau-v1';
}

/**
 * The selected rules a proof binds, beyond the original ones. Games without any of them keep their original
 * proof shape, so their saved presses still match.
 */
function proofRules(game: PressMatchGameDefinition, round: NassauRoundContext, published: NassauHandicapInputs): unknown[] {
  if (!game.handicapRule && !game.playOrder && !game.turnPress) return [];
  const group = round.groups.find((entry) => entry.number === game.groupNumber);
  const groupHandicaps = game.handicapRule === 'group-low-v1'
    ? group?.playerIds.map((id) => {
      const handicap = published.courseHandicaps.find((entry) => entry.playerId === id);
      return [id, handicap?.courseHandicap ?? null, handicap?.unavailableReason ?? null];
    }) ?? []
    : [];
  const rules: unknown[] = [game.handicapRule ?? null, game.playOrder ?? null,
    group?.startingHole ?? round.teeProfile.holes[0]?.number, groupHandicaps];
  if (game.turnPress) rules.push(game.turnPress);
  return [rules];
}

function proofFor(
  game: PressMatchGameDefinition, round: NassauRoundContext, match: NassauMatchResult, bet: ProofBet, after: number,
  lead: number, published: NassauHandicapInputs, label = pressProofLabel(game),
): string {
  const publicHandicaps = published.courseHandicaps;
  const nines = nineOrder(game);
  const ids = [...match.sideA.playerIds, ...match.sideB.playerIds];
  // Lossless semantic receipt, not a credential/hash. No HI observations, actor IDs or shared config etags.
  const window = game.playOrder === 'shared-group-v1' ? betHoles(match.holes, bet, nines) : match.holes;
  const next = window[window.findIndex((hole) => hole.number === after) + 1]?.number;
  return `${label}:${JSON.stringify([
    [game.id, game.basis, game.variant, game.groupNumber, game.sides.map((side) => [side.id, side.playerIds]),
      game.stakes.frontMinor, game.stakes.backMinor, game.stakes.overallMinor, game.automaticPresses],
    [round.id, round.inputRevision ?? null, round.courseVersionId, ids.map((id) => {
      const tee = selectedTee(round, id);
      const handicap = publicHandicaps.find((entry) => entry.playerId === id);
      return [id, handicap?.courseHandicap ?? null, handicap?.unavailableReason ?? null, tee.id,
        tee.strokeAllocation, [...tee.holes].sort((a, b) => a.number - b.number).map((hole) => [hole.number, hole.allocation])];
    })],
    [match.id, bet.id, bet.parentBetId, bet.startHole, bet.endHole, bet.stakeMinor, lead, next],
    betHoles(match.holes, { startHole: bet.startHole, endHole: after, segment: bet.segment }, nines)
      .map((hole) => [hole.number, hole.outcome, hole.source]),
    ...proofRules(game, round, published),
  ])}`;
}

function optionAt(
  game: PressMatchGameDefinition, round: NassauRoundContext, match: NassauMatchResult, bet: NassauBetResult, after: number,
  published: NassauHandicapInputs,
): NassauPressOption | null {
  if (bet.status === 'stale' || bet.stakeMinor === null) return null;
  const nines = nineOrder(game);
  const lead = prefixAt(match.holes, bet, after, nines);
  if (lead === null || Math.abs(lead) < 2) return null;
  const window = betHoles(match.holes, bet, nines);
  const next = window[window.findIndex((hole) => hole.number === after) + 1]?.number;
  if (next === undefined) return null;
  return { parentBetId: bet.id, matchId: match.id, declaredAfterHole: after, startHole: next,
    pressingSide: lead > 0 ? 'b' : 'a', proof: proofFor(game, round, match, bet, after, lead, published) };
}

/** Positions of the money values inside a press proof: the game's three stakes, then the bet's stake. */
const proofGameStakePositions = [5, 6, 7];
const proofBetStakePosition = 5;

/**
 * The press proof with its stake values blanked out. Stakes may change after scoring starts, and a
 * press stays valid when they do: it inherits whatever its parent bet is now worth. Every other part
 * of the proof (golfers, sides, handicaps, the hole-by-hole position) must still match exactly.
 */
function proofWithoutStakes(proof: string): string {
  const separator = proof.indexOf(':');
  if (separator < 0) return proof;
  let parts: unknown;
  try {
    parts = JSON.parse(proof.slice(separator + 1));
  } catch {
    return proof;
  }
  if (!Array.isArray(parts)) return proof;
  const [game, round, bet, ...rest] = parts as unknown[];
  if (!Array.isArray(game) || !Array.isArray(bet)) return proof;
  const blankedGame = (game as unknown[]).map((value, index) => proofGameStakePositions.includes(index) ? null : value);
  const blankedBet = (bet as unknown[]).map((value, index) => index === proofBetStakePosition ? null : value);
  return `${proof.slice(0, separator)}:${JSON.stringify([blankedGame, round, blankedBet, ...rest])}`;
}

function sameOption(press: NassauManualPress, option: NassauPressOption | null): boolean {
  return option !== null && press.parentBetId === option.parentBetId && press.matchId === option.matchId
    && press.startHole === option.startHole && press.declaredAfterHole === option.declaredAfterHole
    && press.pressingSide === option.pressingSide
    && sameNassauProof(press.proof, option.proof);
}

/**
 * Proofs match exactly, or apart from their stake values, which may be edited after scoring. Score entry uses it
 * too, so a staged press stays chosen after a stake-only edit.
 */
export function sameNassauProof(saved: string, current: string): boolean {
  return saved === current || proofWithoutStakes(saved) === proofWithoutStakes(current);
}

/** The side that trails, given a lead where positive means side A is up. */
function sideBehind(lead: number): NassauSideKey {
  if (lead > 0) return 'b';
  return 'a';
}

/**
 * The turn press this match's first nine allows, whether or not the second nine has started: only when every
 * first-nine hole is decided and one side is exactly 1 down. Saved receipts are checked against it.
 */
function turnPressAt(
  game: PressMatchGameDefinition, round: NassauRoundContext, match: NassauMatchResult, published: NassauHandicapInputs,
): NassauTurnPressOption | null {
  if (game.kind !== 'nassau' || game.turnPress === undefined) return null;
  const firstNine = segmentHoles(match.holes, 'front', 'played');
  const firstHole = firstNine[0];
  const turn = firstNine.at(-1);
  const secondNineStart = segmentHoles(match.holes, 'back', 'played')[0];
  if (firstHole === undefined || turn === undefined || secondNineStart === undefined) return null;
  if (firstNine.some((hole) => hole.status !== 'complete')) return null;
  const lead = firstNine.reduce((position, hole) => position + delta(hole), 0);
  if (Math.abs(lead) !== 1) return null;
  const frontBet: ProofBet = { id: `${match.id}:front`, parentBetId: null, segment: 'front',
    startHole: firstHole.number, endHole: turn.number, stakeMinor: game.stakes.frontMinor };
  return {
    matchId: match.id, betId: `${match.id}:back`, startHole: secondNineStart.number,
    declaredAfterHole: turn.number, pressingSide: sideBehind(lead),
    proof: proofFor(game, round, match, frontBet, turn.number, lead, published, turnPressProofLabel),
  };
}

/**
 * True while no golfer in the match has a saved score, pickup or decision on any second-nine hole, so a new
 * turn press is called before anyone sees a second-nine result, even one scored out of order. Saved receipts
 * are replayed against the first nine alone and do not depend on this.
 */
function secondNineUntouched(match: NassauMatchResult, cards: readonly Scorecard[]): boolean {
  const secondNine = segmentHoles(match.holes, 'back', 'played');
  // A pending hole has no concession or halve; a decided one is complete or unavailable.
  if (secondNine.some((hole) => hole.status !== 'pending')) return false;
  const numbers = new Set(secondNine.map((hole) => hole.number));
  const golfers = new Set([...match.sideA.playerIds, ...match.sideB.playerIds]);
  return cards.every((card) => {
    if (!golfers.has(card.playerId)) return true;
    return card.holes.every((hole) => !numbers.has(hole.number) || hole.score.kind === 'unplayed');
  });
}

function sameTurnPress(press: NassauTurnPressOption, option: NassauTurnPressOption | null): boolean {
  if (option === null) return false;
  return press.matchId === option.matchId && press.betId === option.betId
    && press.startHole === option.startHole && press.declaredAfterHole === option.declaredAfterHole
    && press.pressingSide === option.pressingSide && sameNassauProof(press.proof, option.proof);
}

/** A primary bet's stake: the configured one, with the second nine doubled by a counted turn press. */
function primaryStake(game: PressMatchGameDefinition, segment: NassauSegment, turnPressed: boolean): number | null {
  if (segment === 'front') return game.stakes.frontMinor;
  if (segment === 'overall') return game.stakes.overallMinor;
  if (!turnPressed) return game.stakes.backMinor;
  // An invalid stake already makes the game unavailable; BigInt would throw on it.
  if (!Number.isSafeInteger(game.stakes.backMinor)) return null;
  return exact(BigInt(game.stakes.backMinor) * turnPressStakeMultiplier);
}

/** The primary bets' segments and hole ranges, in the order they are listed. */
function primarySegments(
  game: PressMatchGameDefinition, holes: readonly NassauHoleResult[], nines: NineOrder,
): readonly { readonly segment: NassauSegment; readonly start: number; readonly end: number }[] {
  const names: readonly NassauSegment[] = game.kind === 'match-play' ? ['overall'] : ['front', 'back', 'overall'];
  return names.flatMap((segment) => {
    const window = segmentHoles(holes, segment, nines);
    const start = window[0]?.number;
    const end = window.at(-1)?.number;
    if (start === undefined || end === undefined) return [];
    return [{ segment, start, end }];
  });
}

interface SavedTurnPress {
  readonly press: NassauTurnPress;
  readonly number: number;
}

/**
 * Sorts a match's saved turn presses into the one that counts, if any, and those kept for review. A match
 * presses at the turn once, so two receipts for one match both fail closed.
 */
function judgeTurnPresses(
  saved: readonly SavedTurnPress[], all: readonly SavedTurnPress[], option: NassauTurnPressOption | null,
): { readonly counted: NassauTurnPress | null; readonly stale: readonly NassauTurnPress[] } {
  let counted: NassauTurnPress | null = null;
  const stale: NassauTurnPress[] = [];
  for (const { press, number } of saved) {
    const uniqueId = all.filter((entry) => entry.press.id === press.id).length === 1;
    const valid = saved.length === 1 && uniqueId && number === press.startHole && sameTurnPress(press, option);
    if (valid) counted = press;
    else stale.push(press);
  }
  return { counted, stale };
}

export function calculateNassau(
  game: PressMatchGameDefinition, round: RoundSnapshot, cards: readonly Scorecard[], records: readonly NassauHoleRecord[] = [],
  published?: NassauHandicapInputs,
): NassauResults {
  return calculateNassauFromHandicaps(game, round, cards, records,
    published ?? { courseHandicaps: publishedCourseHandicaps(round) });
}

/** Recomputes public results from captured layouts and full CH, without private HI or fabricated tee metadata. */
export function calculateNassauFromHandicaps(
  game: PressMatchGameDefinition, round: NassauRoundContext, cards: readonly Scorecard[], records: readonly NassauHoleRecord[],
  published: NassauHandicapInputs,
): NassauResults {
  const issues: NassauIssue[] = [...nassauConfigurationIssues(game, round)];
  const invalidConfiguration = issues.length > 0;
  const ownRecords = records.filter((record) => record.gameId === game.id);
  const matches: NassauMatchResult[] = matchPairs(game).flatMap(([ai, bi]) => {
    const a = game.sides[ai];
    const b = game.sides[bi];
    if (!a || !b) return [];
    const id = nassauMatchId(game.id, ai, bi, game.sidesVersion);
    return [{ id, sideA: a, sideB: b, holes: holeResults(game, round, cards, ownRecords, id, a, b, invalidConfiguration, published), bets: [] }];
  });
  const matchIds = new Set(matches.map((match) => match.id));
  for (const record of ownRecords) {
    if (!Number.isInteger(record.number) || !round.teeProfile.holes.some((hole) => hole.number === record.number)
      || ownRecords.filter((entry) => entry.number === record.number).length !== 1
      || new Set(record.outcomes.map((entry) => entry.matchId)).size !== record.outcomes.length
      || record.outcomes.some((entry) => !['scores', 'side-a', 'side-b', 'halved'].includes(entry.outcome))) {
      issues.push({ code: 'invalid-record', number: record.number });
    }
    const unmatched = record.outcomes.filter((entry) => !matchIds.has(entry.matchId));
    if (unmatched.some((entry) => !isSupersededNassauMatch(game, entry.matchId))) {
      issues.push({ code: 'unknown-match', number: record.number });
    } else if (unmatched.length > 0) {
      issues.push({ code: 'superseded-outcome', number: record.number });
    }
  }
  const manual = ownRecords.flatMap((record) => record.presses.map((press) => ({ press, number: record.number })));
  const stalePresses: NassauManualPress[] = [];
  const pressOptions: NassauPressOption[] = [];
  const turnPresses: SavedTurnPress[] = ownRecords.flatMap((record) =>
    (record.turnPresses ?? []).map((press) => ({ press, number: record.number })));
  const staleTurnPresses: NassauTurnPress[] = [];
  const turnPressOptions: NassauTurnPressOption[] = [];
  const nines = nineOrder(game);
  const allBets: NassauBetResult[] = [];
  const recordInvalid = issues.some((issue) => issue.code === 'invalid-record' || issue.code === 'unknown-match');
  for (const match of matches) {
    const bets: NassauBetResult[] = [];
    const sides = [match.sideA, match.sideB];
    const add = (input: BetInput, stale = false) => {
      let next: BetInput | null = input;
      while (next !== null) {
        const bet = betResult(next, match.holes, nines, sides, stale, invalidConfiguration || recordInvalid);
        bets.push(bet);
        next = null;
        if (!game.automaticPresses || bet.status === 'stale' || invalidConfiguration || recordInvalid) continue;
        const window = betHoles(match.holes, bet, nines);
        for (const [index, hole] of window.slice(0, -1).entries()) {
          const after = hole.number;
          const lead = prefixAt(match.holes, bet, after, nines);
          if (lead === null) break;
          if (Math.abs(lead) >= 2) {
            const startHole = window[index + 1]?.number;
            if (startHole === undefined) break;
            next = { id: `${bet.id}:auto:${String(startHole)}`, matchId: match.id, segment: bet.segment,
              origin: 'automatic', parentBetId: bet.id, manualPress: null, startHole,
              endHole: bet.endHole, stakeMinor: bet.stakeMinor };
            break;
          }
        }
      }
    };
    const turnOption = turnPressAt(game, round, match, published);
    const savedTurnPresses = turnPresses.filter((entry) => entry.press.matchId === match.id);
    const turnPress = judgeTurnPresses(savedTurnPresses, turnPresses, turnOption);
    for (const press of turnPress.stale) {
      staleTurnPresses.push(press);
      issues.push({ code: 'stale-turn-press', pressId: press.id });
    }
    if (turnOption && savedTurnPresses.length === 0 && secondNineUntouched(match, cards)) {
      turnPressOptions.push(turnOption);
    }
    for (const { segment, start, end } of primarySegments(game, match.holes, nines)) {
      const doubledBy = segment === 'back' ? turnPress.counted : null;
      add({
        id: `${match.id}:${segment}`, matchId: match.id, segment, origin: 'primary', parentBetId: null,
        manualPress: null, startHole: start, endHole: end, stakeMinor: primaryStake(game, segment, doubledBy !== null),
        ...(doubledBy ? { turnPress: doubledBy } : {}),
      });
    }
    for (const { press, number } of [...manual].sort((a, b) =>
      match.holes.findIndex((hole) => hole.number === a.press.startHole) - match.holes.findIndex((hole) => hole.number === b.press.startHole)
      || (a.press.id < b.press.id ? -1 : a.press.id > b.press.id ? 1 : 0))) {
      if (press.matchId !== match.id) continue;
      const parent = bets.find((bet) => bet.id === press.parentBetId);
      const valid = parent !== undefined && number === press.startHole
        && manual.filter((entry) => entry.press.id === press.id).length === 1
        && sameOption(press, optionAt(game, round, match, parent, press.declaredAfterHole, published));
      if (!valid) { stalePresses.push(press); issues.push({ code: 'stale-press', pressId: press.id }); }
      if (!parent) continue;
      add({ id: nassauManualBetId(game.id, press.id), matchId: match.id, segment: parent.segment, origin: 'manual',
        parentBetId: press.parentBetId, manualPress: press, startHole: press.startHole, endHole: parent.endHole,
        stakeMinor: parent.stakeMinor }, !valid);
    }
    for (const bet of bets) {
      if (bet.status === 'stale') continue;
      let after = bet.startHole - 1;
      for (const hole of betHoles(match.holes, bet, nines)) {
        if (hole.status !== 'complete') break;
        after = hole.number;
      }
      const option = optionAt(game, round, match, bet, after, published);
      if (option && match.holes.find((hole) => hole.number === option.startHole)?.status === 'pending') pressOptions.push(option);
    }
    allBets.push(...bets);
    // Replace the immutable public receipt rather than mutating its readonly arrays.
    matches[matches.indexOf(match)] = { ...match, bets };
  }
  for (const { press } of manual.filter((entry) => !matchIds.has(entry.press.matchId))) {
    stalePresses.push(press);
    const code = isSupersededNassauMatch(game, press.matchId) ? 'superseded-press' : 'stale-press';
    issues.push({ code, pressId: press.id });
  }
  for (const { press } of turnPresses.filter((entry) => !matchIds.has(entry.press.matchId))) {
    staleTurnPresses.push(press);
    const code = isSupersededNassauMatch(game, press.matchId) ? 'superseded-turn-press' : 'stale-turn-press';
    issues.push({ code, pressId: press.id });
  }
  const resolved = allBets.filter((bet) => bet.settlement.status === 'complete');
  const pending = allBets.filter((bet) => bet.status === 'pending').length;
  const ids = [...new Set(game.sides.flatMap((side) => side.playerIds))];
  const rawBalances = ids.map((id) => resolved.reduce((sum, bet) =>
    sum + BigInt(bet.settlement.players.find((player) => player.playerId === id)?.netMinor ?? 0), 0n));
  const remainder = resolved.reduce((sum, bet) => sum + BigInt(bet.settlement.unallocatedMinor ?? 0), 0n);
  if (rawBalances.some((balance) => exact(balance) === null) || exact(remainder) === null) issues.push({ code: 'arithmetic-range' });
  // Records saved for earlier sides are listed for review but leave the current matches counted.
  const blockingIssues = issues.filter((issue) => !reviewOnly(issue));
  const unavailable = blockingIssues.length > 0 || allBets.some((bet) => bet.status === 'unavailable' || bet.status === 'stale');
  const status = unavailable ? 'unavailable' : pending > 0 ? 'in-progress' : 'complete';
  const settlementStatus = unavailable ? 'unavailable' : pending > 0 ? resolved.length ? 'partial' : 'pending' : 'complete';
  // Games without the rule keep their original result shape.
  const reportsTurnPresses = nines === 'played' || turnPresses.length > 0;
  const turnPressFields = reportsTurnPresses
    ? { turnPressOptions: blockingIssues.length ? [] : turnPressOptions, staleTurnPresses }
    : {};
  return { gameId: game.id, kind: game.kind, version: 1, status, matches, stalePresses, issues,
    pressOptions: blockingIssues.length ? [] : pressOptions, ...turnPressFields,
    settlement: { currency: 'USD', status: settlementStatus, resolvedBetCount: resolved.length, pendingBetCount: pending,
      players: ids.map((id, index) => playerSettlement(id, unavailable || !resolved.length ? null : exact(rawBalances[index] ?? 0n))),
      unallocatedMinor: unavailable || !resolved.length ? null : exact(remainder) } };
}

/** Validate a new declaration against the current saved position, not a client-authored lead. */
export function validateNassauManualPress(
  game: PressMatchGameDefinition, round: RoundSnapshot, cards: readonly Scorecard[],
  records: readonly NassauHoleRecord[], press: NassauManualPress, published?: NassauHandicapInputs,
): NassauPressValidation {
  if (records.some((record) => record.gameId === game.id && record.presses.some((entry) => entry.id === press.id))) {
    return { valid: false, reason: 'duplicate-id' };
  }
  return calculateNassau(game, round, cards, records, published).pressOptions.some((option) => sameOption(press, option))
    ? { valid: true } : { valid: false, reason: 'ineligible-or-stale' };
}

/**
 * Validates a new turn press against the saved first nine, not a client-authored position: the match has no
 * turn press yet, and the side exactly 1 down calls it before the second nine's first hole is scored.
 */
export function validateNassauTurnPress(
  game: PressMatchGameDefinition, round: RoundSnapshot, cards: readonly Scorecard[],
  records: readonly NassauHoleRecord[], press: NassauTurnPress, published?: NassauHandicapInputs,
): NassauTurnPressValidation {
  const saved = records
    .filter((record) => record.gameId === game.id)
    .flatMap((record) => record.turnPresses ?? []);
  if (saved.some((entry) => entry.id === press.id)) return { valid: false, reason: 'duplicate-id' };
  if (saved.some((entry) => entry.matchId === press.matchId)) return { valid: false, reason: 'already-pressed' };
  const options = calculateNassau(game, round, cards, records, published).turnPressOptions ?? [];
  if (options.some((option) => sameTurnPress(press, option))) return { valid: true };
  return { valid: false, reason: 'ineligible-or-stale' };
}

/** Replay an existing receipt at its historical declaration hole, including already-played child holes. */
export function revalidateNassauManualPress(
  game: PressMatchGameDefinition, round: RoundSnapshot, cards: readonly Scorecard[],
  records: readonly NassauHoleRecord[], press: NassauManualPress, published?: NassauHandicapInputs,
): NassauPressValidation {
  const result = calculateNassau(game, round, cards, records, published);
  const stored = records.flatMap((record) => record.gameId === game.id ? record.presses : []).filter((entry) => entry.id === press.id);
  const bet = result.matches.flatMap((match) => match.bets).find((entry) => entry.id === nassauManualBetId(game.id, press.id));
  return stored.length === 1 && sameOption(stored[0] ?? press, press) && bet && bet.status !== 'stale'
    ? { valid: true } : { valid: false, reason: 'ineligible-or-stale' };
}
