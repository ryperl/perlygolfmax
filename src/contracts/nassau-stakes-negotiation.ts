/**
 * Nassau and Match Play stakes can change after scoring starts. A manual press keeps the proof it
 * was declared with, which records the stakes at that time, and newer clients compare proofs
 * without those stake values so the press stays valid at the new stake.
 *
 * Browsers built before this recompute Nassau results exactly and compare proofs in full, so they
 * would mark such a press stale, disagree with the API and reject the whole round. Clients that
 * understand repriced presses ask with `nassauStakes=1`; older clients reading a round with a
 * repriced press get a clear "refresh to update" (426) instead of a broken page.
 */
import { isRecord } from './events.js';

export const nassauStakesQuery = 'nassauStakes=1';

export const nassauStakesClientUpdateCode = 'NASSAU_STAKES_CLIENT_UPDATE_REQUIRED';

const proofPrefixes = ['nassau-v1:', 'match-play-v1:'];

/** A press proof's game section: [game id, basis, variant, group, sides, front, back, overall, ...]. */
interface ProofStakes {
  readonly gameId: unknown;
  readonly stakes: readonly unknown[];
}

function proofStakes(proof: string): ProofStakes | null {
  const prefix = proofPrefixes.find((entry) => proof.startsWith(entry));
  if (!prefix) return null;
  let parts: unknown;
  try {
    parts = JSON.parse(proof.slice(prefix.length));
  } catch {
    return null;
  }
  if (!Array.isArray(parts) || !Array.isArray(parts[0])) return null;
  const game = parts[0] as unknown[];
  return { gameId: game[0], stakes: [game[5], game[6], game[7]] };
}

interface PressScan {
  /**
   * Every front, back and overall stake set seen for each Nassau or Match Play game, by game ID. A
   * response can hold more than one: a game-save replay carries its historical change receipt next to
   * the latest round, so no single set may hide another.
   */
  readonly games: Map<unknown, (readonly unknown[])[]>;
  readonly proofs: ProofStakes[];
}

function scan(value: unknown, found: PressScan): void {
  if (Array.isArray(value)) {
    for (const entry of value) scan(entry, found);
    return;
  }
  if (!isRecord(value)) return;
  if ((value.kind === 'nassau' || value.kind === 'match-play') && isRecord(value.stakes)) {
    const stakes = [value.stakes.frontMinor, value.stakes.backMinor, value.stakes.overallMinor];
    found.games.set(value.id, [...found.games.get(value.id) ?? [], stakes]);
  }
  if (typeof value.proof === 'string') {
    const stakes = proofStakes(value.proof);
    if (stakes) found.proofs.push(stakes);
  }
  for (const entry of Object.values(value)) scan(entry, found);
}

/**
 * True when a value holds a Nassau or Match Play game together with a manual press declared at
 * different stakes. Without the game alongside, an older client has nothing to recompute.
 */
export function containsRepricedNassauPress(value: unknown): boolean {
  const found: PressScan = { games: new Map(), proofs: [] };
  scan(value, found);
  return found.proofs.some(({ gameId, stakes }) => {
    const seen = found.games.get(gameId) ?? [];
    return seen.some((current) => current.some((stake, index) => stake !== stakes[index]));
  });
}
