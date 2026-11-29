import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fakeCatalog, fictionalId, fictionalPlayers } from '../../client/catalog.test-support';
import type { PlayerProfile } from '../../domain/catalog';
import type { PlayerDeletionResult } from '../../domain/player-removal';
import { PlayerRemoval } from './PlayerRemoval';
import { EventChangedError } from '../../client/events';

const active = fictionalPlayers[0] as PlayerProfile;
const archived: PlayerProfile = { ...active, etag: 'player-v2', archivedAt: '2026-01-02T00:00:00Z' };
const instant = { spacingMs: 0 };

function result(state: PlayerDeletionResult['state'], extra: Partial<PlayerDeletionResult> = {}): PlayerDeletionResult {
  return { playerId: active.id, requestId: fictionalId(990), state, checked: 12, ...extra };
}

function renderRemoval(player: PlayerProfile, client = fakeCatalog()) {
  const onChanged = vi.fn();
  const onDeleted = vi.fn();
  render(<PlayerRemoval client={client} player={player} disabled={false} onChanged={onChanged} onDeleted={onDeleted}
    onBusy={vi.fn()} pacing={instant} />);
  return { client, onChanged, onDeleted };
}

function confirmDeletion() {
  fireEvent.click(screen.getByRole('button', { name: `Permanently delete ${active.displayName}` }));
  fireEvent.change(screen.getByLabelText(`Type ${active.displayName} to confirm`), { target: { value: active.displayName } });
  fireEvent.click(screen.getByRole('button', { name: 'Permanently delete player' }));
}

describe('player archive and deletion panel', () => {
  it('archives an active player and offers no deletion until it is archived', async () => {
    const { client, onChanged } = renderRemoval(active);
    expect(screen.queryByRole('button', { name: `Permanently delete ${active.displayName}` })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Archive player' }));
    await waitFor(() => { expect(onChanged).toHaveBeenCalledOnce(); });
    expect(onChanged.mock.calls[0]?.[0]).toHaveProperty('archivedAt');
    expect(client.archivePlayer).toHaveBeenCalledWith(active, expect.any(String), expect.any(AbortSignal));
    expect(screen.getByRole('status')).toHaveTextContent('Player archived');
  });

  it('keeps asking the same deletion request through waiting and checking until the player is deleted', async () => {
    const client = fakeCatalog();
    vi.mocked(client.deletePlayer)
      .mockResolvedValueOnce(result('waiting', { checkAfterSeconds: 0 }))
      .mockResolvedValueOnce(result('checking'))
      .mockResolvedValueOnce(result('deleted'));
    const { onDeleted } = renderRemoval(archived, client);
    confirmDeletion();
    await waitFor(() => { expect(onDeleted).toHaveBeenCalledWith(active.id); });
    const calls = vi.mocked(client.deletePlayer).mock.calls;
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((call) => call[2])).size).toBe(1);
    expect(calls.every((call) => call[0] === archived && call[1] === active.displayName)).toBe(true);
  });

  it('needs the exact name before deleting', () => {
    renderRemoval(archived);
    fireEvent.click(screen.getByRole('button', { name: `Permanently delete ${active.displayName}` }));
    fireEvent.change(screen.getByLabelText(`Type ${active.displayName} to confirm`), { target: { value: 'fictional player 1' } });
    expect(screen.getByRole('button', { name: 'Permanently delete player' })).toBeDisabled();
  });

  it('explains where a player is still used and checks again as a new request on the latest revision', async () => {
    const client = fakeCatalog();
    const usedBy = [{ eventId: fictionalId(60), eventName: 'Fictional Saturday Quick', status: 'archived' as const, quickRound: true }];
    vi.mocked(client.deletePlayer).mockResolvedValueOnce(result('in-use', { usedBy, moreMayExist: true }))
      .mockResolvedValueOnce(result('deleted'));
    const latest = { ...archived, etag: 'player-v3' };
    vi.mocked(client.player).mockResolvedValue(latest);
    const { onDeleted } = renderRemoval(archived, client);
    confirmDeletion();
    const refusal = await screen.findByText(/is still used, so they stay archived/);
    expect(refusal.closest('[role="alert"]')).toHaveTextContent('Fictional Saturday Quick (archived Quick round)');
    expect(screen.getByText('Other events may use this player too.')).toBeVisible();

    // The button unlocks once the finished request has released the panel's busy state.
    const checkAgain = screen.getByRole('button', { name: 'Check again' });
    await waitFor(() => { expect(checkAgain).toBeEnabled(); });
    fireEvent.click(checkAgain);
    await waitFor(() => { expect(onDeleted).toHaveBeenCalledWith(active.id); });
    const [first, second] = vi.mocked(client.deletePlayer).mock.calls;
    expect(second?.[0]).toBe(latest);
    expect(second?.[2]).not.toBe(first?.[2]);
  });

  it('keeps the same request ID when retrying an unconfirmed deletion', async () => {
    const client = fakeCatalog();
    vi.mocked(client.deletePlayer).mockRejectedValueOnce(new Error('Fictional lost acknowledgement'))
      .mockResolvedValueOnce(result('deleted'));
    const { onDeleted } = renderRemoval(archived, client);
    confirmDeletion();
    expect(await screen.findByRole('alert')).toHaveTextContent('Retry the same action');
    const retry = screen.getByRole('button', { name: 'Retry deletion' });
    await waitFor(() => { expect(retry).toBeEnabled(); });
    fireEvent.click(retry);
    await waitFor(() => { expect(onDeleted).toHaveBeenCalled(); });
    const [first, second] = vi.mocked(client.deletePlayer).mock.calls;
    expect(second?.[2]).toBe(first?.[2]);
  });

  it('stays busy for the whole restore, so deletion cannot start while it is pending', async () => {
    const client = fakeCatalog();
    let finish: ((player: PlayerProfile) => void) | undefined;
    vi.mocked(client.restorePlayer).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const onBusy = vi.fn();
    render(<PlayerRemoval client={client} player={archived} disabled={false} onChanged={vi.fn()} onDeleted={vi.fn()}
      onBusy={onBusy} pacing={instant} />);
    fireEvent.click(screen.getByRole('button', { name: 'Restore player' }));
    await waitFor(() => { expect(onBusy).toHaveBeenLastCalledWith(true); });
    expect(screen.getByRole('button', { name: `Permanently delete ${active.displayName}` })).toBeDisabled();
    finish?.(active);
    await waitFor(() => { expect(onBusy).toHaveBeenLastCalledWith(false); });
  });

  it('treats Check again as busy until its player read finishes, so it cannot be cancelled into a late deletion', async () => {
    const client = fakeCatalog();
    vi.mocked(client.deletePlayer).mockResolvedValueOnce(result('in-use', { usedBy: [], moreMayExist: true }));
    let finishRead: ((player: PlayerProfile) => void) | undefined;
    vi.mocked(client.player).mockImplementation(() => new Promise((resolve) => { finishRead = resolve; }));
    renderRemoval(archived, client);
    confirmDeletion();
    const checkAgain = await screen.findByRole('button', { name: 'Check again' });
    await waitFor(() => { expect(checkAgain).toBeEnabled(); });
    fireEvent.click(checkAgain);
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled(); });
    expect(screen.queryByRole('button', { name: 'Cancel deletion' })).not.toBeInTheDocument();
    finishRead?.(archived);
    await waitFor(() => { expect(client.deletePlayer).toHaveBeenCalledTimes(2); });
  });

  it('shares the latest revision after a refusal, then replays a lost Check again instead of offering another check', async () => {
    const client = fakeCatalog();
    const latest = { ...archived, etag: 'player-v3' };
    vi.mocked(client.player).mockResolvedValue(latest);
    vi.mocked(client.deletePlayer).mockResolvedValueOnce(result('in-use', { usedBy: [], moreMayExist: true }))
      .mockRejectedValueOnce(new Error('Fictional lost acknowledgement'))
      .mockResolvedValueOnce(result('deleted'));
    const { onChanged, onDeleted } = renderRemoval(archived, client);
    confirmDeletion();
    await waitFor(() => { expect(onChanged).toHaveBeenCalledWith(latest); });
    const checkAgain = screen.getByRole('button', { name: 'Check again' });
    await waitFor(() => { expect(checkAgain).toBeEnabled(); });
    fireEvent.click(checkAgain);
    const retry = await screen.findByRole('button', { name: 'Retry deletion' });
    await waitFor(() => { expect(retry).toBeEnabled(); });
    fireEvent.click(retry);
    await waitFor(() => { expect(onDeleted).toHaveBeenCalled(); });
    const calls = vi.mocked(client.deletePlayer).mock.calls;
    expect(calls[2]?.[2]).toBe(calls[1]?.[2]);
    expect(calls[2]?.[0]).toBe(latest);
  });

  it('keeps an unconfirmed deletion and reports it as pending when the player revision changes', async () => {
    const client = fakeCatalog();
    vi.mocked(client.deletePlayer).mockRejectedValueOnce(new Error('Fictional lost acknowledgement'))
      .mockResolvedValueOnce(result('deleted'));
    const onPendingChange = vi.fn();
    const props = { client, disabled: false, onChanged: vi.fn(), onDeleted: vi.fn(), onBusy: vi.fn(), onPendingChange,
      pacing: instant };
    const view = render(<PlayerRemoval {...props} player={archived} />);
    confirmDeletion();
    expect(await screen.findByRole('alert')).toHaveTextContent('Retry the same action');
    expect(onPendingChange).toHaveBeenLastCalledWith(true);
    view.rerender(<PlayerRemoval {...props} player={{ ...archived, etag: 'player-v9' }} />);
    const retry = screen.getByRole('button', { name: 'Retry deletion' });
    await waitFor(() => { expect(retry).toBeEnabled(); });
    fireEvent.click(retry);
    await waitFor(() => { expect(props.onDeleted).toHaveBeenCalled(); });
    const [first, second] = vi.mocked(client.deletePlayer).mock.calls;
    expect(second?.[0]).toBe(archived);
    expect(second?.[2]).toBe(first?.[2]);
  });

  it('clears the pending draft when a restore removes the deletion form', async () => {
    const client = fakeCatalog();
    const onPendingChange = vi.fn();
    const onChanged = vi.fn();
    const props = { client, disabled: false, onChanged, onDeleted: vi.fn(), onBusy: vi.fn(), onPendingChange, pacing: instant };
    const view = render(<PlayerRemoval {...props} player={archived} />);
    fireEvent.click(screen.getByRole('button', { name: `Permanently delete ${active.displayName}` }));
    fireEvent.change(screen.getByLabelText(`Type ${active.displayName} to confirm`), { target: { value: 'Fictional' } });
    await waitFor(() => { expect(onPendingChange).toHaveBeenLastCalledWith(true); });
    fireEvent.click(screen.getByRole('button', { name: 'Restore player' }));
    await waitFor(() => { expect(onChanged).toHaveBeenCalledWith(active); });
    // The editor hands the restored player back in, which removes the deletion form.
    view.rerender(<PlayerRemoval {...props} player={active} />);
    expect(screen.queryByLabelText(`Type ${active.displayName} to confirm`)).not.toBeInTheDocument();
    expect(onPendingChange).toHaveBeenLastCalledWith(false);
  });

  it('stops the last refusal\'s background read when Check again starts, so it cannot republish a deleted player', async () => {
    const client = fakeCatalog();
    const reads: AbortSignal[] = [];
    vi.mocked(client.player).mockImplementation((_id, signal) => {
      reads.push(signal);
      return reads.length === 1 ? new Promise(() => undefined) : Promise.resolve(archived);
    });
    vi.mocked(client.deletePlayer).mockResolvedValueOnce(result('in-use', { usedBy: [], moreMayExist: true }))
      .mockResolvedValueOnce(result('deleted'));
    const { onDeleted } = renderRemoval(archived, client);
    confirmDeletion();
    const checkAgain = await screen.findByRole('button', { name: 'Check again' });
    await waitFor(() => { expect(checkAgain).toBeEnabled(); });
    fireEvent.click(checkAgain);
    await waitFor(() => { expect(onDeleted).toHaveBeenCalled(); });
    expect(reads[0]?.aborted).toBe(true);
  });

  it('describes the state a replayed archive returns, not the one that was asked for', async () => {
    const client = fakeCatalog();
    // The archive was saved earlier, then someone restored the player; the replay returns it active.
    vi.mocked(client.archivePlayer).mockResolvedValueOnce(active);
    renderRemoval(active, client);
    fireEvent.click(screen.getByRole('button', { name: 'Archive player' }));
    expect(await screen.findByRole('status')).toHaveTextContent('has changed since and is currently active');
  });

  it('does not overwrite a newer profile with a background read that started before it', async () => {
    const client = fakeCatalog();
    let finishRead: ((player: PlayerProfile) => void) | undefined;
    vi.mocked(client.player).mockImplementation(() => new Promise((resolve) => { finishRead = resolve; }));
    vi.mocked(client.deletePlayer).mockResolvedValueOnce(result('in-use', { usedBy: [], moreMayExist: true }));
    const onChanged = vi.fn();
    const props = { client, disabled: false, onChanged, onDeleted: vi.fn(), onBusy: vi.fn(), pacing: instant };
    const view = render(<PlayerRemoval {...props} player={archived} />);
    confirmDeletion();
    await waitFor(() => { expect(client.player).toHaveBeenCalled(); });
    // A rename lands first and hands the editor a newer revision.
    view.rerender(<PlayerRemoval {...props} player={{ ...archived, displayName: 'Fictional Renamed', etag: 'player-v5' }} />);
    finishRead?.({ ...archived, etag: 'player-v4' });
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('retries an unconfirmed archive with the same action, player revision and request ID after a refresh', async () => {
    const client = fakeCatalog();
    vi.mocked(client.archivePlayer).mockRejectedValueOnce(new Error('Fictional lost acknowledgement'))
      .mockResolvedValueOnce(archived);
    const onPendingChange = vi.fn();
    const props = { client, disabled: false, onChanged: vi.fn(), onDeleted: vi.fn(), onBusy: vi.fn(), onPendingChange,
      pacing: instant };
    const view = render(<PlayerRemoval {...props} player={active} />);
    fireEvent.click(screen.getByRole('button', { name: 'Archive player' }));
    const retry = await screen.findByRole('button', { name: 'Retry archive' });
    expect(onPendingChange).toHaveBeenLastCalledWith(true);
    // A refresh hands in the player as it is now (already archived) with a newer revision.
    view.rerender(<PlayerRemoval {...props} player={{ ...archived, etag: 'player-v7' }} />);
    expect(screen.getByRole('button', { name: 'Retry archive' })).toBe(retry);
    await waitFor(() => { expect(retry).toBeEnabled(); });
    fireEvent.click(retry);
    await waitFor(() => { expect(onPendingChange).toHaveBeenLastCalledWith(false); });
    const [first, second] = vi.mocked(client.archivePlayer).mock.calls;
    expect(second?.[0]).toBe(active);
    expect(second?.[1]).toBe(first?.[1]);
    expect(client.restorePlayer).not.toHaveBeenCalled();
  });

  it('asks before cancelling a deletion that was sent but not confirmed', async () => {
    const client = fakeCatalog();
    vi.mocked(client.deletePlayer).mockRejectedValueOnce(new Error('Fictional lost acknowledgement'));
    renderRemoval(archived, client);
    confirmDeletion();
    await screen.findByRole('button', { name: 'Retry deletion' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel deletion' }));
    expect(screen.getByText(/may already be deleted/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Keep deletion' }));
    expect(screen.getByRole('button', { name: 'Retry deletion' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel deletion' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard and cancel' }));
    expect(screen.getByRole('button', { name: `Permanently delete ${active.displayName}` })).toBeVisible();
  });

  it('drops a refused archive attempt on a conflict, so the refreshed player starts a new action', async () => {
    const client = fakeCatalog();
    vi.mocked(client.archivePlayer).mockRejectedValueOnce(new EventChangedError('Fictional conflict'));
    renderRemoval(active, client);
    fireEvent.click(screen.getByRole('button', { name: 'Archive player' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Refresh the catalog');
    expect(screen.getByRole('button', { name: 'Archive player' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry archive' })).not.toBeInTheDocument();
  });

  it('removes the discard warning while a retry runs, so it cannot abort the retry and leave the editor busy', async () => {
    const client = fakeCatalog();
    let finish: ((value: PlayerDeletionResult) => void) | undefined;
    vi.mocked(client.deletePlayer).mockRejectedValueOnce(new Error('Fictional lost acknowledgement'))
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const onBusy = vi.fn();
    render(<PlayerRemoval client={client} player={archived} disabled={false} onChanged={vi.fn()} onDeleted={vi.fn()}
      onBusy={onBusy} pacing={instant} />);
    confirmDeletion();
    const retry = await screen.findByRole('button', { name: 'Retry deletion' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel deletion' }));
    await waitFor(() => { expect(retry).toBeEnabled(); });
    fireEvent.click(retry);
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Discard and cancel' })).not.toBeInTheDocument(); });
    finish?.(result('in-use', { usedBy: [], moreMayExist: true }));
    await waitFor(() => { expect(onBusy).toHaveBeenLastCalledWith(false); });
  });
});

