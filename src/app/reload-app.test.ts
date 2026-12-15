// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadApp } from './reload-app';

function addScreenFile(path: string) {
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  link.href = path;
  document.head.append(link);
}

describe('reloading after a failed screen', () => {
  beforeEach(() => { document.head.innerHTML = ''; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('fetches the requested screen files before it reloads', async () => {
    const steps: string[] = [];
    vi.stubGlobal('fetch', vi.fn((file: string) => {
      steps.push(new URL(file).pathname);
      return Promise.resolve(new Response());
    }));
    addScreenFile('/assets/rounds.js');
    addScreenFile('/assets/shared.js');
    await reloadApp(() => { steps.push('reload'); });
    expect(steps).toEqual(['/assets/rounds.js', '/assets/shared.js', 'reload']);
  });

  it('waits for a slow file to finish downloading before it reloads', async () => {
    let finishDownload: () => void = () => undefined;
    const body = new ReadableStream({
      start(controller) { finishDownload = () => { controller.close(); }; },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
    addScreenFile('/assets/rounds.js');
    const reload = vi.fn();
    const reloading = reloadApp(reload);
    // A full task turn settles the headers, so only the unfinished body can be holding the reload back.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reload).not.toHaveBeenCalled();
    finishDownload();
    await reloading;
    expect(reload).toHaveBeenCalledOnce();
  });

  it('still reloads when a file cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')));
    addScreenFile('/assets/rounds.js');
    const reload = vi.fn();
    await reloadApp(reload);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads at once when no screen file was requested', async () => {
    const fetchFile = vi.fn();
    vi.stubGlobal('fetch', fetchFile);
    const reload = vi.fn();
    await reloadApp(reload);
    expect(fetchFile).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
  });
});
