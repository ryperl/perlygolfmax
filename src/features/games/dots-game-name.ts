import type { GameDraft } from './game-draft';

/** The name a new Dots game gets, so the scorecard says which Dots it is: "Dots · 3s", "Dots · Individual". */
export function dotsModeName(draft: Pick<GameDraft, 'dotsMode' | 'dotsRotationHoles'>): string {
  const mode = draft.dotsMode ?? 'individual';
  if (mode === 'rotating') return draft.dotsRotationHoles === 6 ? 'Dots · 6s' : 'Dots · 3s';
  if (mode === 'fixed') return 'Dots · Fixed partners';
  // A linked game reads as one with its partner game ("Nines + Dots"), so it keeps the plain name.
  if (mode === 'linked') return 'Dots';
  return 'Dots · Individual';
}

const defaultNames = new Set(['', 'Dots', 'Dots · 3s', 'Dots · 6s', 'Dots · Individual', 'Dots · Fixed partners']);

/** Whether a name is one the app gave a Dots game, rather than one the organizer chose. */
export function isDefaultDotsName(name: string): boolean {
  return defaultNames.has(name.trim());
}

/**
 * Keeps a new Dots game's default name in step with its mode. A name the organizer typed or kept from a
 * template (preserveName) stays as it is, and so does a saved game's name.
 */
export function withDotsModeName(next: GameDraft, existing: boolean): GameDraft {
  if (existing || next.kind !== 'dots' || next.preserveName === true || !isDefaultDotsName(next.name)) return next;
  const name = dotsModeName(next);
  return next.name === name ? next : { ...next, name };
}
