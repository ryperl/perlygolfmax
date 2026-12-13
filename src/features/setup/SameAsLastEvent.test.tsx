import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import { SameAsLastEvent } from './SameAsLastEvent';

const spring = { name: 'Fictional Spring', playerIds: ['a', 'b'] };

function renderShortcut(load: Parameters<typeof SameAsLastEvent>[0]['load'], onLoaded = vi.fn().mockReturnValue('Added 2 golfers.')) {
  const onBusyChange = vi.fn();
  const onSessionExpired = vi.fn();
  render(<SameAsLastEvent load={load} disabled={false} onLoaded={onLoaded} onBusyChange={onBusyChange}
    onSessionExpired={onSessionExpired} />);
  // Default user-event delays: busy and create assertions read state that settles a tick after each click.
  return { onLoaded, onBusyChange, onSessionExpired, user: userEvent.setup() };
}

describe('same as last event', () => {
  it('reads the previous roster only when tapped, reports busy, and says what was added', async () => {
    const load = vi.fn().mockResolvedValue(spring);
    const { onLoaded, onBusyChange, user } = renderShortcut(load);
    expect(load).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Same as last event' }));
    expect(onLoaded).toHaveBeenCalledWith(spring);
    expect(screen.getByRole('status')).toHaveTextContent('Added 2 golfers.');
    expect(onBusyChange.mock.calls.map(([busy]) => busy as boolean)).toEqual([false, true, false]);
  });

  it('says so when there is no earlier event', async () => {
    const { onLoaded, user } = renderShortcut(() => Promise.resolve(undefined));
    await user.click(screen.getByRole('button', { name: 'Same as last event' }));
    expect(screen.getByRole('status')).toHaveTextContent('No earlier event of yours to copy golfers from.');
    expect(onLoaded).not.toHaveBeenCalled();
  });

  it('explains a failed read and lets the organizer try again', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(spring);
    const { user } = renderShortcut(load);
    await user.click(screen.getByRole('button', { name: 'Same as last event' }));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load the golfers from your last event.");
    await user.click(screen.getByRole('button', { name: 'Same as last event' }));
    expect(screen.getByRole('status')).toHaveTextContent('Added 2 golfers.');
  });

  it.each([
    ['a session error', new SessionExpiredError('Sign in again.')],
    ['an HTTP 401', new PrivateRequestError(401, 'Sign in again.')],
  ])('hands an expired session to the workspace after %s instead of offering a retry', async (_name, failure) => {
    const { onSessionExpired, user } = renderShortcut(() => Promise.reject(failure));
    await user.click(screen.getByRole('button', { name: 'Same as last event' }));
    expect(onSessionExpired).toHaveBeenCalledWith(failure);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
