import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupUser } from '../../test/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EventChangedError } from '../../client/events';
import { fakeCatalog, fictionalId, fictionalPlayers } from '../../client/catalog.test-support';
import { PlayersCatalog } from './PlayersCatalog';
import type { PlayerCatalogPage, PlayerIndexHistory, PlayerProfile } from '../../domain/catalog';

const player = fictionalPlayers[0];
if (!player) throw new Error('Missing fictional player.');
const observation = {
  id: fictionalId(200), value: '+1.2', effectiveDate: '2026-01-02', source: 'Fictional self-report',
  recordedAt: '2026-01-03T00:00:00Z', recordedBy: { tenantId: fictionalId(201), objectId: fictionalId(202) },
  previousObservationId: null,
};

describe('manager player catalog', () => {
  it('orders the complete directory and search results by last name across page boundaries', async () => {
    const client = fakeCatalog();
    const players = ['Amy Zulu', 'Chris Baker', 'Zoe Adams'].map((displayName, index) => ({
      ...player, id: fictionalId(index + 1), displayName,
    }));
    vi.mocked(client.players).mockResolvedValueOnce({ players: players.slice(0, 2), continuationToken: 'next' })
      .mockResolvedValueOnce({ players: players.slice(2) });
    render(<PlayersCatalog client={client} />);
    await screen.findByText('3 of 3 players');
    const names = () => within(screen.getByRole('list', { name: 'Saved players' })).getAllByRole('heading').map((heading) => heading.textContent);
    expect(names()).toEqual(['Zoe Adams', 'Chris Baker', 'Amy Zulu']);
    await setupUser().type(screen.getByRole('searchbox', { name: 'Search players' }), 'a');
    expect(names()).toEqual(['Zoe Adams', 'Chris Baker', 'Amy Zulu']);
  });
  it('resumes incomplete pages before enabling whole-catalog search or creation', async () => {
    const client = fakeCatalog();
    vi.mocked(client.players).mockResolvedValueOnce({ players: fictionalPlayers.slice(0, 2), continuationToken: 'next' })
      .mockRejectedValueOnce(new Error('Player catalog limited.')).mockResolvedValueOnce({ players: fictionalPlayers.slice(2) });
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Player catalog limited');
    await user.type(screen.getByRole('searchbox', { name: 'Search players' }), 'Player 4');
    expect(screen.queryByText('No players match your search.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add player' }));
    expect(screen.getByLabelText('Player display name')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Refresh player catalog' }));
    expect(await screen.findByRole('heading', { name: 'Fictional Player 4' })).toBeVisible();
    expect(screen.getByText('1 of 4 players')).toBeVisible();
    expect(screen.getByLabelText('Player display name')).toBeEnabled();
    expect(vi.mocked(client.players).mock.calls.map((call) => call[1])).toEqual([undefined, 'next', 'next']);
  });
  it('keeps name-first creation drafts across close/search and reveals date/source only for an explicit HI', async () => {
    const client = fakeCatalog();
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(screen.getByRole('button', { name: 'Add player' }));
    await user.type(screen.getByLabelText('Player display name'), 'Fictional draft');
    expect(screen.getByLabelText('Initial index effective date')).not.toBeVisible();
    await user.type(screen.getByLabelText('Initial handicap index (optional)'), '0');
    expect(screen.getByLabelText('Initial index effective date')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Close player creation' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search players' }), 'no match');
    await user.click(screen.getByRole('button', { name: 'Resume player draft' }));
    expect(screen.getByLabelText('Player display name')).toHaveValue('Fictional draft');
    expect(screen.getByLabelText('Initial handicap index (optional)')).toHaveValue('0');
    const date = screen.getByLabelText<HTMLInputElement>('Initial index effective date').value;
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.getByLabelText('Initial index manual source')).toHaveValue('GHIN');
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    expect(client.createPlayer).toHaveBeenCalledWith('Fictional draft', expect.any(String), expect.any(AbortSignal),
      { value: '0', effectiveDate: date, source: 'GHIN' });
  });
  it('preserves profile and handicap drafts across sections and requires an explicit discard before closing', async () => {
    const client = fakeCatalog();
    // Default user-event delays: the assertions below read state that settles a tick after the awaited request.
    const user = userEvent.setup();
    render(<PlayersCatalog client={client} />);
    await user.click(await screen.findByRole('button', { name: `Edit ${player.displayName}` }));
    await user.type(screen.getByLabelText('Saved player name'), ' revised');
    await user.click(screen.getByRole('button', { name: 'Handicap' }));
    await user.type(screen.getByLabelText('Handicap index (explicit + supported)'), '+1.2');
    await user.click(screen.getByRole('button', { name: 'Profile' }));
    expect(screen.getByLabelText('Saved player name')).toHaveValue(`${player.displayName} revised`);
    expect(screen.getByRole('button', { name: 'Edit Fictional Player 2' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Close player editor' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Discard local edits');
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    await user.click(screen.getByRole('button', { name: 'Handicap' }));
    expect(screen.getByLabelText('Handicap index (explicit + supported)')).toHaveValue('+1.2');
    await user.click(screen.getByRole('button', { name: 'Close player editor' }));
    await user.click(screen.getByRole('button', { name: 'Discard changes and close' }));
    expect(screen.getByRole('button', { name: `Edit ${player.displayName}` })).toHaveFocus();
    expect(client.renamePlayer).not.toHaveBeenCalled();
    expect(client.recordIndex).not.toHaveBeenCalled();
  });
  it('clears private editor/create state when the bound catalog client changes', async () => {
    const first = fakeCatalog(), second = fakeCatalog();
    const user = setupUser();
    const view = render(<PlayersCatalog client={first} />);
    await user.click(screen.getByRole('button', { name: 'Add player' }));
    await user.type(screen.getByLabelText('Player display name'), 'Fictional unsaved private draft');
    view.rerender(<PlayersCatalog client={second} />);
    await screen.findByRole('heading', { name: player.displayName });
    expect(screen.queryByDisplayValue('Fictional unsaved private draft')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resume player draft' })).not.toBeInTheDocument();
    expect(first.createPlayer).not.toHaveBeenCalled();
  });
  it('creates an optional initial plus HI atomically, retaining the complete draft and request identity until confirmation', async () => {
    const client = fakeCatalog();
    let finish: ((profile: PlayerProfile) => void) | undefined;
    const saved = new Promise<PlayerProfile>((resolve) => { finish = resolve; });
    vi.mocked(client.createPlayer).mockRejectedValueOnce(new Error('Atomic creation response lost.')).mockReturnValueOnce(saved);
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(screen.getByRole('button', { name: 'Add player' }));
    const name = screen.getByLabelText('Player display name');
    await waitFor(() => { expect(name).toBeEnabled(); });
    await user.type(name, 'Fictional Initial Player');
    await user.type(screen.getByLabelText('Initial handicap index (optional)'), '+1.2');
    await user.clear(screen.getByLabelText('Initial index effective date'));
    await user.type(screen.getByLabelText('Initial index effective date'), '2026-01-02');
    expect(screen.getByLabelText('Initial index manual source')).toHaveValue('GHIN');
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    await screen.findByText('Atomic creation response lost.');
    expect(name).toHaveValue('Fictional Initial Player');
    expect(screen.getByLabelText('Initial handicap index (optional)')).toHaveValue('+1.2');
    expect(screen.getByLabelText('Initial index effective date')).toHaveValue('2026-01-02');
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    expect(name).toBeDisabled();
    const calls = vi.mocked(client.createPlayer).mock.calls;
    expect(calls[0]?.[1]).toBe(calls[1]?.[1]);
    expect(calls[1]?.[3]).toEqual({ value: '+1.2', effectiveDate: '2026-01-02', source: 'GHIN' });
    const requestId = calls[1]?.[1];
    if (!requestId) throw new Error('Missing fictional request ID.');
    await act(async () => {
      finish?.({ ...player, id: requestId, displayName: 'Fictional Initial Player', currentIndex: { ...observation, id: requestId, source: 'GHIN' } });
      await saved;
    });
    await screen.findByText('Player and initial manual handicap observation saved together.');
    expect(name).toHaveValue('');
    expect(screen.getByLabelText('Initial handicap index (optional)')).toHaveValue('');
    expect(screen.getByLabelText<HTMLInputElement>('Initial index effective date').value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(client.recordIndex).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Fictional Initial Player' })).toBeVisible();
  });

  it('requires a date and source only when an initial index is supplied, and keys uncertain retries on the complete payload', async () => {
    const client = fakeCatalog();
    vi.mocked(client.createPlayer).mockRejectedValue(new Error('Create not confirmed.'));
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(screen.getByRole('button', { name: 'Add player' }));
    await waitFor(() => { expect(screen.getByLabelText('Player display name')).toBeEnabled(); });
    await user.type(screen.getByLabelText('Player display name'), 'Fictional Optional Player');
    await user.type(screen.getByLabelText('Initial handicap index (optional)'), '12.3');
    await user.clear(screen.getByLabelText('Initial index effective date'));
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    expect(screen.getByLabelText('Initial index effective date')).toBeInvalid();
    expect(client.createPlayer).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Initial index effective date'), '2026-01-02');
    await user.clear(screen.getByLabelText('Initial index manual source'));
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    expect(client.createPlayer).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Initial index manual source'), 'Fictional manual report');
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    await screen.findByText('Create not confirmed.');
    await user.clear(screen.getByLabelText('Initial handicap index (optional)'));
    await user.type(screen.getByLabelText('Initial handicap index (optional)'), '+2.1');
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    await screen.findByText('Create not confirmed.');
    const calls = vi.mocked(client.createPlayer).mock.calls;
    expect(calls[0]?.[1]).not.toBe(calls[1]?.[1]);
    await user.clear(screen.getByLabelText('Initial handicap index (optional)'));
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    await screen.findByText('Create not confirmed.');
    expect(vi.mocked(client.createPlayer).mock.calls[2]).toHaveLength(3);
    expect(screen.getByLabelText('Player display name')).toHaveValue('Fictional Optional Player');
  });

  it('keeps a nonfirst editor stable while renamed rows re-sort and restores Edit focus on close', async () => {
    const client = fakeCatalog();
    let finish: ((history: PlayerIndexHistory) => void) | undefined;
    const initial = new Promise<PlayerIndexHistory>((resolve) => { finish = resolve; });
    vi.mocked(client.history).mockReturnValueOnce(initial);
    const third = fictionalPlayers[2];
    if (!third) throw new Error('Missing fictional player.');
    vi.mocked(client.renamePlayer).mockResolvedValue({ ...third, displayName: 'Fictional Third Revised', etag: 'player-v2' });
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    const edit = await screen.findByRole('button', { name: `Edit ${third.displayName}` });
    const card = edit.closest('li');
    expect(screen.queryByRole('heading', { name: 'Create a saved player' })).not.toBeInTheDocument();
    if (!card) throw new Error('Missing player row.');
    await user.click(edit);
    const editor = screen.getByRole('region', { name: 'Player editor' });
    const heading = within(editor).getByRole('heading', { name: `Edit saved player: ${third.displayName}` });
    expect(edit).toHaveAttribute('aria-expanded', 'true');
    expect(edit).toHaveAttribute('aria-controls', editor.id);
    expect(heading).not.toHaveFocus();
    expect(within(editor).getByRole('button', { name: 'Close player editor' })).toBeDisabled();
    await act(async () => { finish?.({ observations: [] }); await initial; });
    await waitFor(() => { expect(heading).toHaveFocus(); });
    const name = within(editor).getByLabelText('Saved player name');
    await user.clear(name);
    await user.type(name, 'Fictional Third Revised');
    await user.click(within(editor).getByRole('button', { name: 'Save player name' }));
    await screen.findByText(/Player name saved/);
    expect(heading).not.toHaveFocus();
    expect(screen.getAllByRole('heading', { level: 2 }).map((item) => item.textContent)).toEqual([
      'Fictional Player 1', 'Fictional Player 2', 'Fictional Player 4', 'Fictional Third Revised',
    ]);
    expect(screen.getByRole('region', { name: 'Player editor' })).toBe(editor);
    await user.click(within(editor).getByRole('button', { name: 'Close player editor' }));
    const renamedEdit = screen.getByRole('button', { name: 'Edit Fictional Third Revised' });
    expect(renamedEdit).toHaveFocus();
    expect(renamedEdit).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Player editor' })).not.toBeInTheDocument();
  });
  it('prevents refresh and creation while the initial catalog is pending, then preserves a confirmed newly created player', async () => {
    const client = fakeCatalog();
    let finish: ((page: PlayerCatalogPage) => void) | undefined;
    const initial = new Promise<PlayerCatalogPage>((resolve) => { finish = resolve; });
    vi.mocked(client.players).mockReturnValueOnce(initial);
    const created = { ...player, id: fictionalId(20), displayName: 'Fictional Additional Player' };
    vi.mocked(client.createPlayer).mockResolvedValue(created);
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(screen.getByRole('button', { name: 'Add player' }));
    const name = screen.getByLabelText('Player display name');
    expect(name).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh player catalog' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Refresh player catalog' }));
    await user.type(name, created.displayName);
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    expect(client.players).toHaveBeenCalledTimes(1);
    expect(client.createPlayer).not.toHaveBeenCalled();
    await act(async () => { finish?.({ players: fictionalPlayers }); await initial; });
    expect(name).toBeEnabled();
    await user.type(name, created.displayName);
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    expect(await screen.findByRole('heading', { name: created.displayName })).toBeVisible();
    expect(screen.getByLabelText('Player display name')).toHaveValue('');
    expect(client.createPlayer).toHaveBeenCalledTimes(1);
  });

  it('keeps creation disabled after initial failure but allows a settled-error refresh to restore readiness', async () => {
    const client = fakeCatalog();
    let reject: ((reason: Error) => void) | undefined;
    const initial = new Promise<PlayerCatalogPage>((_resolve, fail) => { reject = fail; });
    vi.mocked(client.players).mockReturnValueOnce(initial);
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await act(async () => { reject?.(new Error('Initial player list failed.')); await initial.catch(() => undefined); });
    expect(await screen.findByRole('alert')).toHaveTextContent('Initial player list failed');
    await user.click(screen.getByRole('button', { name: 'Add player' }));
    expect(screen.getByLabelText('Player display name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh player catalog' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Refresh player catalog' }));
    await waitFor(() => { expect(screen.getByLabelText('Player display name')).toBeEnabled(); });
    expect(client.players).toHaveBeenCalledTimes(2);
  });

  it('settles initial history before accepting mutations, then keeps refreshed history and labels the prior audit pointer accurately', async () => {
    const client = fakeCatalog();
    let finish: ((history: PlayerIndexHistory) => void) | undefined;
    const initial = new Promise<PlayerIndexHistory>((resolve) => { finish = resolve; });
    const recorded = { ...observation, id: fictionalId(210), value: '+2.1', previousObservationId: observation.id };
    vi.mocked(client.history).mockReturnValueOnce(initial).mockResolvedValue({ observations: [recorded, observation] });
    vi.mocked(client.recordIndex).mockResolvedValue({ ...player, etag: 'player-v2', currentIndex: recorded });
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Fictional Player 1' }));
    await user.click(screen.getByRole('button', { name: 'Handicap' }));
    expect(screen.getByLabelText('Manual source')).toBeDisabled();
    expect(screen.getByLabelText('Saved player name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh player and history' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /I confirm/ }));
    await user.click(screen.getByRole('button', { name: 'Save manual index' }));
    expect(client.recordIndex).not.toHaveBeenCalled();
    expect(client.history).toHaveBeenCalledTimes(1);
    await act(async () => { finish?.({ observations: [observation] }); await initial; });
    await user.type(screen.getByLabelText('Handicap index (explicit + supported)'), '+2.1');
    await user.clear(screen.getByLabelText('Effective date'));
    await user.type(screen.getByLabelText('Effective date'), '2026-01-02');
    await user.clear(screen.getByLabelText('Manual source'));
    await user.type(screen.getByLabelText('Manual source'), 'Fictional self-report');
    await user.click(screen.getByRole('checkbox', { name: /I confirm/ }));
    await user.click(screen.getByRole('button', { name: 'Save manual index' }));
    await screen.findByText(/Manual index observation saved/);
    await user.click(screen.getByRole('button', { name: 'History' }));
    expect(within(screen.getByRole('region', { name: 'Handicap history' })).getAllByRole('listitem')[0]).toHaveTextContent(/\+2.1.*effective/);
    const details = screen.getAllByText('Observation details', { selector: 'summary' })[0];
    if (!details) throw new Error('Missing observation details.');
    await user.click(details);
    expect(screen.getByText(/previous audit entry/)).toHaveTextContent(observation.id);
    expect(screen.queryByText(/; corrects /)).not.toBeInTheDocument();
    expect(client.history).toHaveBeenCalledTimes(2);
  });
  it('requires complete manual fields and preserves a failed rename before confirming a saved name', async () => {
    const client = fakeCatalog();
    vi.mocked(client.renamePlayer).mockRejectedValueOnce(new Error('Rename not confirmed.'))
      .mockResolvedValueOnce({ ...player, displayName: 'Fictional Revised', etag: 'player-v2' });
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Fictional Player 1' }));
    const name = screen.getByLabelText('Saved player name');
    await user.clear(name);
    await user.type(name, 'Fictional Revised');
    await user.click(screen.getByRole('button', { name: 'Save player name' }));
    await screen.findByText('Rename not confirmed.');
    expect(name).toHaveValue('Fictional Revised');
    await user.click(screen.getByRole('button', { name: 'Save player name' }));
    await screen.findByText(/Player name saved/);
    expect(screen.getByRole('heading', { name: 'Fictional Revised' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Handicap' }));
    await user.click(screen.getByRole('checkbox', { name: /I confirm/ }));
    await user.click(screen.getByRole('button', { name: 'Save manual index' }));
    expect(client.recordIndex).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Handicap index (explicit + supported)')).toBeInvalid();
  });
  it('shows unknown indices, preserves failed creation drafts and request IDs, and clears only a confirmed save', async () => {
    const client = fakeCatalog();
    vi.mocked(client.createPlayer).mockRejectedValueOnce(new Error('Nothing was confirmed saved.'));
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await waitFor(() => { expect(screen.getByRole('list', { name: 'Saved players' }).querySelectorAll('li')).toHaveLength(4); });
    for (const row of within(screen.getByRole('list', { name: 'Saved players' })).getAllByRole('listitem')) expect(row).toHaveTextContent('Current HI: Unknown');
    await user.click(screen.getByRole('button', { name: 'Add player' }));
    await user.type(screen.getByLabelText('Player display name'), 'Fictional Player 1');
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    await screen.findByText('Nothing was confirmed saved.');
    expect(screen.getByLabelText('Player display name')).toHaveValue('Fictional Player 1');
    await user.click(screen.getByRole('button', { name: 'Save player' }));
    await screen.findByText(/Player saved. Handicap index is unknown/);
    expect(screen.getByLabelText('Player display name')).toHaveValue('');
    const calls = vi.mocked(client.createPlayer).mock.calls;
    expect(calls[0]?.[1]).toBe(calls[1]?.[1]);
  });

  it('requires dated manual source and explicit correction confirmation; records a plus index and audited history', async () => {
    const client = fakeCatalog();
    vi.mocked(client.recordIndex).mockResolvedValue({ ...player, currentIndex: observation, etag: 'player-v2' });
    vi.mocked(client.history).mockResolvedValueOnce({ observations: [] }).mockResolvedValue({ observations: [observation] });
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Fictional Player 1' }));
    await user.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByText('No handicap observations. Current index is unknown.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Handicap' }));
    expect(screen.getByRole('button', { name: 'Save manual index' })).toBeDisabled();
    await user.type(screen.getByLabelText('Handicap index (explicit + supported)'), '+1.2');
    await user.clear(screen.getByLabelText('Effective date'));
    await user.type(screen.getByLabelText('Effective date'), '2026-01-02');
    await user.clear(screen.getByLabelText('Manual source'));
    await user.type(screen.getByLabelText('Manual source'), 'Fictional self-report');
    await user.click(screen.getByRole('checkbox', { name: /I confirm this manual observation/ }));
    await user.click(screen.getByRole('button', { name: 'Save manual index' }));
    await screen.findByText(/Manual index observation saved/);
    expect(client.recordIndex).toHaveBeenCalledWith(player,
      { value: '+1.2', effectiveDate: '2026-01-02', source: 'Fictional self-report' }, expect.any(String), expect.any(AbortSignal));
    await user.click(screen.getByRole('button', { name: 'History' }));
    expect(within(screen.getByRole('region', { name: 'Handicap history' })).getByRole('listitem')).toHaveTextContent(/\+1.2.*effective/);
    await user.click(screen.getByText('Observation details', { selector: 'summary' }));
    expect(screen.getByText(/recorded by/)).toHaveTextContent('objectId' in observation.recordedBy ? observation.recordedBy.objectId : 'unverified public player creation');
    await user.click(screen.getByRole('button', { name: 'Handicap' }));
    expect(screen.getByText(/Use The Group to also update unfinished rounds/)).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /I confirm/ })).not.toBeChecked();
  });

  it('retains failed index input, blocks stale writes until refresh, and preserves input against the new player revision', async () => {
    const client = fakeCatalog();
    vi.mocked(client.recordIndex).mockRejectedValueOnce(new EventChangedError('Player changed. Refresh first.'));
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Fictional Player 1' }));
    await user.click(screen.getByRole('button', { name: 'Handicap' }));
    await user.type(screen.getByLabelText('Handicap index (explicit + supported)'), '12.3');
    await user.clear(screen.getByLabelText('Effective date'));
    await user.type(screen.getByLabelText('Effective date'), '2026-01-02');
    await user.clear(screen.getByLabelText('Manual source'));
    await user.type(screen.getByLabelText('Manual source'), 'Fictional manual report');
    await user.click(screen.getByRole('checkbox', { name: /I confirm/ }));
    await user.click(screen.getByRole('button', { name: 'Save manual index' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Save manual index' })).toBeDisabled();
    vi.mocked(client.players).mockResolvedValue({ players: [{ ...player, etag: 'player-v2' }] });
    await user.click(screen.getByRole('button', { name: 'Refresh player and history' }));
    await screen.findByText(/Player revision and history refreshed/);
    expect(screen.getByLabelText('Handicap index (explicit + supported)')).toHaveValue('12.3');
    expect(screen.getByRole('checkbox', { name: /I confirm/ })).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: /I confirm/ }));
    await user.click(screen.getByRole('button', { name: 'Save manual index' }));
    await waitFor(() => { expect(client.recordIndex).toHaveBeenCalledTimes(2); });
    const calls = vi.mocked(client.recordIndex).mock.calls;
    expect(calls[1]?.[0].etag).toBe('player-v2');
    expect(calls[1]?.[2]).toBe(calls[0]?.[2]);
  });

  it('keeps rename and index controls locked until dependent history settles and aborts late responses', async () => {
    const client = fakeCatalog();
    let finish: ((value: { observations: [] }) => void) | undefined;
    const response = new Promise<{ observations: [] }>((resolve) => { finish = resolve; });
    vi.mocked(client.history).mockResolvedValueOnce({ observations: [] }).mockReturnValueOnce(response);
    const user = setupUser();
    const { unmount } = render(<PlayersCatalog client={client} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Fictional Player 1' }));
    await user.click(screen.getByRole('button', { name: 'Handicap' }));
    await user.type(screen.getByLabelText('Handicap index (explicit + supported)'), '5');
    await user.clear(screen.getByLabelText('Effective date'));
    await user.type(screen.getByLabelText('Effective date'), '2026-01-02');
    await user.clear(screen.getByLabelText('Manual source'));
    await user.type(screen.getByLabelText('Manual source'), 'Fictional report');
    await user.click(screen.getByRole('checkbox', { name: /I confirm/ }));
    await user.click(screen.getByRole('button', { name: 'Save manual index' }));
    await waitFor(() => { expect(client.history).toHaveBeenCalledTimes(2); });
    expect(screen.getByLabelText('Saved player name')).toBeDisabled();
    expect(screen.getByLabelText('Manual source')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit Fictional Player 2' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Close player editor' })).toBeDisabled();
    unmount();
    expect(vi.mocked(client.history).mock.calls[1]?.[1].aborted).toBe(true);
    await act(async () => { finish?.({ observations: [] }); await response; });
  });

  it('lists players who share a name as possible duplicates and marks archived ones', async () => {
    const client = fakeCatalog();
    const twins = [
      { ...player, id: fictionalId(11), displayName: 'Fictional Twin', createdAt: '2026-01-01T00:00:00Z' },
      { ...player, id: fictionalId(12), displayName: 'fictional twin', createdAt: '2026-02-01T00:00:00Z',
        archivedAt: '2026-02-02T00:00:00Z' },
      { ...player, id: fictionalId(13), displayName: 'Fictional Single' },
    ];
    vi.mocked(client.players).mockResolvedValueOnce({ players: twins });
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(await screen.findByText('Possible duplicates (1 name)'));
    const group = screen.getByRole('list', { name: 'Players named Fictional Twin' });
    expect(within(group).getAllByRole('listitem')).toHaveLength(2);
    expect(within(group).getByText('Archived')).toBeVisible();
    await user.click(within(group).getByRole('button', { name: 'Edit fictional twin created 2026-02-01' }));
    expect(await screen.findByRole('heading', { name: 'Edit saved player: fictional twin' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Restore player' })).toBeVisible();
  });

  it('moves focus to search after a player is deleted and keeps the editor tabs locked while removal runs', async () => {
    const client = fakeCatalog();
    const archived = { ...player, archivedAt: '2026-01-02T00:00:00Z' };
    vi.mocked(client.players).mockResolvedValueOnce({ players: [archived] });
    let finish: ((result: Awaited<ReturnType<typeof client.deletePlayer>>) => void) | undefined;
    vi.mocked(client.deletePlayer).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const user = setupUser();
    render(<PlayersCatalog client={client} />);
    await user.click(await screen.findByRole('button', { name: `Edit ${archived.displayName}` }));
    await user.click(await screen.findByRole('button', { name: `Permanently delete ${archived.displayName}` }));
    await user.type(screen.getByLabelText(`Type ${archived.displayName} to confirm`), archived.displayName);
    await user.click(screen.getByRole('button', { name: 'Permanently delete player' }));
    await waitFor(() => { expect(screen.getByRole('button', { name: 'History' })).toBeDisabled(); });
    act(() => { finish?.({ playerId: archived.id, requestId: fictionalId(990), state: 'deleted', checked: 1 }); });
    await waitFor(() => { expect(screen.getByRole('searchbox', { name: 'Search players' })).toHaveFocus(); });
    // Role queries skip the hidden create form, so this is the status line organizers actually see.
    const confirmed = screen.getAllByRole('status').filter((status) => status.textContent === 'Player permanently deleted.');
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]).toBeVisible();
    expect(screen.queryByRole('heading', { name: archived.displayName })).not.toBeInTheDocument();
  });

  it('asks before closing the editor or switching players while a deletion is unconfirmed', async () => {
    const client = fakeCatalog();
    const archived = { ...player, archivedAt: '2026-01-02T00:00:00Z' };
    const other = fictionalPlayers[1];
    if (!other) throw new Error('Missing fictional player.');
    vi.mocked(client.players).mockResolvedValueOnce({ players: [archived, other] });
    vi.mocked(client.deletePlayer).mockRejectedValue(new Error('Fictional lost acknowledgement'));
    // Default user-event delays: the close prompt reads state that settles a tick after the rejected deletion.
    const user = userEvent.setup();
    render(<PlayersCatalog client={client} />);
    await user.click(await screen.findByRole('button', { name: `Edit ${archived.displayName}` }));
    await user.click(await screen.findByRole('button', { name: `Permanently delete ${archived.displayName}` }));
    await user.type(screen.getByLabelText(`Type ${archived.displayName} to confirm`), archived.displayName);
    await user.click(screen.getByRole('button', { name: 'Permanently delete player' }));
    await screen.findByRole('button', { name: 'Retry deletion' });
    await waitFor(() => { expect(screen.getByRole('button', { name: `Edit ${other.displayName}` })).toBeDisabled(); });
    await user.click(screen.getByRole('button', { name: 'Close player editor' }));
    expect(screen.getByText(/Discard local edits and close\?/)).toBeVisible();
  });
});

