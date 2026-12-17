import type { RoundGameDefinition } from '../../domain/games';
import { sixesGameName } from '../../domain/sixes';
import type { GameDraft } from './game-draft';

/** The display name of a game that Dots can link to, or null when it is not a link target. */
function linkTargetName(game: RoundGameDefinition): string | null {
  if (game.kind === 'wolf') return 'Wolf';
  if (game.kind === 'nines') return 'Nines';
  if (game.kind === 'sixes') return sixesGameName(game.rotationHoles);
  return null;
}

/** How Dots compares net scores: through the linked game's rule, or not at all when standalone. */
export function dotsNetHint(draft: GameDraft, games: readonly RoundGameDefinition[]): string {
  if (draft.dotsMode !== 'linked') return 'No net ball comparison in standalone Dots.';
  const target = games.find((game) => game.id === draft.linkedGameId);
  // A Nassau plays its own match; Dots on it has no High/Low, so nothing in Dots is compared net.
  if (target?.kind === 'nassau') return 'No net ball comparison in Dots on a Nassau; the Nassau match keeps its own rule.';
  const name = target ? linkTargetName(target) : null;
  // Before a game is chosen there is no name to show, so the hint stays generic.
  const linkedGame = name ? `linked ${name} game’s` : 'linked game’s';
  return `Net comparisons use the explicitly ${linkedGame} saved handicap rule. Edit that game separately; this does not change it.`;
}
