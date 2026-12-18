import type { DotsGameDefinition } from '../../domain/dots';
import type { RoundGameDefinition } from '../../domain/games';

/** The Dots games linked to this game. They take their sides (and stake or price) from it, so they go with it. */
export function linkedDotsGames(games: readonly RoundGameDefinition[],
  game: RoundGameDefinition): readonly DotsGameDefinition[] {
  return games.filter((entry): entry is DotsGameDefinition => entry.kind === 'dots' && entry.mode === 'linked'
    && entry.linkedGameId === game.id);
}

/** The round's games after deleting one game and any Dots game linked to it, in saved order. */
export function gamesAfterDeleting(games: readonly RoundGameDefinition[],
  game: RoundGameDefinition): readonly RoundGameDefinition[] {
  const deletedIds = new Set([game.id, ...linkedDotsGames(games, game).map((entry) => entry.id)]);
  return games.filter((entry) => !deletedIds.has(entry.id));
}
