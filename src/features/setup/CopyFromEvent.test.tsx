import { act, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import type { EventSummary } from '../../domain/events';
import { setupUser } from '../../test/user-event';
import { CopyFromEvent } from './CopyFromEvent';
import type { EarlierEventRoster, EarlierEventSource } from './earlier-events';

function event(id: string, overrides: Partial<EventSummary> = {}): EventSummary {
  return { id, name: `Fictional ${id}`, role: 'owner', status: 'active', etag: 'e', createdAt: '2026-01-01T00:00:00Z',
    ...overrides };
}

const current = event('current', { startDate: '2026-07-01' });
const fall = event('fall', { name: 'Fictional Fall', startDate: '2026-06-20' });
const spring = event('spring', { name: 'Fictional Spring', startDate: '2026-04-04', status: 'archived' });
const fallRoster: EarlierEventRoster = { name: 'Fictional Fall', playerIds: ['a', 'b'], roundGroups: [] };

function fakeSource(events: readonly EventSummary[] = [spring, fall, current]): EarlierEventSource {
  return {
    list: vi.fn<EarlierEventSource['list']>().mockResolvedValue(events),
    load: vi.fn<EarlierEventSource['load']>().mockResolvedValue(fallRoster),
  };
}

function renderPicker(source: EarlierEventSource) {
  const onCopied = vi.fn<(roster: EarlierEventRoster, withFoursomes: boolean) => string>()
    .mockReturnValue('Added 2 golfers.');
  const onBusyChange = vi.fn<(busy: boolean) => void>();
  const onSessionExpired = vi.fn<(failure: Error) => void>();
  const { rerender } = render(<CopyFromEvent current={current} source={source} disabled={false} onCopied={onCopied}
    onBusyChange={onBusyChange} onSessionExpired={onSessionExpired} />);
  return { onCopied, onBusyChange, onSessionExpired, rerender, user: setupUser() };
}

function trigger() {
  return screen.getByRole('button', { name: 'Copy from an earlier event' });
}

function picker() {
  return screen.getByRole('region', { name: 'Copy golfers from' });
}

describe('copy from an earlier event', () => {
  it('reads nothing until tapped, then lists earlier events latest first with focus on the latest', async () => {
    const source = fakeSource();
    const { user } = renderPicker(source);
    expect(source.list).not.toHaveBeenCalled();
    await user.click(trigger());
    const choices = within(picker()).getAllByRole('button', { name: /^Fictional / });
    expect(choices.map((choice) => choice.textContent)).toEqual([
      'Fictional FallJune 20, 2026 · Latest', 'Fictional SpringApril 4, 2026 · Archived']);
    expect(choices[0]).toHaveFocus();
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(source.load).not.toHaveBeenCalled();
  });

  it('copies the picked event\'s golfers, says what was added, and closes the picker', async () => {
    const source = fakeSource();
    const { onCopied, onBusyChange, user } = renderPicker(source);
    await user.click(trigger());
    await user.click(within(picker()).getByRole('button', { name: /^Fictional Fall/ }));
    expect(source.load).toHaveBeenCalledWith('fall', expect.any(AbortSignal));
    expect(onCopied).toHaveBeenCalledWith(fallRoster, false);
    expect(await screen.findByText('Added 2 golfers.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Copy golfers from' })).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    await waitFor(() => { expect(onBusyChange).toHaveBeenLastCalledWith(false); });
    expect(onBusyChange).toHaveBeenCalledWith(true);
  });

  it('copies foursomes too when asked', async () => {
    const { onCopied, user } = renderPicker(fakeSource());
    await user.click(trigger());
    await user.click(within(picker()).getByRole('checkbox', { name: 'Also copy foursomes' }));
    await user.click(within(picker()).getByRole('button', { name: /^Fictional Spring/ }));
    expect(onCopied).toHaveBeenCalledWith(fallRoster, true);
  });

  it('reads the event list once, however often the picker opens', async () => {
    const source = fakeSource();
    const { user } = renderPicker(source);
    await user.click(trigger());
    await user.click(within(picker()).getByRole('button', { name: 'Cancel' }));
    expect(trigger()).toHaveFocus();
    await user.click(trigger());
    expect(within(picker()).getAllByRole('button', { name: /^Fictional / })).toHaveLength(2);
    expect(source.list).toHaveBeenCalledOnce();
  });

  it('shows five events at first and the rest one tap away', async () => {
    const many = Array.from({ length: 7 }, (_, index) =>
      event(`e${String(index)}`, { startDate: `2026-0${String(index + 1)}-01` }));
    const { user } = renderPicker(fakeSource([...many, current]));
    await user.click(trigger());
    expect(within(picker()).getAllByRole('button', { name: /^Fictional / })).toHaveLength(5);
    await user.click(within(picker()).getByRole('button', { name: 'Show 2 more' }));
    const all = within(picker()).getAllByRole('button', { name: /^Fictional / });
    expect(all).toHaveLength(7);
    expect(all[5]).toHaveFocus();
  });

  it('says so when there is no earlier event, without opening the picker', async () => {
    const { user } = renderPicker(fakeSource([current, event('later', { startDate: '2026-09-01' })]));
    await user.click(trigger());
    expect(screen.getByRole('status')).toHaveTextContent('No earlier event of yours to copy golfers from.');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('says so in the open picker when a save during the read leaves no earlier event', async () => {
    let finishList: (events: readonly EventSummary[]) => void = () => undefined;
    const source = fakeSource();
    vi.mocked(source.list).mockReturnValue(new Promise((resolve) => { finishList = resolve; }));
    const { onCopied, onBusyChange, onSessionExpired, rerender, user } = renderPicker(source);
    await user.click(trigger());
    // The organizer saves an earlier start date while the list is still loading.
    const movedEarlier = { ...current, startDate: '2026-01-01' };
    rerender(<CopyFromEvent current={movedEarlier} source={source} disabled={false} onCopied={onCopied}
      onBusyChange={onBusyChange} onSessionExpired={onSessionExpired} />);
    await act(async () => { finishList([spring, fall, current]); await Promise.resolve(); });
    expect(within(picker()).getByText('No earlier event of yours to copy golfers from.')).toBeVisible();
    expect(within(picker()).queryAllByRole('button', { name: /^Fictional / })).toHaveLength(0);
  });

  it('explains a failed event list and lets the organizer try again', async () => {
    const source = fakeSource();
    vi.mocked(source.list).mockRejectedValueOnce(new Error('offline'));
    const { user } = renderPicker(source);
    await user.click(trigger());
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your events. Try again.");
    await user.click(trigger());
    expect(within(picker()).getAllByRole('button', { name: /^Fictional / })).toHaveLength(2);
  });

  it('keeps the picker open after a failed read so another tap can retry', async () => {
    const source = fakeSource();
    vi.mocked(source.load).mockRejectedValueOnce(new Error('offline'));
    const { onCopied, user } = renderPicker(source);
    await user.click(trigger());
    await user.click(within(picker()).getByRole('button', { name: /^Fictional Fall/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load the golfers from Fictional Fall.");
    expect(onCopied).not.toHaveBeenCalled();
    await user.click(within(picker()).getByRole('button', { name: /^Fictional Fall/ }));
    expect(onCopied).toHaveBeenCalledOnce();
  });

  it.each([
    ['a session error', new SessionExpiredError('Sign in again.')],
    ['an HTTP 401', new PrivateRequestError(401, 'Sign in again.')],
  ])('hands an expired session to the workspace after %s instead of offering a retry', async (_name, failure) => {
    const source = fakeSource();
    vi.mocked(source.list).mockRejectedValueOnce(failure);
    const { onSessionExpired, user } = renderPicker(source);
    await user.click(trigger());
    await waitFor(() => { expect(onSessionExpired).toHaveBeenCalledWith(failure); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
