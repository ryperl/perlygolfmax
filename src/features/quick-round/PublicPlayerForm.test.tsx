import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PublicPlayerForm } from './PublicPlayerForm';
import { PrivateRequestError } from '../../client/private-request';
import { fictionalId } from '../../client/catalog.test-support';
import type { QuickRoundClient } from '../../client/quick-round';

const input = { displayName: 'Fictional New Golfer', handicapIndexValue: '+0.4' };
function open() {
  fireEvent.click(screen.getByRole('button', { name: 'New player' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: input.displayName } });
  fireEvent.change(screen.getByLabelText('GHIN Handicap Index (as entered)'), { target: { value: input.handicapIndexValue } });
}

describe('public create-only player form', () => {
  it('retains a pending creation while availability changes and acknowledges through the latest callback', async () => {
    let confirm: (() => void) | undefined;
    const create = vi.fn<NonNullable<QuickRoundClient['createPlayer']>>().mockImplementation((_input, _id, signal) => new Promise((resolve) => {
      confirm = () => { expect(signal.aborted).toBe(false); resolve({ id: fictionalId(983), ...input }); };
    }));
    const first = vi.fn(), latest = vi.fn(), blocked = vi.fn();
    const view = render(<PublicPlayerForm create={create} disabled={false} onCreated={first} onBlockingChange={blocked} />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Create player' }));
    await waitFor(() => { expect(confirm).toBeDefined(); });
    view.rerender(<PublicPlayerForm create={create} disabled available={false} onCreated={latest} onBlockingChange={blocked} />);
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(screen.getByLabelText('Name')).toHaveValue(input.displayName);
    expect(screen.queryByRole('button', { name: 'New player' })).not.toBeInTheDocument();
    await act(() => Promise.resolve(confirm?.()));
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledWith({ id: fictionalId(983), ...input });
    expect(create).toHaveBeenCalledOnce();
  });
  it('requires both fields and acknowledges creation separately from round saving', async () => {
    const create = vi.fn<NonNullable<QuickRoundClient['createPlayer']>>().mockResolvedValue({ id: fictionalId(980), ...input });
    const onCreated = vi.fn(), blocked = vi.fn();
    render(<PublicPlayerForm create={create} disabled={false} onCreated={onCreated} onBlockingChange={blocked} />);
    fireEvent.click(screen.getByRole('button', { name: 'New player' }));
    expect(screen.getByRole('heading', { name: 'New shared player' })).toHaveFocus();
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
    fireEvent.submit(screen.getByRole('form', { name: 'Create shared player' }));
    expect(create).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: input.displayName } });
    fireEvent.change(screen.getByLabelText('GHIN Handicap Index (as entered)'), { target: { value: input.handicapIndexValue } });
    fireEvent.click(screen.getByRole('button', { name: 'Create player' }));
    await waitFor(() => { expect(onCreated).toHaveBeenCalledWith({ id: fictionalId(980), ...input }); });
    expect(create.mock.calls[0]?.[0]).toEqual(input);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The form reports "not blocking" from an effect after it closes, which can land a moment later on slow machines.
    await waitFor(() => { expect(blocked).toHaveBeenLastCalledWith(false); });
  });

  it('keeps exact uncertain attempts through retry quota failure, warns on close/navigation, and confirms one creation', async () => {
    const create = vi.fn<NonNullable<QuickRoundClient['createPlayer']>>()
      .mockRejectedValueOnce(new Error('Fictional lost acknowledgement'))
      .mockRejectedValueOnce(new PrivateRequestError(429, 'Fictional quota'))
      .mockResolvedValueOnce({ id: fictionalId(981), ...input });
    const onCreated = vi.fn();
    render(<PublicPlayerForm create={create} disabled={false} onCreated={onCreated} onBlockingChange={vi.fn()} />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Create player' }));
    await screen.findByRole('button', { name: 'Retry player creation' });
    expect(screen.getByLabelText('Name')).toBeDisabled();
    expect(screen.getByLabelText('GHIN Handicap Index (as entered)')).toHaveValue('+0.4');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel new player' }));
    expect(screen.getByText(/Discard these entries/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Keep entries' }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const hash = window.location.hash;
    act(() => {
      window.history.replaceState(null, '', '#events?choose=1');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('unconfirmed creation'));
    expect(window.location.hash).toBe(hash);
    confirm.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Retry player creation' }));
    await waitFor(() => { expect(create).toHaveBeenCalledTimes(2); expect(screen.getByRole('button', { name: 'Retry player creation' })).toBeEnabled(); });
    expect(screen.getByLabelText('Name')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry player creation' }));
    await waitFor(() => { expect(onCreated).toHaveBeenCalledOnce(); });
    expect(create.mock.calls.map((call) => call[1])).toEqual(Array(3).fill(create.mock.calls[0]?.[1]));
    expect(create.mock.calls.map((call) => call[0])).toEqual([input, input, input]);
  });

  it('allows editing a known pre-write rejection with a fresh identity, without discarding fields', async () => {
    const create = vi.fn<NonNullable<QuickRoundClient['createPlayer']>>()
      .mockRejectedValueOnce(new PrivateRequestError(400, 'Fictional validation'))
      .mockResolvedValueOnce({ id: fictionalId(982), ...input, handicapIndexValue: '0' });
    render(<PublicPlayerForm create={create} disabled={false} onCreated={vi.fn()} onBlockingChange={vi.fn()} />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Create player' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Name')).toHaveValue(input.displayName);
    expect(screen.getByLabelText('Name')).toBeEnabled();
    fireEvent.change(screen.getByLabelText('GHIN Handicap Index (as entered)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Retry player creation' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); });
    expect(create.mock.calls[0]?.[1]).not.toBe(create.mock.calls[1]?.[1]);
  });

  describe('saved golfers with a similar name', () => {
    const saved = [
      { id: fictionalId(990), displayName: 'Fictional New Golfer', handicapIndexValue: '8.1' },
      { id: fictionalId(991), displayName: 'Fictional Other Person', handicapIndexValue: null },
    ];

    it('offers a matching saved golfer to pick instead of creating a duplicate', () => {
      const create = vi.fn<NonNullable<QuickRoundClient['createPlayer']>>();
      const onPickExisting = vi.fn();
      render(<PublicPlayerForm create={create} disabled={false} savedPlayers={saved} onCreated={vi.fn()}
        onPickExisting={onPickExisting} onBlockingChange={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'New player' }));
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'fictional new' } });
      expect(screen.getByRole('button', { name: 'Use Fictional New Golfer (HI 8.1)' })).toBeVisible();
      expect(screen.queryByText(/Fictional Other Person/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Use Fictional New Golfer (HI 8.1)' }));
      expect(onPickExisting).toHaveBeenCalledWith(saved[0]);
      expect(create).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // Focus goes back to the control the golfer opened, not to the page.
      expect(screen.getByRole('button', { name: 'New player' })).toHaveFocus();
    });

    it('requires an explicit different-person step before creating a golfer with a matching name', async () => {
      const create = vi.fn<NonNullable<QuickRoundClient['createPlayer']>>().mockResolvedValue({ id: fictionalId(992), ...input });
      render(<PublicPlayerForm create={create} disabled={false} savedPlayers={saved} onCreated={vi.fn()} onBlockingChange={vi.fn()} />);
      open();
      const submit = screen.getByRole('button', { name: 'Create player' });
      expect(submit).toBeDisabled();
      fireEvent.click(screen.getByLabelText(`${input.displayName} is a different person from these saved golfers`));
      expect(submit).toBeEnabled();
      // Changing the name asks again, since the match list may have changed.
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Fictional New Golfer Two' } });
      expect(screen.getByRole('button', { name: 'Create player' })).toBeDisabled();
      fireEvent.click(screen.getByLabelText('Fictional New Golfer Two is a different person from these saved golfers'));
      fireEvent.click(screen.getByRole('button', { name: 'Create player' }));
      await waitFor(() => { expect(create).toHaveBeenCalledOnce(); });
    });

    it('creates without the extra step when no saved golfer matches', async () => {
      const create = vi.fn<NonNullable<QuickRoundClient['createPlayer']>>().mockResolvedValue({ id: fictionalId(993), ...input });
      const unrelated = [{ id: fictionalId(994), displayName: 'Fictional Other Person', handicapIndexValue: null }];
      render(<PublicPlayerForm create={create} disabled={false} savedPlayers={unrelated} onCreated={vi.fn()} onBlockingChange={vi.fn()} />);
      open();
      expect(screen.queryByRole('region', { name: 'Saved golfers with a similar name' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Create player' }));
      await waitFor(() => { expect(create).toHaveBeenCalledOnce(); });
    });
  });
});
