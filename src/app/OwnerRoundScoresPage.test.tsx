import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fakeSetup, fictionalId, fictionalWorkspace } from '../client/catalog.test-support';
import { fakeScores, fictionalRoundScores, gameResult } from '../client/scoring.test-support';
import { SessionExpiredError } from '../client/events';
import { OwnerRoundScoresPage } from './OwnerRoundScoresPage';

function fixture() {
  const first = fictionalWorkspace.rounds[0];
  if (!first) throw new Error('Missing fictional round.');
  const second = { ...first, id: fictionalId(71), name: 'Fictional second round', startDate: '2026-01-01' };
  const workspace = { ...fictionalWorkspace, rounds: [{ ...first, startDate: '2026-01-02' }, second] };
  const setup = fakeSetup();
  const scores = fakeScores();
  const round = (id: string) => ({ ...fictionalRoundScores, roundId: id, roundName: id === second.id ? second.name : first.name });
  vi.mocked(setup.load).mockResolvedValue(workspace);
  vi.mocked(scores.load).mockImplementation((_event, id) => Promise.resolve(round(id)));
  vi.mocked(scores.saveGames).mockImplementation((_event, id, games, etag, requestId) => Promise.resolve(gameResult(games, etag, requestId, round(id))));
  const props = { setup, scores, eventId: workspace.event.id, roundId: first.id, onSessionExpired: vi.fn() };
  return { props, second, ...render(<OwnerRoundScoresPage {...props} />) };
}

describe('owner round navigation', () => {
  it('offers explicit correction tools only after scoring and blocks them for unsaved strokes without preloading private inputs', async () => {
    const setup = fakeSetup();
    const scores = fakeScores();
    const workspace = { ...fictionalWorkspace, rounds: fictionalWorkspace.rounds.map((round) => ({ ...round, scoringStarted: true })) };
    const first = workspace.rounds[0];
    if (!first) throw new Error('Missing fictional round');
    vi.mocked(setup.load).mockResolvedValue(workspace);
    const corrections = { load: vi.fn(), save: vi.fn() };
    const props = { setup, scores, corrections, eventId: workspace.event.id, roundId: first.id, onSessionExpired: vi.fn() };
    const view = render(<OwnerRoundScoresPage {...props} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    const trigger = screen.getByRole('button', { name: 'Correct saved handicap, tees or groups' });
    expect(trigger).toBeEnabled();
    expect(corrections.load).not.toHaveBeenCalled();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Fictional Player 1 score' }), { target: { value: '6' } });
    expect(trigger).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Discard unsaved scores' }));
    expect(trigger).toBeEnabled();
    const readonly = fakeSetup();
    vi.mocked(readonly.load).mockResolvedValue({ ...workspace, event: { ...workspace.event, role: 'viewer' } });
    view.rerender(<OwnerRoundScoresPage {...props} setup={readonly} />);
    await screen.findByRole('textbox', { name: 'Fictional Player 1 score' });
    expect(screen.queryByRole('button', { name: 'Correct saved handicap, tees or groups' })).not.toBeInTheDocument();
    expect(corrections.load).not.toHaveBeenCalled();
  });
  it('orders saved rounds by date, retains Games across a switch, and blocks leaving unsaved game settings', async () => {
    const f = fixture();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    const picker = screen.getByLabelText('Round');
    const firstTone = picker.closest('[data-round-tone]')?.getAttribute('data-round-tone');
    expect(firstTone).toBeTruthy();
    expect(within(picker).getAllByRole('option').map((option) => option.textContent))
      .toEqual([f.second.name, fictionalWorkspace.rounds[0]?.name]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Games' }));
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    expect(picker).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancel editing' }));
    expect(picker).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    await screen.findByText('Game settings saved.');
    expect(picker).toBeEnabled();
    await user.selectOptions(picker, f.second.id);
    expect(window.location.hash).toBe(`#organizer?event=${f.props.eventId}&round=${f.second.id}`);
    f.rerender(<OwnerRoundScoresPage {...f.props} roundId={f.second.id} />);
    await screen.findByRole('heading', { name: `Games · ${f.second.name}` });
    expect(screen.getByLabelText('Round').closest('[data-round-tone]')?.getAttribute('data-round-tone')).not.toBe(firstTone);
    expect(screen.getByRole('button', { name: 'Add game' })).toBeEnabled();
    expect(f.props.setup.load).toHaveBeenCalledOnce();
    expect(f.props.scores.load).toHaveBeenLastCalledWith(f.props.eventId, f.second.id, expect.any(AbortSignal));
  });

  it('blocks round switching for score drafts and in-flight reads without losing drafts when changing views', async () => {
    const f = fixture();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    const field = screen.getByRole('textbox', { name: 'Fictional Player 1 score' });
    fireEvent.change(field, { target: { value: '6' } });
    await user.click(screen.getByRole('button', { name: 'Scorecards' }));
    expect(screen.getByLabelText('Round')).toBeDisabled();
    expect(screen.getByLabelText('Round')).toBeVisible();
    expect(screen.getByLabelText('Round').closest('details')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    expect(screen.getByRole('textbox', { name: 'Fictional Player 1 score' })).toHaveValue('6');
    await user.click(screen.getByRole('button', { name: 'Discard unsaved scores' }));
    expect(screen.getByRole('button', { name: 'Games' })).toBeVisible();
    expect(screen.getByLabelText('Round')).toBeEnabled();
    let finish: (() => void) | undefined;
    vi.mocked(f.props.scores.load).mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => { resolve(fictionalRoundScores); };
    }));
    await user.click(screen.getByRole('button', { name: 'Refresh saved round' }));
    expect(screen.getByLabelText('Round')).toBeDisabled();
    await act(async () => { finish?.(); await Promise.resolve(); });
    await waitFor(() => { expect(screen.getByLabelText('Round')).toBeEnabled(); });
    expect(f.props.scores.save).not.toHaveBeenCalled();
  });

  it('does not fetch scores for a missing saved round and surfaces workspace failures', async () => {
    const f = fixture();
    f.rerender(<OwnerRoundScoresPage {...f.props} roundId={fictionalId(999)} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('no longer available');
    expect(f.props.scores.load).not.toHaveBeenCalled();
    const replacement = fakeSetup();
    vi.mocked(replacement.load).mockRejectedValue(new SessionExpiredError('Fictional workspace expired.'));
    f.rerender(<OwnerRoundScoresPage {...f.props} setup={replacement} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Fictional workspace expired.');
    expect(f.props.onSessionExpired).toHaveBeenCalledWith('Fictional workspace expired.');
  });

  it('keeps the picker blocked until a game save is acknowledged and recovers a failed workspace read explicitly', async () => {
    const f = fixture();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Games' }));
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    let acknowledge: (() => void) | undefined;
    vi.mocked(f.props.scores.saveGames).mockImplementationOnce((_event, id, games, etag, requestId) =>
      new Promise((resolve) => { acknowledge = () => { resolve(gameResult(games, etag, requestId, { ...fictionalRoundScores, roundId: id })); }; }));
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    expect(screen.getByLabelText('Round')).toBeDisabled();
    await act(async () => { acknowledge?.(); await Promise.resolve(); });
    await screen.findByText('Game settings saved.');
    expect(screen.getByLabelText('Round')).toBeEnabled();
    const replacement = fakeSetup();
    vi.mocked(replacement.load).mockRejectedValueOnce(new Error('Fictional temporary failure.')).mockResolvedValue(fictionalWorkspace);
    f.rerender(<OwnerRoundScoresPage {...f.props} setup={replacement} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Fictional temporary failure.');
    await user.click(screen.getByRole('button', { name: 'Retry saved rounds' }));
    await screen.findByRole('heading', { name: /Games ·/ });
    expect(replacement.load).toHaveBeenCalledTimes(2);
    expect(f.props.onSessionExpired).not.toHaveBeenCalled();
  });
});

describe('owner Games tab', () => {
  function mount(canEditSetup: boolean) {
    const setup = fakeSetup();
    const scores = fakeScores();
    const first = fictionalWorkspace.rounds[0];
    if (!first) throw new Error('Missing fictional round');
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    render(<OwnerRoundScoresPage setup={setup} scores={scores} eventId={fictionalWorkspace.event.id} roundId={first.id}
      onSessionExpired={vi.fn()} canEditSetup={canEditSetup} />);
    return first.id;
  }

  it('links an organizer who can open setup to the round\'s Games step', async () => {
    const roundId = mount(true);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Games' }));
    const link = screen.getByRole('link', { name: 'Edit games' });
    expect(link.getAttribute('href')).toContain('step=games');
    expect(link.getAttribute('href')).toContain(`setupRound=${roundId}`);
    expect(screen.queryByRole('button', { name: 'Add game' })).not.toBeInTheDocument();
  });

  it('keeps game settings on the scoring page when setup is not available to this organizer', async () => {
    mount(false);
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Games' }));
    expect(screen.getByRole('button', { name: 'Add game' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Edit games' })).not.toBeInTheDocument();
  });
});
