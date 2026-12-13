import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrivateRequestError } from '../../client/private-request';
import type { EventSummary } from '../../domain/events';
import { setupUser } from '../../test/user-event';
import { CopyFromQuickRound } from './CopyFromQuickRound';
import type { QuickRoundRoster, QuickRoundSource } from './recent-quick-rounds';

const currentId = '00000000-0000-4000-8000-000000000001';

function quickRound(number: number): EventSummary {
  const day = String(number).padStart(2, '0');
  return { id: `00000000-0000-4000-8000-0000000001${day}`, name: `Fictional round ${String(number)}`, role: 'viewer',
    status: 'active', quickRound: true, etag: 'quick-v1', createdAt: `2026-11-${day}T12:00:00Z`,
    startDate: `2026-11-${day}` };
}

const roster: QuickRoundRoster = { name: 'Fictional round 7', playerIds: ['fictional-a', 'fictional-b'] };

function source(events: readonly EventSummary[]) {
  const value: QuickRoundSource = {
    list: vi.fn<QuickRoundSource['list']>().mockResolvedValue(events),
    load: vi.fn<QuickRoundSource['load']>().mockResolvedValue(roster),
  };
  return value;
}

function renderCopy(reads: QuickRoundSource, onCopied = vi.fn<(value: QuickRoundRoster) => string>()) {
  const onBusyChange = vi.fn<(busy: boolean) => void>();
  render(<CopyFromQuickRound currentId={currentId} source={reads} disabled={false} onCopied={onCopied}
    onBusyChange={onBusyChange} />);
  return { onCopied, onBusyChange };
}

const sevenRounds = Array.from({ length: 7 }, (_, index) => quickRound(index + 1));

describe('Copy from a recent round', () => {
  it('reads nothing until opened, then lists five rounds latest first and reads the list only once', async () => {
    const user = setupUser();
    const reads = source(sevenRounds);
    renderCopy(reads);
    expect(reads.list).not.toHaveBeenCalled();
    const trigger = screen.getByRole('button', { name: 'Copy from a recent round' });
    await user.click(trigger);
    const items = await screen.findAllByRole('button', { name: /^Fictional round/ });
    expect(items.map((item) => item.querySelector('.quick-copy-round-name')?.textContent))
      .toEqual(['Fictional round 7', 'Fictional round 6', 'Fictional round 5', 'Fictional round 4', 'Fictional round 3']);
    expect(items[0]).toHaveFocus();
    expect(items[0]).toHaveTextContent('November 7, 2026 · Latest');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    expect(reads.list).toHaveBeenCalledTimes(1);
  });

  it('shows the rest after Show more and moves focus to the first one shown', async () => {
    const user = setupUser();
    renderCopy(source(sevenRounds));
    await user.click(screen.getByRole('button', { name: 'Copy from a recent round' }));
    await user.click(await screen.findByRole('button', { name: 'Show 2 more' }));
    const items = screen.getAllByRole('button', { name: /^Fictional round/ });
    expect(items).toHaveLength(7);
    expect(items[5]).toHaveFocus();
  });

  it('reads the picked round once, reports the copy and returns focus to the trigger', async () => {
    const user = setupUser();
    const reads = source(sevenRounds);
    const { onCopied, onBusyChange } = renderCopy(reads, vi.fn(() => 'Added 2 golfers from Fictional round 7.'));
    await user.click(screen.getByRole('button', { name: 'Copy from a recent round' }));
    await user.click(await screen.findByRole('button', { name: /^Fictional round 7/ }));
    expect(await screen.findByText('Added 2 golfers from Fictional round 7.')).toBeVisible();
    expect(reads.load).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reads.load).mock.calls[0]?.[0]).toBe(quickRound(7).id);
    expect(onCopied).toHaveBeenCalledWith(roster);
    expect(onBusyChange).toHaveBeenCalledWith(true);
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Copy from a recent round' })).toHaveFocus();
    expect(screen.queryByRole('region', { name: 'Copy golfers from' })).not.toBeInTheDocument();
  });

  it('says so when there is no other active Quick round', async () => {
    const user = setupUser();
    const own = { ...quickRound(1), id: currentId };
    const archived = { ...quickRound(2), status: 'archived' as const };
    renderCopy(source([own, archived]));
    await user.click(screen.getByRole('button', { name: 'Copy from a recent round' }));
    expect(await screen.findByText('No other active Quick round to copy golfers from.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Copy golfers from' })).not.toBeInTheDocument();
  });

  it('asks to wait when the service is busy, then lists rounds on the next try', async () => {
    const user = setupUser();
    const reads = source(sevenRounds);
    vi.mocked(reads.list).mockRejectedValueOnce(new PrivateRequestError(429, 'Fictional busy', 30));
    renderCopy(reads);
    await user.click(screen.getByRole('button', { name: 'Copy from a recent round' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load recent rounds. Wait 30 seconds, then try again.");
    await user.click(screen.getByRole('button', { name: 'Copy from a recent round' }));
    await waitFor(() => { expect(screen.getAllByRole('button', { name: /^Fictional round/ })).toHaveLength(5); });
  });

  it('keeps the picker open with the draft untouched when the round cannot be read', async () => {
    const user = setupUser();
    const reads = source(sevenRounds);
    vi.mocked(reads.load).mockRejectedValueOnce(new Error('Fictional lost connection'));
    const { onCopied } = renderCopy(reads);
    await user.click(screen.getByRole('button', { name: 'Copy from a recent round' }));
    await user.click(await screen.findByRole('button', { name: /^Fictional round 7/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load the golfers from Fictional round 7. Try again.");
    expect(onCopied).not.toHaveBeenCalled();
    expect(screen.getByRole('region', { name: 'Copy golfers from' })).toBeVisible();
  });
});
