import { useCallback, useEffect, useState } from 'react';
import type { GameTemplateSummary, SavedGameTemplate } from '../../domain/game-templates';
import type { GameTemplateLibrary } from './template-library';

export type TemplateListState<T extends GameTemplateSummary = GameTemplateSummary> =
  | { readonly status: 'unavailable' }
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly templates: readonly T[] };

export type SavedTemplatesState = TemplateListState<SavedGameTemplate>;

export interface TemplateList<T extends GameTemplateSummary> {
  readonly state: TemplateListState<T>;
  readonly retry: () => void;
  /** Puts an acknowledged create or replace into the list shown here. */
  readonly saved: (template: T) => void;
  /** Takes an acknowledged delete out of the list shown here. */
  readonly removed: (id: string) => void;
}

export type SavedTemplates = TemplateList<SavedGameTemplate>;

/** Reads a template list; the app's adapter caches it, so forms opening together share one request. */
export type LoadTemplates<T extends GameTemplateSummary> = (signal: AbortSignal) => Promise<readonly T[]>;

const loadFailed = 'Templates could not be loaded. Built-in templates still work.';

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : loadFailed;
}

/**
 * The organizer's saved templates for one game form. Without a library (anonymous visitors, or an API that
 * doesn't advertise templates) nothing is read and the state stays unavailable.
 */
export function useSavedTemplates(library: GameTemplateLibrary | undefined): SavedTemplates {
  return useTemplateList(library?.load, library?.subscribe);
}

/** One template list for a game form: read once when there is a loader, and kept current from acknowledgements. */
export function useTemplateList<T extends GameTemplateSummary>(load: LoadTemplates<T> | undefined,
  subscribe?: (onChange: () => void) => () => void): TemplateList<T> {
  const [attempt, setAttempt] = useState(0);
  // The latest settled read, tagged with what it read, so a new loader or retry shows loading until it settles.
  const [settled, setSettled] = useState<SettledRead<T> | null>(null);
  useEffect(() => {
    if (load === undefined) return undefined;
    const controller = new AbortController();
    const settle = (state: TemplateListState<T>) => {
      if (!controller.signal.aborted) setSettled({ load, attempt, state });
    };
    load(controller.signal).then((templates) => {
      settle({ status: 'ready', templates });
    }, (error: unknown) => {
      settle({ status: 'error', message: messageOf(error) });
    });
    return () => { controller.abort(); };
  }, [load, attempt]);
  // Another form's acknowledged write, or a refresh, changed the shared list: load it again. The cache answers
  // a write without a request; only a refresh reads, once for every open form.
  useEffect(() => {
    if (subscribe === undefined) return undefined;
    return subscribe(() => { setAttempt((value) => value + 1); });
  }, [subscribe]);
  const retry = useCallback(() => { setAttempt((value) => value + 1); }, []);
  const saved = useCallback((template: T) => {
    setSettled((current) => withReadyList(current, (templates) => [
      ...templates.filter((entry) => entry.id !== template.id), template,
    ]));
  }, []);
  const removed = useCallback((id: string) => {
    setSettled((current) => withReadyList(current, (templates) => templates.filter((entry) => entry.id !== id)));
  }, []);
  return { state: currentState(load, attempt, settled), retry, saved, removed };
}

interface SettledRead<T extends GameTemplateSummary> {
  readonly load: LoadTemplates<T>;
  readonly attempt: number;
  readonly state: TemplateListState<T>;
}

function currentState<T extends GameTemplateSummary>(load: LoadTemplates<T> | undefined, attempt: number,
  settled: SettledRead<T> | null): TemplateListState<T> {
  if (load === undefined) return { status: 'unavailable' };
  if (settled === null || settled.load !== load) return { status: 'loading' };
  // While the list loads again after a change, keep showing the last list rather than flashing "Loading".
  if (settled.attempt !== attempt && settled.state.status !== 'ready') return { status: 'loading' };
  return settled.state;
}

/** Applies an acknowledged write to a loaded list; a list still loading or failed is left as it is. */
function withReadyList<T extends GameTemplateSummary>(current: SettledRead<T> | null,
  change: (templates: readonly T[]) => readonly T[]): SettledRead<T> | null {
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
