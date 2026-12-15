/** Long enough for a weak signal at the course, short enough that Reload never seems stuck. */
const refetchTimeoutMs = 4_000;

/** Every screen file this page has tried to load. Vite adds one of these links per file before importing it. */
function requestedScreenFiles(): readonly string[] {
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]');
  return Array.from(links, (link) => link.href);
}

/** Waits for the whole file, not just its headers: reloading mid-download would cancel it. */
async function refetch(file: string, signal: AbortSignal): Promise<void> {
  const response = await fetch(file, { signal });
  await response.arrayBuffer();
}

/**
 * Reloads the page so that a screen which failed to load gets a real second chance.
 *
 * Safari remembers a screen file that failed, for example when the signal dropped, and reuses that failure even after
 * a reload. Fetching the files first replaces the remembered failure. A file that is still missing or unreachable
 * changes nothing: the page reloads either way.
 */
export async function reloadApp(reload: () => void = () => { window.location.reload(); }): Promise<void> {
  const signal = AbortSignal.timeout(refetchTimeoutMs);
  await Promise.allSettled(requestedScreenFiles().map((file) => refetch(file, signal)));
  reload();
}
