import type { DotsHoleRecord, DotsSpecialKind } from '../../domain/dots';
import { countedDotsRecord, dotsManualKindsFor } from '../../domain/dots';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import type { RoundGroup } from '../../domain/setup';

/**
 * The second step of hole entry: what the group calls after everyone's score is in. Golfers with their
 * own specials get a tab each; group choices (contests, KP, Nassau presses) sit below the tabs.
 */
export interface AfterHoleStep {
  readonly title: 'Specials' | 'Game choices';
  /** Golfers with personal specials on this hole, in playing-group order. */
  readonly golferIds: readonly string[];
  /**
   * A Nassau or Match Play press (manual or turn) can be declared on this hole, from acknowledged results. Then the
   * group has a real decision to make, so the step stays the leading action even when it holds only game choices.
   */
  readonly pressOffered?: boolean;
}

type SpecialsGame = Extract<RoundGameDefinition, { readonly kind: 'dots' | 'churchy' }>;

/** The hole facts that decide which choices it offers. */
export interface AfterHoleFacts {
  /** The hole number, which finds each golfer's personal par on their own tee. */
  readonly number: number;
  /** The captured hole par, which decides the category contests (KP on par 3s, Long Drive and Blue Plate on 5s). */
  readonly par: number;
  /** Whether the round's KP competition takes an entry on this hole. */
  readonly kpEligible: boolean;
  /**
   * Golfers who already hold a counted special or call on this hole, saved or staged (see `countedClaimHolders`).
   * They keep their tab even when nothing new can be entered for them, so a claim that no longer fits can still be
   * reviewed and cleared.
   */
  readonly claimedBy?: ReadonlySet<string>;
}

const callKinds: readonly DotsSpecialKind[] = ['paree', 'murphy', 'pully-murphy'];

/** The par a category contest is played on, or undefined for a special that is not a contest. */
function contestPar(kind: DotsSpecialKind): number | undefined {
  if (kind === 'kp') return 3;
  if (kind === 'long-drive' || kind === 'blue-plate') return 5;
  return undefined;
}

/** Gorilla is reaching a personal par-5 green in two, so it is offered only on a golfer's own par 5. */
const gorillaPar = 5;

/**
 * Whether a golfer can enter one of the game's switched-on specials for themself on a hole of this personal par:
 * a tap special or a call. Category contests are group choices, not personal ones, so they give no golfer a tab.
 */
function offersPersonalEntry(game: SpecialsGame, personalPar: number): boolean {
  const manual = game.kind === 'dots' ? dotsManualKindsFor(game) : dotsManualKindsFor({});
  return game.specials.some(({ kind }) => {
    if (kind === 'gorilla') return personalPar === gorillaPar;
    return manual.includes(kind) || callKinds.includes(kind);
  });
}

/** Whether the game has a category contest on a hole of this captured par, as a group choice below the tabs. */
function offersContest(game: SpecialsGame, par: number): boolean {
  return game.specials.some(({ kind }) => {
    // Assassin needs the KP and Blue Plate qualifiers even while those contests are switched off.
    if (kind === 'assassin') return par === 3 || par === 5;
    return contestPar(kind) === par;
  });
}

/**
 * Whether one of the game's switched-on specials is entered on this hole: a tap special or call for some golfer,
 * or a category contest played on this par. Automatic awards (Birdie, String and the like) are never entered by hand.
 */
function offersEntry(game: SpecialsGame, hole: AfterHoleFacts, round: RoundScores): boolean {
  if (offersContest(game, hole.par)) return true;
  if (game.playerIds.some((playerId) => hole.claimedBy?.has(playerId) === true)) return true;
  return game.playerIds.some((playerId) => offersPersonalEntry(game, personalPar(round, playerId, hole)));
}

/** The golfer's par on this hole from their own tee, or the captured hole par when they play the default tee. */
function personalPar(round: RoundScores, playerId: string, hole: AfterHoleFacts): number {
  const tee = round.playerTees?.find((entry) => entry.playerId === playerId)?.profile;
  return tee?.holes.find((entry) => entry.number === hole.number)?.par ?? hole.par;
}

/** Whether the golfer gets a specials tab: they can enter something themself, or already hold a claim. */
function hasPersonalTab(round: RoundScores, games: readonly SpecialsGame[], playerId: string,
  hole: AfterHoleFacts): boolean {
  if (hole.claimedBy?.has(playerId) === true) return true;
  return games.some((game) => game.playerIds.includes(playerId)
    && offersPersonalEntry(game, personalPar(round, playerId, hole)));
}

/** The group's games with specials to enter on this hole: Dots in any mode and enabled Churchie. */
function specialsGames(round: RoundScores, groupNumber: number, hole?: AfterHoleFacts): readonly SpecialsGame[] {
  const found: SpecialsGame[] = [];
  for (const game of round.games?.configuration.games ?? []) {
    const specials = game.kind === 'dots' || game.kind === 'churchy' && round.churchyEnabled === true;
    if (!specials || game.groupNumber !== groupNumber) continue;
    if (hole !== undefined && !offersEntry(game, hole, round)) continue;
    found.push(game);
  }
  return found;
}

/** Whether the group plays a game with choices made after the hole that are not specials (Nassau presses). */
function hasGroupChoices(round: RoundScores, groupNumber: number): boolean {
  return (round.games?.configuration.games ?? []).some((game) =>
    (game.kind === 'nassau' || game.kind === 'match-play') && game.groupNumber === groupNumber);
}

/** Whether a saved result offers a manual or turn press starting on this hole for one of the group's match games. */
function pressOfferedOnHole(round: RoundScores, groupNumber: number, holeNumber: number): boolean {
  for (const game of round.games?.configuration.games ?? []) {
    const matchGame = game.kind === 'nassau' || game.kind === 'match-play';
    if (!matchGame || game.groupNumber !== groupNumber) continue;
    const result = round.games?.results.find((entry) => entry.gameId === game.id)?.nassau;
    const options = [...result?.pressOptions ?? [], ...result?.turnPressOptions ?? []];
    if (options.some((option) => option.startHole === holeNumber)) return true;
  }
  return false;
}

/**
 * Decides whether this group's hole entry has a second step, and for whom. Returns null when the group
 * plays nothing that is called after the hole, so entry stays one step with Save & Next. A golfer gets a tab
 * only when the tab would hold something: a contest-only hole has group choices and no tabs.
 */
export function afterHoleStep(round: RoundScores, group: RoundGroup, hole: AfterHoleFacts): AfterHoleStep | null {
  const games = specialsGames(round, group.number, hole);
  const kpEligible = hole.kpEligible;
  const choices = hasGroupChoices(round, group.number);
  if (games.length === 0 && !kpEligible && !choices) return null;
  const golferIds = group.playerIds.filter((playerId) => hasPersonalTab(round, games, playerId, hole));
  const title = games.length > 0 || kpEligible ? 'Specials' : 'Game choices';
  if (choices && pressOfferedOnHole(round, group.number, hole.number)) return { title, golferIds, pressOffered: true };
  return { title, golferIds };
}

/**
 * Golfers who hold a special or call in any of these hole records, as given. Used to keep a tab for a golfer whose
 * saved claim the hole no longer offers, so it can still be reviewed and cleared.
 */
export function golfersHoldingClaims(records: readonly (DotsHoleRecord | undefined)[]): ReadonlySet<string> {
  const holders = new Set<string>();
  for (const record of records) {
    for (const player of record?.players ?? []) {
      const counted = Object.values(player.counts).some((count) => typeof count === 'number' && count > 0);
      if (counted || player.calls.length > 0) holders.add(player.playerId);
    }
  }
  return holders;
}

/**
 * Golfers holding a counted special or call on this hole in this group's current games: Dots in any mode and enabled
 * Churchie v3. Records of deleted games, of another group or of switched-off Churchie are ignored, and so are
 * switched-off claims: they stay saved but the tab shows no control for them, so they must not open a tab.
 */
export function countedClaimHolders(round: RoundScores, groupNumber: number,
  records: readonly (DotsHoleRecord | undefined)[]): ReadonlySet<string> {
  const games = specialsGames(round, groupNumber);
  const counted: DotsHoleRecord[] = [];
  for (const record of records) {
    const game = games.find((entry) => entry.id === record?.gameId);
    if (!record || !game) continue;
    counted.push(countedDotsRecord(record, game));
  }
  return golfersHoldingClaims(counted);
}

/**
 * How many Dots specials a golfer holds on this hole across the given records: each counted special,
 * each call and each contest won. Second places are not counted; they only decide an Assassin.
 */
export function dotsSpecialsHeld(records: readonly DotsHoleRecord[], playerId: string): number {
  let held = 0;
  for (const record of records) {
    const declaration = record.players.find((player) => player.playerId === playerId);
    for (const count of Object.values(declaration?.counts ?? {})) {
      if (typeof count === 'number' && count > 0) held += count;
    }
    held += declaration?.calls.length ?? 0;
    held += record.contests.filter((contest) => contest.status === 'awarded' && contest.winnerId === playerId).length;
  }
  return held;
}

/** The tab's specials line: "none yet", "1 special" or "3 specials". */
export function specialsHeldLabel(count: number): string {
  if (count === 0) return 'none yet';
  if (count === 1) return '1 special';
  return `${String(count)} specials`;
}

/**
 * Dots specials a golfer holds on this hole for the specials tab, from the staged records where the group has
 * edits and the saved ones otherwise. Undefined when the group also plays Churchie, whose specials are not
 * counted here, or plays no Dots.
 */
export function heldDotsSpecials(round: RoundScores, groupNumber: number, playerId: string,
  staged: readonly DotsHoleRecord[] | undefined, saved: readonly DotsHoleRecord[] | undefined): number | undefined {
  const games = specialsGames(round, groupNumber);
  if (games.length === 0 || games.some((game) => game.kind !== 'dots')) return undefined;
  const records: DotsHoleRecord[] = [];
  for (const game of games) {
    if (game.kind !== 'dots') continue;
    const record = staged?.find((entry) => entry.gameId === game.id) ?? saved?.find((entry) => entry.gameId === game.id);
    // A switched-off special keeps its saved claim, but neither the controls nor the results count it.
    if (record) records.push(countedDotsRecord(record, game));
  }
  return dotsSpecialsHeld(records, playerId);
}
