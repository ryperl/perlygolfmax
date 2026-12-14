import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fictionalRoundScores, gameResult, withGameResults } from '../../client/scoring.test-support';
import { templateGameSettings } from '../../contracts/game-templates';
import type { SavedGameTemplate } from '../../domain/game-templates';
import type { RoundScores } from '../../domain/scoring';
import { stablefordPoints } from '../../domain/stableford';
import { RoundGamesPanel } from './index';
import type { RoundGamesPanelProps } from './index';
import type { GameTemplateLibrary } from './template-library';

const stamp = '2026-12-13T12:00:00.000Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A library that answers from memory and records each template it creates. */
function fakeLibrary(initial: readonly SavedGameTemplate[] = []) {
  let templates = [...initial];
  const listeners = new Set<() => void>();
  return {
    load: vi.fn<GameTemplateLibrary['load']>(() => Promise.resolve(templates)),
    create: vi.fn<GameTemplateLibrary['create']>((input) => {
      const created: SavedGameTemplate = { id: id(templates.length + 1), ...input, createdAt: stamp, updatedAt: stamp,
        etag: id(100 + templates.length) };
      templates = [...templates, created];
      for (const listener of listeners) listener();
      return Promise.resolve(created);
    }),
    replace: vi.fn<GameTemplateLibrary['replace']>(),
    remove: vi.fn<GameTemplateLibrary['remove']>(),
    subscribe: vi.fn<GameTemplateLibrary['subscribe']>((onChange) => {
      listeners.add(onChange);
      return () => { listeners.delete(onChange); };
    }),
    refresh: vi.fn<GameTemplateLibrary['refresh']>(),
  } satisfies GameTemplateLibrary;
}

function setup(library: GameTemplateLibrary, round: RoundScores = fictionalRoundScores, initialAdd = true,
  onDirtyChange = vi.fn<RoundGamesPanelProps['onDirtyChange']>()) {
  const onSave = vi.fn<RoundGamesPanelProps['onSave']>().mockImplementation(
    (games, etag, requestId) => Promise.resolve(gameResult(games, etag, requestId, round)));
  render(<RoundGamesPanel round={round} busy={false} onSave={onSave} onRefresh={vi.fn()} onDirtyChange={onDirtyChange}
    initialAdd={initialAdd} templateLibrary={library} />);
  return onSave;
}

function saveNewGame(name: string) {
  fireEvent.change(screen.getByLabelText('Game name'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
}

describe('offering a template after a new game is saved', () => {
  it('opens the template form named after the game, saves it, and closes on Not now', async () => {
    const library = fakeLibrary();
    setup(library);
    saveNewGame('Fictional Saturday Stableford');
    const offer = await screen.findByRole('region', { name: 'Save this setup as a template?' });
    expect(within(offer).getByLabelText('Template name')).toHaveValue('Fictional Saturday Stableford');
    await waitFor(() => { expect(within(offer).getByRole('button', { name: 'Save template' })).toBeEnabled(); });
    fireEvent.click(within(offer).getByRole('button', { name: 'Save template' }));
    expect(await screen.findByText(/^Saved Fictional Saturday Stableford to your templates\./)).toBeVisible();
    expect(library.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Fictional Saturday Stableford' }),
      expect.any(String), expect.any(AbortSignal));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('region', { name: 'Template saved' })).not.toBeInTheDocument();
  });

  it('closes on Not now without saving', async () => {
    const library = fakeLibrary();
    setup(library);
    saveNewGame('Fictional skipped template');
    const offer = await screen.findByRole('region', { name: 'Save this setup as a template?' });
    fireEvent.click(within(offer).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: 'Save this setup as a template?' })).not.toBeInTheDocument();
    expect(library.create).not.toHaveBeenCalled();
  });

  it('offers nothing when a saved template already holds these settings', async () => {
    const library = fakeLibrary();
    const onSave = setup(library);
    saveNewGame('Fictional first save');
    const offer = await screen.findByRole('region', { name: 'Save this setup as a template?' });
    const game = onSave.mock.calls[0]?.[0][0];
    const settings = game ? templateGameSettings(game) : null;
    if (!settings) throw new Error('Missing fictional settings.');
    expect(offer).toBeInTheDocument();
    const known = fakeLibrary([{ id: id(9), name: 'Fictional known', usableInQuickRounds: false,
      content: { kind: 'game', game: settings }, createdAt: stamp, updatedAt: stamp, etag: id(99) }]);
    document.body.innerHTML = '';
    setup(known);
    saveNewGame('Fictional first save');
    await screen.findByText('Game settings saved.');
    await waitFor(() => { expect(known.load).toHaveBeenCalled(); });
    expect(screen.queryByRole('region', { name: 'Save this setup as a template?' })).not.toBeInTheDocument();
  });

  it('offers nothing after an existing game is edited', async () => {
    const library = fakeLibrary();
    const original = { id: id(701), name: 'Fictional original game', preset: 'standard' as const, basis: 'gross' as const,
      handicapAllowancePercent: 95, points: stablefordPoints('standard') };
    const round = withGameResults(fictionalRoundScores, [original], 'fictional-base');
    setup(library, round, false);
    fireEvent.click(screen.getByRole('button', { name: /^Edit Fictional original game/ }));
    saveNewGame('Fictional renamed game');
    await screen.findByText('Game settings saved.');
    expect(screen.queryByRole('region', { name: 'Save this setup as a template?' })).not.toBeInTheDocument();
  });

  it('shows a failed template read with a retry, and saves once it loads', async () => {
    const library = fakeLibrary();
    // The game form reads the list too, so every read fails until the outage ends.
    library.load.mockRejectedValue(new Error('Fictional outage'));
    setup(library);
    saveNewGame('Fictional retried template');
    const offer = await screen.findByRole('region', { name: 'Save this setup as a template?' });
    // End the outage only once the failure shows: switching sooner lets a later read succeed first on a slow runner.
    const retry = await within(offer).findByRole('button', { name: 'Retry loading templates' });
    library.load.mockResolvedValue([]);
    fireEvent.click(retry);
    await waitFor(() => { expect(within(offer).getByRole('button', { name: 'Save template' })).toBeEnabled(); });
  });

  it('keeps the card and blocks other editors while the template save is pending', async () => {
    const library = fakeLibrary();
    let finish: (() => void) | undefined;
    library.create.mockImplementationOnce((input) => new Promise((resolve) => {
      finish = () => { resolve({ id: id(50), ...input, createdAt: stamp, updatedAt: stamp, etag: id(150) }); };
    }));
    const onDirtyChange = vi.fn<RoundGamesPanelProps['onDirtyChange']>();
    setup(library, fictionalRoundScores, true, onDirtyChange);
    saveNewGame('Fictional slow template');
    const offer = await screen.findByRole('region', { name: 'Save this setup as a template?' });
    await waitFor(() => { expect(within(offer).getByRole('button', { name: 'Save template' })).toBeEnabled(); });
    fireEvent.click(within(offer).getByRole('button', { name: 'Save template' }));
    expect(within(offer).getByRole('button', { name: 'Not now' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add game' })).toBeDisabled();
    // The workspace keeps Refresh blocked while the write is out, as it does for an open editor.
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    finish?.();
    expect(await screen.findByText(/^Saved Fictional slow template to your templates\./)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add game' })).toBeEnabled();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('starts a long game name within the template name limit, so it can be saved', async () => {
    setup(fakeLibrary());
    saveNewGame(`Fictional ${'very '.repeat(14)}long game`); // 89 characters: a valid game name
    const offer = await screen.findByRole('region', { name: 'Save this setup as a template?' });
    const name = within(offer).getByLabelText<HTMLInputElement>('Template name');
    expect(name.value.length).toBeLessThanOrEqual(60);
    await waitFor(() => { expect(within(offer).getByRole('button', { name: 'Save template' })).toBeEnabled(); });
  });
});
