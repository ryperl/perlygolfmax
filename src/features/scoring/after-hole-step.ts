import type { DotsHoleRecord } from '../../domain/dots';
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
}

type SpecialsGame = Extract<RoundGameDefinition, { readonly kind: 'dots' | 'churchy' }>;

/** The group's games whose specials each golfer declares: Dots in any mode and enabled Churchie. */
function specialsGames(round: RoundScores, groupNumber: number): readonly SpecialsGame[] {
  const found: SpecialsGame[] = [];
  for (const game of round.games?.configuration.games ?? []) {
    const specials = game.kind === 'dots' || game.kind === 'churchy' && round.churchyEnabled === true;
    if (specials && game.groupNumber === groupNumber) found.push(game);
  }
  return found;
}

/** Whether the group plays a game with choices made after the hole that are not specials (Nassau presses). */
function hasGroupChoices(round: RoundScores, groupNumber: number): boolean {
  return (round.games?.configuration.games ?? []).some((game) =>
    (game.kind === 'nassau' || game.kind === 'match-play') && game.groupNumber === groupNumber);
}

/**
 * Decides whether this group's hole entry has a second step, and for whom. Returns null when the group
 * plays nothing that is called after the hole, so entry stays one step with Save & Next.
 */
export function afterHoleStep(round: RoundScores, group: RoundGroup, kpEligible: boolean): AfterHoleStep | null {
  const games = specialsGames(round, group.number);
  const choices = hasGroupChoices(round, group.number);
  if (games.length === 0 && !kpEligible && !choices) return null;
  const golferIds = group.playerIds.filter((playerId) => games.some((game) => game.playerIds.includes(playerId)));
  const title = games.length > 0 || kpEligible ? 'Specials' : 'Game choices';
  return { title, golferIds };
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
    const record = staged?.find((entry) => entry.gameId === game.id) ?? saved?.find((entry) => entry.gameId === game.id);
    if (record) records.push(record);
  }
  return dotsSpecialsHeld(records, playerId);
}
