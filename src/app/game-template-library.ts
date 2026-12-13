import type { GameTemplateClient } from '../client/game-templates';
import type { QuickRoundGameTemplate, SavedGameTemplate } from '../domain/game-templates';
import { gameTemplateNameKey } from '../contracts/game-templates';
import type { GameTemplateLibrary } from '../features/games';

function byName<T extends QuickRoundGameTemplate>(templates: readonly T[]): readonly T[] {
  return [...templates].sort((left, right) => gameTemplateNameKey(left.name).localeCompare(gameTemplateNameKey(right.name)));
}

function withTemplate(templates: readonly SavedGameTemplate[], template: SavedGameTemplate): readonly SavedGameTemplate[] {
  return byName([...templates.filter((entry) => entry.id !== template.id), template]);
}

/**
 * One shared read of the templates organizers share with Quick rounds, per page view: every Games step that asks
 * gets the same list, and a failed read is forgotten so the next ask retries.
 */
export function createSharedTemplateCache(
  read: (signal: AbortSignal) => Promise<readonly QuickRoundGameTemplate[]>,
): (signal: AbortSignal) => Promise<readonly QuickRoundGameTemplate[]> {
  let cached: readonly QuickRoundGameTemplate[] | undefined;
  let reading: Promise<readonly QuickRoundGameTemplate[]> | undefined;
  return async () => {
    if (cached !== undefined) return cached;
    // Shared by every form that asks, so the read has its own lifetime rather than the first form's signal.
    reading ??= read(new AbortController().signal).then((templates) => {
      cached = byName(templates);
      return cached;
    }).finally(() => { reading = undefined; });
    return reading;
  };
}

/**
 * One cache of the account's templates for the page view. The list is read the first time a game form asks
 * for it, never on page load and never polled; each acknowledged write updates the cache instead of rereading.
 * `forEvent` binds writes to the event they are saved from, which proves the organizer owns an event.
 */
export function createGameTemplateCache(client: GameTemplateClient) {
  let cached: readonly SavedGameTemplate[] | undefined;
  type Change = (templates: readonly SavedGameTemplate[]) => readonly SavedGameTemplate[];
  /**
   * The list read in flight. Writes acknowledged meanwhile may be missing from its answer, so they are replayed
   * over it; each replaces or removes one template by ID, so replaying one the answer already holds is harmless.
   */
  interface ListRead {
    readonly done: Promise<readonly SavedGameTemplate[]>;
    readonly replay: Change[];
  }
  let current: ListRead | undefined;
  const listeners = new Set<() => void>();
  function notify() {
    for (const listener of listeners) listener();
  }
  function update(change: Change) {
    if (cached !== undefined) cached = change(cached);
    current?.replay.push(change);
    notify();
  }
  function startRead(): ListRead {
    const replay: Change[] = [];
    // Forms that open together share one read, so it has its own lifetime: closing the form that started it
    // must not abort it for the others.
    const done = client.list(new AbortController().signal).then((templates) => {
      let list = byName(templates);
      for (const change of replay) list = change(list);
      // A refresh meanwhile started a newer read, whose answer is the one to keep.
      if (current === read) cached = list;
      return list;
    }).finally(() => {
      // A failed read is forgotten so the next one retries.
      if (current === read) current = undefined;
    });
    const read: ListRead = { done, replay };
    return read;
  }
  async function load(): Promise<readonly SavedGameTemplate[]> {
    if (cached !== undefined) return cached;
    current ??= startRead();
    return current.done;
  }
  function subscribe(onChange: () => void) {
    listeners.add(onChange);
    return () => { listeners.delete(onChange); };
  }
  function refresh() {
    cached = undefined;
    current = undefined;
    notify();
  }
  // One library per event, so a form keeps the same library object across renders.
  const libraries = new Map<string, GameTemplateLibrary>();
  function forEvent(eventId: string): GameTemplateLibrary {
    const existing = libraries.get(eventId);
    if (existing) return existing;
    const library = eventLibrary(eventId);
    libraries.set(eventId, library);
    return library;
  }
  const eventLibrary = (eventId: string): GameTemplateLibrary => ({
    load, subscribe, refresh,
    async create(input, requestId, signal) {
      const saved = await client.create(input, eventId, requestId, signal);
      update((templates) => withTemplate(templates, saved));
      return saved;
    },
    async replace(template, input, requestId, signal) {
      const saved = await client.replace(template, input, eventId, requestId, signal);
      update((templates) => withTemplate(templates, saved));
      return saved;
    },
    async remove(template, requestId, signal) {
      await client.remove(template, eventId, requestId, signal);
      update((templates) => templates.filter((entry) => entry.id !== template.id));
    },
  });
  return forEvent;
}
