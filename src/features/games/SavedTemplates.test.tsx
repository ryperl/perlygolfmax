import { act, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { GameTemplateInput, SavedGameTemplate } from '../../domain/game-templates';
import { setupUser } from '../../test/user-event';
import { GameSettings } from './GameSettings';
import { EventChangedError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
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

/**
 * A library that answers from memory, recording each write. Like the app's cache, it tells every subscribed
 * form about a write or a refresh; `changeElsewhere` stands for another device's write, which tells no one.
 */
function fakeLibrary(initial: readonly SavedGameTemplate[] = [netSkins, nines]) {
  let templates = [...initial];
  let next = 10;
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };
  const library = {
    load: vi.fn<GameTemplateLibrary['load']>(() => Promise.resolve(templates)),
    create: vi.fn<GameTemplateLibrary['create']>((input) => {
      const created = saved(next++, input);
      templates = [...templates, created];
      notify();
      return Promise.resolve(created);
    }),
    replace: vi.fn<GameTemplateLibrary['replace']>((template, input) => {
      // Like the server, a write against an older revision is a conflict.
      const stored = templates.find((entry) => entry.id === template.id);
      if (stored?.etag !== template.etag) return Promise.reject(new EventChangedError('Fictional conflict'));
      const replaced = { ...template, ...input, etag: templateId(next++) };
      templates = templates.map((entry) => entry.id === template.id ? replaced : entry);
      notify();
      return Promise.resolve(replaced);
    }),
    remove: vi.fn<GameTemplateLibrary['remove']>((template) => {
      templates = templates.filter((entry) => entry.id !== template.id);
      notify();
      return Promise.resolve();
    }),
    subscribe: vi.fn<GameTemplateLibrary['subscribe']>((onChange) => {
      listeners.add(onChange);
      return () => { listeners.delete(onChange); };
    }),
    refresh: vi.fn<GameTemplateLibrary['refresh']>(notify),
  } satisfies GameTemplateLibrary;
  function changeElsewhere(template: SavedGameTemplate) {
    templates = templates.map((entry) => entry.id === template.id ? template : entry);
  }
  return { library, changeElsewhere };
}

function Harness({ library, onSave = vi.fn(), initial = newGameDraft(), existing = false }: {
  readonly library: GameTemplateLibrary | undefined;
  readonly existing?: boolean;
  readonly onSave?: () => void;
  readonly initial?: GameDraft;
}) {
  const [draft, setDraft] = useState(initial);
  return <GameSettings draft={draft} onChange={setDraft} onSave={onSave} onCancel={vi.fn()} templateLibrary={library} existing={existing}
    disabled={false} saveDisabled={false} cancelDisabled={false} retry={false} gameHandicapsSupported
    supportedGameKinds={['stableford', 'skins', 'ball-drop']} />;
}

describe('saved game templates in the game form', () => {
  it('lists your templates above the built-ins and fills the form from one, keeping its name', async () => {
    const user = setupUser();
    const { library } = fakeLibrary();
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
    const { library } = fakeLibrary();
    library.load.mockRejectedValueOnce(new Error('Fictional outage'));
    render(<Harness library={library} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Fictional outage');
    expect(screen.getByRole('button', { name: /^Net Skins/ })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Retry loading templates' }));
    expect(await screen.findByRole('list', { name: 'Your templates' })).toBeVisible();
  });

  it('saves the settings as a template with Enter, without saving the game or its round-bound fields', async () => {
    const user = setupUser();
    const { library } = fakeLibrary([]);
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
    const { library } = fakeLibrary([]);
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
    const { library } = fakeLibrary();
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

  it('shows a rename from one open game form in the others', async () => {
    const user = setupUser();
    const { library } = fakeLibrary();
    render(<><section aria-label="First form"><Harness library={library} /></section>
      <section aria-label="Second form"><Harness library={library} /></section></>);
    const first = screen.getByRole('region', { name: 'First form' });
    const second = screen.getByRole('region', { name: 'Second form' });
    await user.click(await within(first).findByText('Manage your templates'));
    await user.click(within(first).getByRole('button', { name: 'Rename Fictional Club Skins' }));
    await user.type(within(first).getByLabelText('New name for Fictional Club Skins'), ' 2{Enter}');
    const yours = within(second).getByRole('list', { name: 'Your templates' });
    expect(await within(yours).findByRole('button', { name: /Fictional Club Skins 2/ })).toBeVisible();
  });

  it('offers a refresh when a template changed elsewhere, keeping the typed name for the retry', async () => {
    const user = setupUser();
    const { library, changeElsewhere } = fakeLibrary();
    const newer = { ...netSkins, etag: templateId(150) };
    changeElsewhere(newer);
    library.replace.mockRejectedValueOnce(new EventChangedError('Fictional conflict'));
    render(<Harness library={library} />);
    await user.click(await screen.findByText('Manage your templates'));
    await user.click(screen.getByRole('button', { name: 'Rename Fictional Club Skins' }));
    await user.type(screen.getByLabelText('New name for Fictional Club Skins'), ' 2{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('changed or deleted on another device');
    await user.click(screen.getByRole('button', { name: 'Refresh templates' }));
    // The fake has no shared cache, so the list and the refreshed rename each read it.
    expect(library.load.mock.calls.length).toBeGreaterThan(1);
    expect(screen.getByLabelText('New name for Fictional Club Skins')).toHaveValue('Fictional Club Skins 2');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByText('Renamed to Fictional Club Skins 2.')).toBeVisible();
    expect(library.replace).toHaveBeenLastCalledWith(newer, expect.objectContaining({ name: 'Fictional Club Skins 2' }),
      expect.any(String), expect.any(AbortSignal));
  });

  it('reports a conflict instead of overwriting a rename another open form saved first', async () => {
    const user = setupUser();
    const { library } = fakeLibrary();
    render(<><section aria-label="First form"><Harness library={library} /></section>
      <section aria-label="Second form"><Harness library={library} /></section></>);
    const first = screen.getByRole('region', { name: 'First form' });
    const second = screen.getByRole('region', { name: 'Second form' });
    // Both forms start renaming the same template; the first saves, then the second tries.
    for (const form of [first, second]) {
      await user.click(await within(form).findByText('Manage your templates'));
      await user.click(within(form).getByRole('button', { name: 'Rename Fictional Club Skins' }));
    }
    await user.type(within(first).getByLabelText('New name for Fictional Club Skins'), ' A{Enter}');
    await within(first).findByText('Renamed to Fictional Club Skins A.');
    await user.type(within(second).getByLabelText('New name for Fictional Club Skins'), ' B{Enter}');
    expect(await within(second).findByRole('alert')).toHaveTextContent('changed or deleted on another device');
    expect(within(second).getByRole('button', { name: 'Refresh templates' })).toBeVisible();
    expect(library.replace).toHaveBeenCalledTimes(2);
    expect(library.replace.mock.calls[1]?.[0]).toBe(netSkins);
  });

  it('offers a refresh when the template was deleted elsewhere', async () => {
    const user = setupUser();
    const { library } = fakeLibrary();
    library.remove.mockRejectedValueOnce(new PrivateRequestError(404, 'Fictional missing template'));
    render(<Harness library={library} />);
    await user.click(await screen.findByText('Manage your templates'));
    await user.click(screen.getByRole('button', { name: 'Delete Fictional Nines' }));
    await user.click(screen.getByRole('button', { name: 'Delete template' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('changed or deleted on another device');
    await user.click(screen.getByRole('button', { name: 'Refresh templates' }));
    expect(library.refresh).toHaveBeenCalledOnce();
  });

  it('shows a failed read with its retry when editing an existing game', async () => {
    const user = setupUser();
    const { library } = fakeLibrary();
    library.load.mockRejectedValueOnce(new Error('Fictional outage'));
    render(<Harness library={library} existing />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Fictional outage');
    await user.click(screen.getByRole('button', { name: 'Retry loading templates' }));
    expect(await screen.findByText('Manage your templates')).toBeVisible();
  });

  it('after a refresh, keeps the refreshed revision rather than following later changes', async () => {
    const user = setupUser();
    const { library, changeElsewhere } = fakeLibrary();
    const newer = { ...netSkins, etag: templateId(150) };
    render(<Harness library={library} />);
    await user.click(await screen.findByText('Manage your templates'));
    await user.click(screen.getByRole('button', { name: 'Rename Fictional Club Skins' }));
    // Another device changes the template while this rename is being typed.
    changeElsewhere(newer);
    await user.type(screen.getByLabelText('New name for Fictional Club Skins'), ' 2{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Refresh templates' }));
    await waitFor(() => { expect(library.load.mock.calls.length).toBeGreaterThan(1); });
    // Another open form then saves a rename of its own, which this form's list hears about.
    const input = { name: 'Fictional Other Skins', content: newer.content, usableInQuickRounds: false };
    await act(async () => { await library.replace(newer, input, templateId(160), new AbortController().signal); });
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('changed or deleted on another device');
    expect(library.replace).toHaveBeenLastCalledWith(newer, expect.objectContaining({ name: 'Fictional Club Skins 2' }),
      expect.any(String), expect.any(AbortSignal));
  });
});
