import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fakeCatalog, fictionalId, fictionalPlayers } from '../../client/catalog.test-support';
import { PrivateRequestError } from '../../client/private-request';
import type { PlayerProfile } from '../../domain/catalog';
import { NewGolferForm } from './NewGolferForm';

const created: PlayerProfile = { id: fictionalId(90), displayName: 'Fictional Newcomer', currentIndex: null,
  etag: 'player-v1', createdAt: '2026-01-01T00:00:00Z' };

function renderForm(players: readonly PlayerProfile[] = fictionalPlayers, selectedIds: readonly string[] = []) {
  const catalog = fakeCatalog();
  const onCreated = vi.fn();
  const onPickExisting = vi.fn();
  const onBusyChange = vi.fn();
  const onSessionExpired = vi.fn();
  render(<NewGolferForm client={catalog} players={players} selectedIds={selectedIds} disabled={false} onCreated={onCreated}
    onPickExisting={onPickExisting} onBusyChange={onBusyChange} onSessionExpired={onSessionExpired} />);
  // Default user-event delays: busy and create assertions read state that settles a tick after each click.
  return { catalog, onCreated, onPickExisting, onBusyChange, onSessionExpired, user: userEvent.setup() };
}

describe('new golfer in the Players step', () => {
  it('creates a golfer with an unknown index and hands them to the roster', async () => {
    const { catalog, onCreated, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockResolvedValue(created);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    expect(screen.getByRole('heading', { name: 'New golfer' })).toHaveFocus();
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(catalog.createPlayer).toHaveBeenCalledWith('Fictional Newcomer', expect.any(String), expect.any(AbortSignal));
    expect(onCreated).toHaveBeenCalledWith(created);
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ New golfer' })).toHaveFocus();
  });

  it('sends a typed Handicap Index as a manual observation and rejects one that is not an index', async () => {
    const { catalog, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockResolvedValue(created);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.type(screen.getByLabelText('Handicap Index (optional)'), '123');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a Handicap Index such as 12.4');
    expect(catalog.createPlayer).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText('Handicap Index (optional)'));
    await user.type(screen.getByLabelText('Handicap Index (optional)'), '+1.2');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(catalog.createPlayer).toHaveBeenCalledWith('Fictional Newcomer', expect.any(String), expect.any(AbortSignal),
      expect.objectContaining({ value: '+1.2' }));
  });

  it('keeps entries after an unconfirmed create and retries with the same request id', async () => {
    const { catalog, onCreated, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(created);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(screen.getByRole('alert')).toHaveTextContent('may not have been created');
    expect(screen.getByLabelText('Name')).toHaveValue('Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const [first, second] = vi.mocked(catalog.createPlayer).mock.calls;
    expect(second?.[1]).toBe(first?.[1]);
    expect(onCreated).toHaveBeenCalledWith(created);
  });

  it('keeps an unconfirmed attempt after Cancel, so reopening retries the same golfer', async () => {
    const { catalog, onCreated, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(created);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('status')).toHaveTextContent('Fictional Newcomer may not have been added yet.');
    await user.click(screen.getByRole('button', { name: 'Finish adding golfer' }));
    expect(screen.getByLabelText('Name')).toHaveValue('Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const [first, second] = vi.mocked(catalog.createPlayer).mock.calls;
    expect(second?.[1]).toBe(first?.[1]);
    expect(onCreated).toHaveBeenCalledWith(created);
    expect(screen.getByRole('button', { name: '+ New golfer' })).toBeVisible();
  });

  it('hands an expired session to the workspace and reports busy while creating', async () => {
    const { catalog, onBusyChange, onSessionExpired, user } = renderForm();
    const expired = new PrivateRequestError(401, 'Sign in again.');
    vi.mocked(catalog.createPlayer).mockRejectedValue(expired);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(onSessionExpired).toHaveBeenCalledWith(expired);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onBusyChange.mock.calls.map(([busy]) => busy as boolean)).toEqual([false, true, false]);
  });

  it('keeps the name and HI exactly as sent until an unconfirmed create is confirmed', async () => {
    const { catalog, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(created);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.type(screen.getByLabelText('Handicap Index (optional)'), '8.4');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(screen.getByLabelText('Name')).toBeDisabled();
    expect(screen.getByLabelText('Handicap Index (optional)')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    // Each try has its own abort signal; the golfer, request id and HI must match.
    const [first, second] = vi.mocked(catalog.createPlayer).mock.calls;
    expect([second?.[0], second?.[1], second?.[3]]).toEqual([first?.[0], first?.[1], first?.[3]]);
    expect(first?.[3]).toEqual(expect.objectContaining({ value: '8.4' }));
  });

  it('lets the entries change after a refusal that proves nothing was created', async () => {
    const { catalog, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new PrivateRequestError(400, 'invalid'))
      .mockResolvedValueOnce(created);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't add the golfer.");
    const name = screen.getByLabelText('Name');
    expect(name).toBeEnabled();
    await user.type(name, ' Two');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    const [first, second] = vi.mocked(catalog.createPlayer).mock.calls;
    expect(second?.[0]).toBe('Fictional Newcomer Two');
    expect(second?.[1]).not.toBe(first?.[1]);
  });

  it('keeps the original request id when a retry is refused, since the first try may have created the golfer', async () => {
    const { catalog, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new Error('network'))
      .mockRejectedValueOnce(new PrivateRequestError(400, 'invalid'))
      .mockResolvedValueOnce(created);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByLabelText('Name')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const ids = vi.mocked(catalog.createPlayer).mock.calls.map((call) => call[1]);
    expect(new Set(ids).size).toBe(1);
  });

  it('keeps a golfer sent with an HI locked after a refusal, since the HI is confirmed by a second request', async () => {
    const { catalog, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new PrivateRequestError(400, 'invalid'));
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.type(screen.getByLabelText('Handicap Index (optional)'), '8.4');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(screen.getByLabelText('Name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('hides saved-golfer picks while a create is unconfirmed, so a pick cannot drop its retry', async () => {
    const { catalog, onPickExisting, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new Error('network'));
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Player');
    await user.click(screen.getByRole('checkbox', { name: 'Fictional Player is a different person' }));
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(screen.queryByRole('button', { name: /^Add Fictional Player 2/ })).not.toBeInTheDocument();
    expect(onPickExisting).not.toHaveBeenCalled();
  });

  it('still retries an unconfirmed create after a refresh lists the golfer it may have saved', async () => {
    const catalog = fakeCatalog();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(created);
    const onCreated = vi.fn();
    const props = { client: catalog, selectedIds: [], disabled: false, onCreated, onPickExisting: vi.fn(),
      onBusyChange: vi.fn(), onSessionExpired: vi.fn() };
    const { rerender } = render(<NewGolferForm {...props} players={fictionalPlayers} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    // Refresh workspace now lists the golfer the lost response had created.
    rerender(<NewGolferForm {...props} players={[...fictionalPlayers, created]} />);
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(retry).toBeEnabled();
    await user.click(retry);
    expect(onCreated).toHaveBeenCalledWith(created);
  });

  it('refuses a name the catalog contract rejects without sending it or locking the entries', async () => {
    const { catalog, user } = renderForm();
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    const name = screen.getByLabelText('Name');
    // A pasted tab survives trim() inside the name, and the catalog contract refuses control characters.
    fireEvent.change(name, { target: { value: 'Fictional\tNewcomer' } });
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(screen.getByRole('alert')).toHaveTextContent('without tabs or line breaks');
    expect(catalog.createPlayer).not.toHaveBeenCalled();
    expect(name).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Add golfer' })).toBeEnabled();
  });

  it('says to wait when throttled', async () => {
    const { catalog, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockRejectedValue(new PrivateRequestError(429, 'busy'));
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests');
  });

  it('offers a saved golfer with a similar name instead of creating a duplicate', async () => {
    const { catalog, onPickExisting, user } = renderForm();
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Player 2');
    expect(screen.getByRole('button', { name: 'Add golfer' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Add Fictional Player 2 (HI unknown)' }));
    expect(onPickExisting).toHaveBeenCalledWith(fictionalPlayers[1]);
    expect(catalog.createPlayer).not.toHaveBeenCalled();
  });

  it('notes a similar golfer already in the event instead of offering to add them again', async () => {
    const { user } = renderForm(fictionalPlayers, [fictionalId(2)]);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Player 2');
    expect(screen.getByText('Fictional Player 2 is already in this event')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Add Fictional Player 2/ })).not.toBeInTheDocument();
  });

  it('allows a different person with a similar name once confirmed', async () => {
    const { catalog, user } = renderForm();
    vi.mocked(catalog.createPlayer).mockResolvedValue(created);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Player');
    await user.click(screen.getByRole('checkbox', { name: 'Fictional Player is a different person' }));
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(catalog.createPlayer).toHaveBeenCalledOnce();
  });
});
