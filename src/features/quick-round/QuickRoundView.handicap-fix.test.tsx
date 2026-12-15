import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuickRoundClient } from '../../client/quick-round';
import { QuickRoundView } from './QuickRoundView';
import { quickSource } from './quick-round.test-support';

beforeEach(() => { window.history.replaceState(null, '', '#events?quick=1'); });

/** A saved Quick round whose player directory advertises the HI fix, as the current API does. */
async function savedRoundWithFix() {
  const source = quickSource();
  const page = await source.client.players(new AbortController().signal);
  vi.mocked(source.client.players).mockResolvedValue({ ...page, quickHandicapFix: true });
  return source;
}

describe('Quick round HI fix on the round screen', () => {
  it('stays hidden when the API does not advertise the fix', async () => {
    const source = quickSource();
    const fix = vi.fn<NonNullable<QuickRoundClient['fixHandicapIndex']>>();
    render(<QuickRoundView client={{ ...source.client, fixHandicapIndex: fix }} scores={source.scores}
      eventId={source.workspace.event.id} />);
    await screen.findAllByText('Fictional Player 1');
    expect(screen.queryByRole('heading', { name: 'Handicaps' })).not.toBeInTheDocument();
  });

  it('fixes a saved golfer against the round revision and reloads the round', async () => {
    const source = await savedRoundWithFix();
    const round = source.workspace.rounds[0];
    const golfer = round?.players[0];
    if (!golfer) throw new Error('Missing fictional golfer');
    const fix = vi.fn<NonNullable<QuickRoundClient['fixHandicapIndex']>>().mockImplementation(
      (eventId, playerId, _etag, requestId, input) => Promise.resolve({
        eventId, playerId, requestId, handicapIndexValue: input.handicapIndexValue, roundUpdated: false,
      }));
    render(<QuickRoundView client={{ ...source.client, fixHandicapIndex: fix }} scores={source.scores}
      eventId={source.workspace.event.id} />);
    await screen.findByRole('heading', { name: 'Handicaps' });
    const loadsBefore = vi.mocked(source.client.load).mock.calls.length;
    const [first] = screen.getAllByRole('button', { name: `Fix HI for ${golfer.displayName}` });
    if (!first) throw new Error('Missing Fix HI button');
    fireEvent.click(first);
    fireEvent.change(screen.getByLabelText(`New Handicap Index for ${golfer.displayName}`), { target: { value: '7.2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save HI' }));
    await screen.findByText(/HI is now 7.2. This round and their future rounds use it./);
    expect(fix).toHaveBeenCalledWith(source.workspace.event.id, golfer.playerId, source.workspace.etag, expect.any(String),
      { handicapIndexValue: '7.2', expectedHandicapIndexValue: golfer.handicapIndexValue ?? null }, expect.any(AbortSignal));
    await waitFor(() => { expect(vi.mocked(source.client.load).mock.calls.length).toBeGreaterThan(loadsBefore); });
  });

  it('holds the other setup steps while a fix form is open', async () => {
    const source = await savedRoundWithFix();
    const fix = vi.fn<NonNullable<QuickRoundClient['fixHandicapIndex']>>();
    render(<QuickRoundView client={{ ...source.client, fixHandicapIndex: fix }} scores={source.scores}
      eventId={source.workspace.event.id} />);
    await screen.findByRole('heading', { name: 'Handicaps' });
    const course = screen.getByRole('button', { name: /^\d\. Course/ });
    expect(course).toBeEnabled();
    const [first] = screen.getAllByRole('button', { name: /^Fix HI for/ });
    if (!first) throw new Error('Missing Fix HI button');
    fireEvent.click(first);
    expect(course).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => { expect(course).toBeEnabled(); });
  });

  it('asks for a setup review when someone else changed the round while the fix saved', async () => {
    const source = await savedRoundWithFix();
    const golfer = source.workspace.rounds[0]?.players[0];
    if (!golfer) throw new Error('Missing fictional golfer');
    const fix = vi.fn<NonNullable<QuickRoundClient['fixHandicapIndex']>>().mockImplementation(
      (eventId, playerId, _etag, requestId, input) => {
        // Another visitor renamed the round between this fix and the reload.
        vi.mocked(source.client.load).mockResolvedValue({ ...source.workspace, etag: 'quick-workspace-v9',
          event: { ...source.workspace.event, name: 'Fictional renamed outing' } });
        return Promise.resolve({ eventId, playerId, requestId, handicapIndexValue: input.handicapIndexValue,
          roundUpdated: false });
      });
    render(<QuickRoundView client={{ ...source.client, fixHandicapIndex: fix }} scores={source.scores}
      eventId={source.workspace.event.id} />);
    await screen.findByRole('heading', { name: 'Handicaps' });
    const [first] = screen.getAllByRole('button', { name: `Fix HI for ${golfer.displayName}` });
    if (!first) throw new Error('Missing Fix HI button');
    fireEvent.click(first);
    fireEvent.change(screen.getByLabelText(`New Handicap Index for ${golfer.displayName}`), { target: { value: '7.2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save HI' }));
    expect(await screen.findByText(/HI fixed, but shared setup changed/)).toBeInTheDocument();
  });
});
