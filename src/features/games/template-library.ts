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
  /**
   * Calls `onChange` whenever the list changes: after any form's acknowledged write, or a refresh. Every open
   * game form then shows the same list. Returns the unsubscribe function.
   */
  readonly subscribe: (onChange: () => void) => () => void;
  /** Forgets the list, so the next load reads it again; for a template changed on another device. */
  readonly refresh: () => void;
}
