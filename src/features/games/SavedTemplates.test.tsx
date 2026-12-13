import { render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { GameTemplateInput, SavedGameTemplate } from '../../domain/game-templates';
import { setupUser } from '../../test/user-event';
import { GameSettings } from './GameSettings';
import { newGameDraft } from './game-draft';
import type { GameDraft } from './game-draft';
import type { GameTemplateLibrary } from './template-library';

const stamp = '2026-12-13T12:00:00.000Z';
const templateId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function saved(n: number, input: GameTemplateInput): SavedGameTemplate {
  return { id: templateId(n), ...input, createdAt: stamp, updatedAt: stamp, etag: templateId(100 + n) };
}

const netSkins = saved(1, {
  name: 'Fictional Club Skins', usableInQuickRounds: false,
  content: { kind: 'game', game: { kind: 'skins', version: 1, basis: 'net', carryovers: false,
    handicapRule: 'full-course-v1' } },
});
const nines = saved(2, {
  name: 'Fictional Nines', usableInQuickRounds: false,
  content: { kind: 'game', game: { kind: 'nines', version: 1, basis: 'gross', stakeMinor: 100 } },
});

/** A library that answers from memory, recording each write. */
function fakeLibrary(initial: readonly SavedGameTemplate[] = [netSkins, nines]) {
  let templates = [...initial];
  let next = 10;
  const library = {
    load: vi.fn<GameTemplateLibrary['load']>(() => Promise.resolve(templates)),
    create: vi.fn<GameTemplateLibrary['create']>((input) => {
      const created = saved(next++, input);
      templates = [...templates, created];
      return Promise.resolve(created);
    }),
    replace: vi.fn<GameTemplateLibrary['replace']>((template, input) => {
      const replaced = { ...template, ...input, etag: templateId(next++) };
      templates = templates.map((entry) => entry.id === template.id ? replaced : entry);
      return Promise.resolve(replaced);
    }),
    remove: vi.fn<GameTemplateLibrary['remove']>((template) => {
      templates = templates.filter((entry) => entry.id !== template.id);
      return Promise.resolve();
    }),
  } satisfies GameTemplateLibrary;
  return library;
}

function Harness({ library, onSave = vi.fn(), initial = newGameDraft() }: {
  readonly library: GameTemplateLibrary | undefined;
  readonly onSave?: () => void;
  readonly initial?: GameDraft;
}) {
  const [draft, setDraft] = useState(initial);
  return <GameSettings draft={draft} onChange={setDraft} onSave={onSave} onCancel={vi.fn()} templateLibrary={library}
    disabled={false} saveDisabled={false} cancelDisabled={false} retry={false} gameHandicapsSupported
    supportedGameKinds={['stableford', 'skins', 'ball-drop']} />;
}

describe('saved game templates in the game form', () => {
  it('lists your templates above the built-ins and fills the form from one, keeping its name', async () => {
    const user = setupUser();
    const library = fakeLibrary();
    render(<Harness library={library} />);
    const yours = await screen.findByRole('list', { name: 'Your templates' });
    const picker = screen.getByRole('region', { name: 'Start from a template' });
    const lists = within(picker).getAllByRole('list');
    expect(lists[0]).toBe(yours);
    // Nines isn't offered in this round, so its template stays visible but can't be picked.
    expect(within(yours).getByRole('button', { name: /Fictional Nines/ })).toBeDisabled();
    await user.click(within(yours).getByRole('button', { name: /Fictional Club Skins/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('skins');
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional Club Skins');
    expect(library.load).toHaveBeenCalledOnce();
  });

  it('reads nothing and shows no account controls without a library', () => {
    render(<Harness library={undefined} />);
    expect(screen.queryByRole('list', { name: 'Your templates' })).toBeNull();
    expect(screen.queryByText('Save as template')).toBeNull();
  });

  it('keeps built-in templates working when your templates fail to load, and retries on request', async () => {
    const user = setupUser();
    const library = fakeLibrary();
    library.load.mockRejectedValueOnce(new Error('Fictional outage'));
    render(<Harness library={library} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Fictional outage');
    expect(screen.getByRole('button', { name: /^Net Skins/ })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Retry loading templates' }));
    expect(await screen.findByRole('list', { name: 'Your templates' })).toBeVisible();
  });

  it('saves the settings as a template with Enter, without saving the game or its round-bound fields', async () => {
    const user = setupUser();
    const library = fakeLibrary([]);
    const onSave = vi.fn();
    render(<Harness library={library} onSave={onSave} />);
    await user.click(screen.getByText('Save as template'));
    const name = await screen.findByLabelText('Template name');
    await user.clear(name);
    await user.type(name, 'Fictional Weekly{Enter}');
    expect(await screen.findByText('Saved Fictional Weekly to your templates.')).toBeVisible();
    expect(onSave).not.toHaveBeenCalled();
    const [input] = library.create.mock.calls[0] ?? [];
    expect(input).toMatchObject({ name: 'Fictional Weekly', usableInQuickRounds: false,
      content: { kind: 'game', game: { basis: 'gross', handicapAllowancePercent: 95 } } });
    expect(input?.content.kind === 'game' && 'id' in input.content.game).toBe(false);
    expect(within(screen.getByRole('list', { name: 'Your templates' }))
      .getByRole('button', { name: /Fictional Weekly/ })).toBeVisible();
  });

  it('shows a failed save and retries it with the same request ID', async () => {
    const user = setupUser();
    const library = fakeLibrary([]);
    library.create.mockRejectedValueOnce(new Error('You already have a template with this name. Choose another name.'));
    render(<Harness library={library} />);
    await user.click(screen.getByText('Save as template'));
    await user.click(await screen.findByRole('button', { name: 'Save template' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already have a template');
    await user.click(screen.getByRole('button', { name: 'Save template' }));
    await screen.findByText(/to your templates\./);
    const [first, second] = library.create.mock.calls;
    expect(second?.[1]).toBe(first?.[1]);
  });

  it('renames and deletes a template only after confirmation', async () => {
    const user = setupUser();
    const library = fakeLibrary();
    render(<Harness library={library} />);
    await user.click(await screen.findByText('Manage your templates'));
    await user.click(screen.getByRole('button', { name: 'Rename Fictional Club Skins' }));
    const name = screen.getByLabelText('New name for Fictional Club Skins');
    await user.clear(name);
    await user.type(name, 'Fictional Sunday Skins{Enter}');
    expect(await screen.findByText('Renamed to Fictional Sunday Skins.')).toBeVisible();
    expect(library.replace).toHaveBeenCalledWith(netSkins, expect.objectContaining({ name: 'Fictional Sunday Skins' }),
      expect.any(String), expect.any(AbortSignal));
    await user.click(screen.getByRole('button', { name: 'Delete Fictional Nines' }));
    expect(library.remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    await user.click(screen.getByRole('button', { name: 'Delete Fictional Nines' }));
    await user.click(screen.getByRole('button', { name: 'Delete template' }));
    expect(await screen.findByText('Deleted Fictional Nines.')).toBeVisible();
    expect(library.remove).toHaveBeenCalledOnce();
  });
});
