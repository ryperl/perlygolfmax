import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearFirstEventsPage, firstEventsPageUrl, prefetchFirstEventsPage, prefetchingSend } from './first-events-page';

const apiUrl = 'https://fictional.example.test/api';
const directoryUrl = firstEventsPageUrl(apiUrl);

function launchResponse() {
  return new Response(JSON.stringify({ events: [] }), { status: 200 });
}

afterEach(() => { clearFirstEventsPage(); });

describe('first events page prefetch', () => {
  it('answers the first directory read from the launch request without a second network call', async () => {
    const network = vi.fn(() => Promise.resolve(launchResponse()));
    prefetchFirstEventsPage(apiUrl, network);
    const send = prefetchingSend(network);
    const response = await send(directoryUrl, { signal: new AbortController().signal });
    expect(await response.json()).toEqual({ events: [] });
    expect(network).toHaveBeenCalledTimes(1);
    expect(network).toHaveBeenCalledWith(directoryUrl, expect.objectContaining({ cache: 'no-store', credentials: 'omit' }));
  });

  it('hands the prefetch out once, so Refresh and later pages always reach the network', async () => {
    const network = vi.fn(() => Promise.resolve(launchResponse()));
    prefetchFirstEventsPage(apiUrl, network);
    const send = prefetchingSend(network);
    await send(directoryUrl);
    await send(directoryUrl);
    await send(`${directoryUrl}?continuationToken=abc`);
    expect(network).toHaveBeenCalledTimes(3);
  });

  it('ignores a prefetch older than thirty seconds and reads the directory again', async () => {
    const network = vi.fn(() => Promise.resolve(launchResponse()));
    let clock = 1_000;
    prefetchFirstEventsPage(apiUrl, network, () => clock);
    clock += 30_001;
    await prefetchingSend(network, () => clock)(directoryUrl);
    expect(network).toHaveBeenCalledTimes(2);
  });

  it('keeps the prefetch for the next caller when the first caller aborts before it arrives', async () => {
    let arrive: (response: Response) => void = () => undefined;
    const network = vi.fn(() => new Promise<Response>((resolve) => { arrive = resolve; }));
    prefetchFirstEventsPage(apiUrl, network);
    const send = prefetchingSend(network);
    const first = new AbortController();
    const abandoned = send(directoryUrl, { signal: first.signal });
    first.abort();
    await expect(abandoned).rejects.toThrow();
    const second = send(directoryUrl, { signal: new AbortController().signal });
    arrive(launchResponse());
    expect((await second).status).toBe(200);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('passes a failed launch request to the page as the same connection error', async () => {
    const network = vi.fn(() => Promise.reject(new TypeError('Fictional offline')));
    prefetchFirstEventsPage(apiUrl, network);
    await expect(prefetchingSend(network)(directoryUrl)).rejects.toThrow(TypeError);
  });

  it('starts only one launch request and sends other addresses straight through', async () => {
    const network = vi.fn(() => Promise.resolve(launchResponse()));
    prefetchFirstEventsPage(apiUrl, network);
    prefetchFirstEventsPage(apiUrl, network);
    await prefetchingSend(network)(`${apiUrl}/public/events/fictional/workspace`);
    expect(network).toHaveBeenCalledTimes(2);
  });
});
