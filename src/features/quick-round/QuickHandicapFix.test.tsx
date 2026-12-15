import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QuickHandicapFix } from './QuickHandicapFix';
import type { QuickHandicapFixProps } from './QuickHandicapFix';
import { PrivateRequestError } from '../../client/private-request';
import { EventChangedError } from '../../client/events';
import { fictionalId } from '../../client/catalog.test-support';

const golfer = { id: fictionalId(9500), displayName: 'Fictional Sandbagger', handicapIndexValue: '18.4' };
const peer = { id: fictionalId(9501), displayName: 'Fictional Peer', handicapIndexValue: null };
const acknowledged = { eventId: fictionalId(9502), playerId: golfer.id, requestId: fictionalId(9503),
  handicapIndexValue: '12', roundUpdated: true };

function renderFix(onFix: QuickHandicapFixProps['onFix'], disabled = false) {
  return render(<QuickHandicapFix golfers={[golfer, peer]} revision="fictional-revision" disabled={disabled} onFix={onFix} />);
}

/** Opens the fix form for the first golfer and types a new HI. */
function enterFix(value: string) {
  fireEvent.click(screen.getByRole('button', { name: `Fix HI for ${golfer.displayName}` }));
  fireEvent.change(screen.getByLabelText(`New Handicap Index for ${golfer.displayName}`), { target: { value } });
}

describe('Quick round HI fix', () => {
  it('lists each golfer with their HI, keeping an unknown HI distinct from zero', () => {
    renderFix(vi.fn());
    expect(screen.getByText(`${golfer.displayName} · HI 18.4`)).toBeInTheDocument();
    expect(screen.getByText(`${peer.displayName} · HI unknown`)).toBeInTheDocument();
  });

  it('sends the fix with the HI the round showed, then says it applies to the rest of this round and future rounds', async () => {
    const onFix = vi.fn<QuickHandicapFixProps['onFix']>().mockResolvedValue(acknowledged);
    renderFix(onFix);
    enterFix('12');
    fireEvent.click(screen.getByRole('button', { name: 'Save HI' }));
    await screen.findByText(`${golfer.displayName}'s HI is now 12. The rest of this round and their future rounds use it.`);
    expect(onFix).toHaveBeenCalledWith(golfer.id, { handicapIndexValue: '12', expectedHandicapIndexValue: '18.4' },
      expect.any(String), 'fictional-revision', expect.any(AbortSignal));
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('refuses an invalid or unchanged HI without sending anything', () => {
    const onFix = vi.fn<QuickHandicapFixProps['onFix']>();
    renderFix(onFix);
    enterFix('-3');
    fireEvent.submit(screen.getByRole('form', { name: `Fix HI for ${golfer.displayName}` }));
    expect(screen.getByRole('alert')).toHaveTextContent('valid Handicap Index');
    fireEvent.change(screen.getByLabelText(`New Handicap Index for ${golfer.displayName}`), { target: { value: '18.4' } });
    fireEvent.submit(screen.getByRole('form', { name: `Fix HI for ${golfer.displayName}` }));
    expect(screen.getByRole('alert')).toHaveTextContent('already this golfer');
    expect(onFix).not.toHaveBeenCalled();
  });

  it('retries an unconfirmed fix with the same request ID, but starts fresh after a refusal', async () => {
    const onFix = vi.fn<QuickHandicapFixProps['onFix']>()
      .mockRejectedValueOnce(new PrivateRequestError(503, 'Saving could not be confirmed.'))
      .mockRejectedValueOnce(new PrivateRequestError(409, 'This round is finished, so its handicaps stay as they were.'))
      .mockResolvedValueOnce(acknowledged);
    renderFix(onFix);
    enterFix('12');
    fireEvent.click(screen.getByRole('button', { name: 'Save HI' }));
    await screen.findByRole('button', { name: 'Retry HI fix' });
    fireEvent.click(screen.getByRole('button', { name: 'Retry HI fix' }));
    await screen.findByText(/round is finished/);
    fireEvent.click(screen.getByRole('button', { name: 'Save HI' }));
    await waitFor(() => { expect(onFix).toHaveBeenCalledTimes(3); });
    const ids = onFix.mock.calls.map((call) => call[2]);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[1]);
  });

  it('keeps an uncertain fix held when a retry is only refused for quota', async () => {
    const onFix = vi.fn<QuickHandicapFixProps['onFix']>()
      .mockRejectedValueOnce(new PrivateRequestError(503, 'Saving could not be confirmed.'))
      .mockRejectedValueOnce(new PrivateRequestError(429, 'Too many requests.'))
      .mockResolvedValueOnce(acknowledged);
    renderFix(onFix);
    enterFix('12');
    fireEvent.click(screen.getByRole('button', { name: 'Save HI' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry HI fix' }));
    await screen.findByText('Too many requests.');
    expect(screen.getByLabelText(`New Handicap Index for ${golfer.displayName}`)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry HI fix' }));
    await waitFor(() => { expect(onFix).toHaveBeenCalledTimes(3); });
    const ids = new Set(onFix.mock.calls.map((call) => call[2]));
    expect(ids.size).toBe(1);
  });

  it('locks an unconfirmed fix and asks before discarding it, since it may already be saved', async () => {
    const onFix = vi.fn<QuickHandicapFixProps['onFix']>()
      .mockRejectedValueOnce(new PrivateRequestError(503, 'Saving could not be confirmed.'));
    const blocking = vi.fn();
    render(<QuickHandicapFix golfers={[golfer, peer]} revision="fictional-revision" disabled={false} onFix={onFix}
      onBlockingChange={blocking} />);
    enterFix('12');
    expect(blocking).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save HI' }));
    await screen.findByRole('button', { name: 'Retry HI fix' });
    expect(screen.getByLabelText(`New Handicap Index for ${golfer.displayName}`)).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText(/may already be saved; discarding does not undo it/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep fix' }));
    expect(screen.getByRole('button', { name: 'Retry HI fix' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard fix' }));
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(blocking).toHaveBeenLastCalledWith(false);
  });

  it('explains that the saved HI may already be fixed when the round changed while saving', async () => {
    const onFix = vi.fn<QuickHandicapFixProps['onFix']>().mockRejectedValue(new EventChangedError('changed'));
    renderFix(onFix);
    enterFix('12');
    fireEvent.click(screen.getByRole('button', { name: 'Save HI' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('saved HI may already be fixed. Refresh');
  });

  it('keeps every Fix HI button off while the round is busy', () => {
    renderFix(vi.fn(), true);
    for (const button of screen.getAllByRole('button', { name: /Fix HI for/ })) expect(button).toBeDisabled();
  });
});
