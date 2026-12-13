import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fictionalId, fictionalVersion } from '../../client/catalog.test-support';
import type { EventSummary } from '../../domain/events';
import { setupUser, type TestUser } from '../../test/user-event';
import { QuickRoundView } from './QuickRoundView';
import { quickSource } from './quick-round.test-support';
import type { QuickRoundSource } from './recent-quick-rounds';

beforeEach(() => { window.history.replaceState(null, '', '#events?quick=1'); });

const lastFriday: EventSummary = { id: fictionalId(60), name: 'Fictional Friday nine', role: 'viewer',
  status: 'active', quickRound: true, etag: 'quick-v1', createdAt: '2026-12-11T15:00:00Z', startDate: '2026-12-11' };

/** Last Friday's foursome: three golfers still in the directory and one (99) archived since. */
function recentRounds(): QuickRoundSource {
  return {
    list: vi.fn<QuickRoundSource['list']>().mockResolvedValue([lastFriday]),
    load: vi.fn<QuickRoundSource['load']>().mockResolvedValue({ name: lastFriday.name,
      playerIds: [fictionalId(3), fictionalId(1), fictionalId(99), fictionalId(2)] }),
  };
}

/** A new round with a course and tee chosen, on the Players step. */
async function newRoundOnPlayers(user: TestUser) {
  const course = await screen.findByRole('combobox', { name: 'Course' });
  await user.type(screen.getByLabelText('Round / event name'), 'Fictional Saturday');
  await user.selectOptions(course, fictionalVersion.courseId);
  await screen.findByRole('option', { name: 'Fictional Teal / Fictional A / 9 holes' });
  await user.selectOptions(screen.getByLabelText('Default tee'), '901');
  await user.click(screen.getByRole('button', { name: 'Next: Players' }));
}

describe('Quick round: copy golfers from a recent round', () => {
  it('adds the round\'s pickable golfers as one group, notes the archived one, and saves nothing', async () => {
    const user = setupUser();
    const source = quickSource();
    const reads = recentRounds();
    render(<QuickRoundView {...source} recentRounds={reads} />);
    await newRoundOnPlayers(user);
    expect(reads.list).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Copy from a recent round' }));
    await user.click(await screen.findByRole('button', { name: /^Fictional Friday nine/ }));
    expect(await screen.findByText('Added 3 golfers from Fictional Friday nine. 1 golfer from that round is no '
      + 'longer available to pick. Round setup is not saved yet.')).toBeVisible();
    const group = screen.getByRole('region', { name: 'Group 1' });
    expect(within(group).getAllByRole('listitem').map((item) => item.firstChild?.textContent))
      .toEqual(['Fictional Player 3', 'Fictional Player 1', 'Fictional Player 2']);
    expect(screen.queryByRole('region', { name: 'Group 2' })).not.toBeInTheDocument();
    expect(screen.getByText('Golfers').querySelector('span')).toHaveTextContent('(3)');
    expect(reads.load).toHaveBeenCalledTimes(1);
    expect(source.client.create).not.toHaveBeenCalled();
    expect(source.client.save).not.toHaveBeenCalled();
  });

  it('copies again without adding anyone twice', async () => {
    const user = setupUser();
    const source = quickSource();
    const reads = recentRounds();
    render(<QuickRoundView {...source} recentRounds={reads} />);
    await newRoundOnPlayers(user);
    const trigger = screen.getByRole('button', { name: 'Copy from a recent round' });
    await user.click(trigger);
    await user.click(await screen.findByRole('button', { name: /^Fictional Friday nine/ }));
    await screen.findByText(/^Added 3 golfers/);
    await user.click(trigger);
    await user.click(await screen.findByRole('button', { name: /^Fictional Friday nine/ }));
    expect(await screen.findByText(/^Everyone else from Fictional Friday nine is already in this round\./)).toBeVisible();
    expect(within(screen.getByRole('region', { name: 'Group 1' })).getAllByRole('listitem')).toHaveLength(3);
    expect(reads.list).toHaveBeenCalledTimes(1);
  });

  it('holds Start scoring while the picked round is read', async () => {
    const user = setupUser();
    const source = quickSource();
    const reads = recentRounds();
    let finish: (() => void) | undefined;
    vi.mocked(reads.load).mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => { resolve({ name: lastFriday.name, playerIds: [fictionalId(1)] }); };
    }));
    render(<QuickRoundView {...source} recentRounds={reads} />);
    await newRoundOnPlayers(user);
    await user.click(screen.getByRole('button', { name: 'Add golfers' }));
    await user.click(screen.getByLabelText('Fictional Player 2', { exact: true }));
    const start = screen.getByRole('button', { name: 'Start scoring' });
    await waitFor(() => { expect(start).toBeEnabled(); });
    await user.click(screen.getByRole('button', { name: 'Copy from a recent round' }));
    await user.click(await screen.findByRole('button', { name: /^Fictional Friday nine/ }));
    expect(start).toBeDisabled();
    finish?.();
    await screen.findByText(/^Added 1 golfer from Fictional Friday nine\./);
    await waitFor(() => { expect(start).toBeEnabled(); });
  });

  it('holds Archive on a saved round while the picked round is read', async () => {
    const user = setupUser();
    const source = quickSource();
    const reads = recentRounds();
    let finish: (() => void) | undefined;
    vi.mocked(reads.load).mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => { resolve({ name: lastFriday.name, playerIds: [] }); };
    }));
    // Archive shows only for an event flagged as a Quick round.
    vi.mocked(source.client.load).mockResolvedValue({ ...source.workspace,
      event: { ...source.workspace.event, quickRound: true } });
    render(<QuickRoundView {...source} client={{ ...source.client, archive: vi.fn() }}
      eventId={source.workspace.event.id} recentRounds={reads} />);
    const archive = await screen.findByRole('button', { name: /^Archive Quick round/ });
    await waitFor(() => { expect(archive).toBeEnabled(); });
    await user.click(screen.getByRole('button', { name: 'Copy from a recent round' }));
    await user.click(await screen.findByRole('button', { name: /^Fictional Friday nine/ }));
    expect(archive).toBeDisabled();
    finish?.();
    await screen.findByText('Fictional Friday nine has no golfers to copy.');
    await waitFor(() => { expect(archive).toBeEnabled(); });
  });

  it('cannot copy into a round whose golfers are locked by scoring', async () => {
    const source = quickSource();
    vi.mocked(source.client.load).mockResolvedValue({ ...source.workspace,
      rounds: source.workspace.rounds.map((round) => ({ ...round, scoringStarted: true })) });
    const reads = recentRounds();
    render(<QuickRoundView {...source} eventId={source.workspace.event.id} recentRounds={reads} />);
    await screen.findByText(/Golfers and groups are locked/);
    expect(screen.getByRole('button', { name: 'Copy from a recent round' })).toBeDisabled();
    expect(reads.list).not.toHaveBeenCalled();
  });
});
