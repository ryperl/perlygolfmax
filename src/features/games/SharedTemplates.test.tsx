import { render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { QuickRoundGameTemplate, SavedGameTemplate } from '../../domain/game-templates';
import { setupUser } from '../../test/user-event';
import { fictionalRoundScores } from '../../client/scoring.test-support';
import { GameSettings } from './GameSettings';
import { RoundGamesPanel } from './RoundGamesPanel';
import { newGameDraft } from './game-draft';
import type { GameTemplateLibrary } from './template-library';
import type { LoadTemplates } from './use-saved-templates';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sharedSkins: QuickRoundGameTemplate = {
  id: id(1), name: 'Fictional Shared Skins',
  content: { kind: 'game', game: { kind: 'skins', version: 1, basis: 'net', carryovers: false,
    handicapRule: 'full-course-v1' } },
};
const savedSkins: SavedGameTemplate = {
  ...sharedSkins, usableInQuickRounds: false, createdAt: '2026-12-13T12:00:00.000Z',
  updatedAt: '2026-12-13T12:00:00.000Z', etag: id(101),
};

function Harness(props: { readonly library?: GameTemplateLibrary; readonly shared?: LoadTemplates<QuickRoundGameTemplate> }) {
  const [draft, setDraft] = useState(newGameDraft());
  return <GameSettings draft={draft} onChange={setDraft} onSave={vi.fn()} onCancel={vi.fn()}
    templateLibrary={props.library} sharedTemplates={props.shared}
    disabled={false} saveDisabled={false} cancelDisabled={false} retry={false} gameHandicapsSupported
    supportedGameKinds={['stableford', 'skins']} />;
}

function library(templates: readonly SavedGameTemplate[]) {
  return {
    load: vi.fn<GameTemplateLibrary['load']>(() => Promise.resolve(templates)),
    create: vi.fn<GameTemplateLibrary['create']>((input) => Promise.resolve({ ...savedSkins, ...input, id: id(9) })),
    replace: vi.fn<GameTemplateLibrary['replace']>((template, input) =>
      Promise.resolve({ ...template, ...input, etag: id(102) })),
    remove: vi.fn<GameTemplateLibrary['remove']>(() => Promise.resolve()),
    subscribe: vi.fn<GameTemplateLibrary['subscribe']>(() => () => undefined),
    refresh: vi.fn<GameTemplateLibrary['refresh']>(),
  } satisfies GameTemplateLibrary;
}

describe('templates shared with Quick rounds', () => {
  it('offers shared templates in a Quick round, read once, with no account controls', async () => {
    const user = setupUser();
    const shared = vi.fn<LoadTemplates<QuickRoundGameTemplate>>(() => Promise.resolve([sharedSkins]));
    render(<Harness shared={shared} />);
    const list = await screen.findByRole('list', { name: 'Shared templates' });
    await user.click(within(list).getByRole('button', { name: /Fictional Shared Skins/ }));
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional Shared Skins');
    expect(screen.queryByText('Save as template')).toBeNull();
    expect(shared).toHaveBeenCalledOnce();
  });

  it('saves a new template offered in Quick rounds only when the organizer ticks it', async () => {
    const user = setupUser();
    const templates = library([]);
    render(<Harness library={templates} />);
    await user.click(screen.getByText('Save as template'));
    await user.click(await screen.findByRole('checkbox', { name: 'Offer in Quick rounds' }));
    await user.click(screen.getByRole('button', { name: 'Save template' }));
    await screen.findByText(/to your templates\./);
    expect(templates.create.mock.calls[0]?.[0]).toMatchObject({ usableInQuickRounds: true });
  });

  it('turns Quick round sharing on and off from Manage, keeping the template', async () => {
    const user = setupUser();
    const templates = library([savedSkins]);
    render(<Harness library={templates} />);
    await user.click(await screen.findByText('Manage your templates'));
    const toggle = screen.getByRole('button', { name: 'Offer Fictional Shared Skins in Quick rounds' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(await screen.findByText('Fictional Shared Skins is offered in Quick rounds.')).toBeVisible();
    expect(templates.replace).toHaveBeenCalledWith(savedSkins, expect.objectContaining({ usableInQuickRounds: true }),
      expect.any(String), expect.any(AbortSignal));
    expect(screen.getByRole('button', { name: 'Offer Fictional Shared Skins in Quick rounds' }))
      .toHaveAttribute('aria-pressed', 'true');
    expect(templates.remove).not.toHaveBeenCalled();
  });
});

describe('Quick round panel', () => {
  it('reads shared templates only for a round that advertises them', async () => {
    const shared = vi.fn<LoadTemplates<QuickRoundGameTemplate>>(() => Promise.resolve([sharedSkins]));
    const props = { busy: false, initialAdd: true, onDirtyChange: vi.fn(), onSave: vi.fn(() => Promise.resolve(null)),
      onRefresh: vi.fn(() => Promise.resolve(null)), sharedTemplates: shared };
    const view = render(<RoundGamesPanel round={fictionalRoundScores} {...props} />);
    expect(screen.queryByRole('list', { name: 'Shared templates' })).toBeNull();
    expect(shared).not.toHaveBeenCalled();
    view.rerender(<RoundGamesPanel round={{ ...fictionalRoundScores, quickRoundGameTemplates: true }} {...props} />);
    expect(await screen.findByRole('list', { name: 'Shared templates' })).toBeVisible();
    expect(shared).toHaveBeenCalledOnce();
  });
});

describe('Quick round badge', () => {
  it('never says a specials list is offered in Quick rounds, which offer whole games only', async () => {
    const user = setupUser();
    const birdies: SavedGameTemplate = { ...savedSkins, id: id(2), name: 'Fictional Birdies', usableInQuickRounds: true,
      content: { kind: 'specials', specials: [{ kind: 'birdie', units: 2 }] } };
    const shared = { ...savedSkins, usableInQuickRounds: true };
    render(<Harness library={library([shared, birdies])} />);
    await user.click(await screen.findByText('Manage your templates'));
    const manage = screen.getByRole('list', { name: 'Your saved templates' });
    const rows = within(manage).getAllByRole('listitem');
    const birdiesRow = rows.find((row) => row.textContent.includes('Fictional Birdies'));
    const skinsRow = rows.find((row) => row.textContent.includes('Fictional Shared Skins'));
    expect(birdiesRow).not.toHaveTextContent('Offered in Quick rounds');
    expect(skinsRow).toHaveTextContent('Offered in Quick rounds');
  });
});
