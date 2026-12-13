import { useCallback, useEffect, useState } from 'react';
import type { SavedGameTemplate } from '../../domain/game-templates';
import type { GameTemplateLibrary } from './template-library';

export type SavedTemplatesState =
  | { readonly status: 'unavailable' }
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly templates: readonly SavedGameTemplate[] };

export interface SavedTemplates {
  readonly state: SavedTemplatesState;
  readonly retry: () => void;
  /** Puts an acknowledged create or replace into the list shown here. */
  readonly saved: (template: SavedGameTemplate) => void;
  /** Takes an acknowledged delete out of the list shown here. */
  readonly removed: (id: string) => void;
}

const loadFailed = 'Your templates could not be loaded. Built-in templates still work.';

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : loadFailed;
}

/**
 * The organizer's saved templates for one game form. Without a library (anonymous visitors, or an API that
 * doesn't advertise templates) nothing is read and the state stays unavailable.
 */
export function useSavedTemplates(library: GameTemplateLibrary | undefined): SavedTemplates {
  const [attempt, setAttempt] = useState(0);
  // The latest settled read, tagged with what it read, so a new library or retry shows loading until it settles.
  const [settled, setSettled] = useState<SettledRead | null>(null);
  useEffect(() => {
    if (library === undefined) return undefined;
    const controller = new AbortController();
    const settle = (state: SavedTemplatesState) => {
      if (!controller.signal.aborted) setSettled({ library, attempt, state });
    };
    library.load(controller.signal).then((templates) => {
      settle({ status: 'ready', templates });
    }, (error: unknown) => {
      settle({ status: 'error', message: messageOf(error) });
    });
    return () => { controller.abort(); };
  }, [library, attempt]);
  // Another form's acknowledged write, or a refresh, changed the shared list: load it again. The cache answers
  // a write without a request; only a refresh reads, once for every open form.
  useEffect(() => {
    if (library === undefined) return undefined;
    return library.subscribe(() => { setAttempt((value) => value + 1); });
  }, [library]);
  const retry = useCallback(() => { setAttempt((value) => value + 1); }, []);
  const saved = useCallback((template: SavedGameTemplate) => {
    setSettled((current) => withReadyList(current, (templates) => [
      ...templates.filter((entry) => entry.id !== template.id), template,
    ]));
  }, []);
  const removed = useCallback((id: string) => {
    setSettled((current) => withReadyList(current, (templates) => templates.filter((entry) => entry.id !== id)));
  }, []);
  return { state: currentState(library, attempt, settled), retry, saved, removed };
}

interface SettledRead {
  readonly library: GameTemplateLibrary;
  readonly attempt: number;
  readonly state: SavedTemplatesState;
}

function currentState(library: GameTemplateLibrary | undefined, attempt: number,
  settled: SettledRead | null): SavedTemplatesState {
  if (library === undefined) return { status: 'unavailable' };
  if (settled === null || settled.library !== library) return { status: 'loading' };
  // While the list loads again after a change, keep showing the last list rather than flashing "Loading".
  if (settled.attempt !== attempt && settled.state.status !== 'ready') return { status: 'loading' };
  return settled.state;
}

/** Applies an acknowledged write to a loaded list; a list still loading or failed is left as it is. */
function withReadyList(current: SettledRead | null,
  change: (templates: readonly SavedGameTemplate[]) => readonly SavedGameTemplate[]): SettledRead | null {
  if (current?.state.status !== 'ready') return current;
  return { ...current, state: { status: 'ready', templates: change(current.state.templates) } };
}

/**
 * A stable retry ID per payload: retrying the same unconfirmed write reuses its ID, so the server answers it
 * once; any change to what is being written starts a new attempt.
 */
export function nextRetryId(previous: { readonly payload: string; readonly id: string } | null, payload: string) {
  if (previous !== null && previous.payload === payload) return previous;
  return { payload, id: crypto.randomUUID() };
}
