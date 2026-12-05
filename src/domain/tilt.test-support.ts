import type { TiltHoleInput, TiltPlayerRoundInput, TiltRoundInput, TiltScore } from './tilt.js';
import type { TiltSettings } from './tilt-settings.js';
import { defaultTiltSettings } from './tilt-settings.js';

const par = 4;

/** Gross scoring with no handicap, so each test can state results directly relative to par. */
export function grossSettings(overrides: Partial<TiltSettings> = {}): TiltSettings {
  return { ...defaultTiltSettings(1), scoreBasis: 'gross', ...overrides };
}

/** Converts a score relative to par 4 into a stroke score; `null` is unplayed and `'pickup'` is unfinished. */
function scoreFor(toPar: number | null | 'pickup'): TiltScore {
  if (toPar === null) return { kind: 'unplayed' };
  if (toPar === 'pickup') return { kind: 'unfinished' };
  return { kind: 'strokes', strokes: par + toPar };
}

/**
 * Holes numbered from `firstHole`, all par 4 with stroke index equal to the hole number, padded with unplayed
 * holes to `holeCount`.
 */
export function holesFromToPar(results: readonly (number | null | 'pickup')[], holeCount = 18,
  firstHole = 1): readonly TiltHoleInput[] {
  return Array.from({ length: holeCount }, (_, index) => {
    const number = ((firstHole - 1 + index) % holeCount) + 1;
    return { number, par, strokeIndex: number, score: scoreFor(results[index] ?? null) };
  });
}

export function playerRound(playerId: string, results: readonly (number | null | 'pickup')[],
  courseHandicap: number | null = 0, holeCount = 18): TiltPlayerRoundInput {
  return { playerId, courseHandicap, holes: holesFromToPar(results, holeCount) };
}

/** A round where every listed golfer finishes all holes; missing results are pars. */
export function completeRound(roundId: string, golfers: Readonly<Record<string, readonly number[]>>,
  holeCount = 18): TiltRoundInput {
  return {
    roundId,
    name: `Fictional ${roundId}`,
    players: Object.entries(golfers).map(([playerId, results]) => {
      const padded = Array.from({ length: holeCount }, (_, index) => results[index] ?? 0);
      return playerRound(playerId, padded, 0, holeCount);
    }),
  };
}

export const birdie = -1;
export const eagle = -2;
export const albatross = -3;
export const bogey = 1;
export const double = 2;
