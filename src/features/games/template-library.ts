import type { GameTemplateInput, SavedGameTemplate } from '../../domain/game-templates';

/**
 * The signed-in organizer's saved game templates, as the app injects them. The app reads the list at most once
 * per page view and keeps it current from write acknowledgements, so opening game forms costs no requests.
 */
export interface GameTemplateLibrary {
  readonly load: (signal: AbortSignal) => Promise<readonly SavedGameTemplate[]>;
  readonly create: (input: GameTemplateInput, requestId: string, signal: AbortSignal) => Promise<SavedGameTemplate>;
  readonly replace: (template: SavedGameTemplate, input: GameTemplateInput, requestId: string,
    signal: AbortSignal) => Promise<SavedGameTemplate>;
  readonly remove: (template: SavedGameTemplate, requestId: string, signal: AbortSignal) => Promise<void>;
}
