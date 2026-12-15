/**
 * The public start page's first events request, started at app launch.
 *
 * Without this, the request waits for the lazily loaded page code to download and render, so a phone on a
 * course pays for the download and the request one after the other. The page's client later claims the response
 * through `prefetchingSend`, which hands it out once and only while it is fresh; every other request, and any
 * request after that, goes to the network as usual.
 */

/** A response older than this is not shown as the current directory; the page reads it again instead. */
const FRESH_FOR_MS = 30_000;

/** Same request options the public client sends, so the server sees an identical public read. */
const PUBLIC_READ: RequestInit = { cache: 'no-store', credentials: 'omit', headers: {} };

interface Prefetch {
  readonly url: string;
  readonly startedAt: number;
  readonly response: Promise<Response>;
}

let pending: Prefetch | undefined;

/** The public directory's first page address for a configured API root. */
export function firstEventsPageUrl(apiUrl: string): string {
  return `${apiUrl}/public/events`;
}

/** Starts the first directory read now. A second call while one is waiting starts nothing. */
export function prefetchFirstEventsPage(apiUrl: string, send: typeof fetch = fetch, now: () => number = Date.now): void {
  if (pending) return;
  const url = firstEventsPageUrl(apiUrl);
  const response = send(url, PUBLIC_READ);
  // A failed prefetch is reported to the page when it claims it, not as an unhandled rejection at launch.
  response.catch(() => undefined);
  pending = { url, startedAt: now(), response };
}

/** Forgets any waiting prefetch. Tests use it to start each scenario clean. */
export function clearFirstEventsPage(): void {
  pending = undefined;
}

/**
 * A `fetch` that answers the first matching directory read from the launch prefetch, then behaves as `send`.
 * A caller that aborts before the response arrives leaves the prefetch for the next caller, so React's
 * development double effects do not waste it.
 */
export function prefetchingSend(send: typeof fetch = fetch, now: () => number = Date.now): typeof fetch {
  return (input, init) => {
    const claimed = claim(input, now());
    if (!claimed) return send(input, init);
    return whenNotAborted(claimed, init?.signal ?? undefined);
  };
}

function claim(input: RequestInfo | URL, at: number): Prefetch | undefined {
  if (!pending || typeof input !== 'string' || input !== pending.url) return undefined;
  const claimed = pending;
  pending = undefined;
  if (at - claimed.startedAt > FRESH_FOR_MS) return undefined;
  return claimed;
}

function whenNotAborted(claimed: Prefetch, signal: AbortSignal | undefined): Promise<Response> {
  if (!signal) return claimed.response;
  return new Promise((resolve, reject) => {
    const abort = () => {
      pending ??= claimed;
      reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
    };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    claimed.response.then((response) => {
      signal.removeEventListener('abort', abort);
      resolve(response);
    }, (error: unknown) => {
      signal.removeEventListener('abort', abort);
      reject(error instanceof Error ? error : new Error('The first events request failed.'));
    });
  });
}
