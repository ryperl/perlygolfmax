import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventChangedError, SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import { fictionalChange, fictionalRoundScores, scoreResult } from '../../client/scoring.test-support';
import { fictionalId } from '../../client/catalog.test-support';
import type { RoundScores, ScoreWriteResult } from '../../domain/scoring';
import { maximumExactHoleStrokes } from '../../domain/scoring';
import { OwnerScoresView } from './OwnerScoresView';
import { deferred, memoryScores } from './scoring.test-support';
import { mixedTeeRound } from './tees.test-support';
import { fictionalKpRound } from '../kp/kp.test-support';
import type { ScoresClient } from '../../client/scoring';

function row(number = 1) {
  return within(screen.getByRole('article', { name: `Fictional Player ${String(number)} scorecard` }));
}
function input(number = 1) {
  const field = row(number).getByRole('textbox');
  if (!(field instanceof HTMLInputElement)) throw new Error('Missing fictional score input');
  return field;
}
async function enter(user: ReturnType<typeof userEvent.setup>, text: string, player = 1) {
  await user.clear(input(player));
  if (text) await user.type(input(player), text);
}
async function fourScores(user: ReturnType<typeof userEvent.setup>) {
  for (let player = 1; player <= 4; player++) await enter(user, '4', player);
}
function mount(store = memoryScores()) {
  const onSessionExpired = vi.fn();
  return { ...store, onSessionExpired, ...render(<OwnerScoresView client={store.client} eventId={fictionalRoundScores.eventId}
    roundId={fictionalRoundScores.roundId} onSessionExpired={onSessionExpired} />) };
}
async function loaded(user = userEvent.setup()) {
  await screen.findByRole('heading', { name: 'Round scorecard' });
  await user.click(screen.getByRole('button', { name: 'Enter scores' }));
  await screen.findByRole('textbox', { name: 'Fictional Player 1 score' });
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.documentElement.scrollTop = 0; });

describe('hole-first owner scoring', () => {
  it('defaults a new group-scoped game to the saved group currently selected for the round', async () => {
    const cards = Array.from({ length: 8 }, (_, index) => {
      const card = fictionalRoundScores.cards[index % 4];
      if (!card) throw new Error('Missing fictional card');
      return { ...card, playerId: fictionalId(index + 1), displayName: `Fictional Player ${String(index + 1)}` };
    });
    const groups = [{ number: 1, playerIds: cards.slice(0, 4).map((card) => card.playerId) },
      { number: 2, playerIds: cards.slice(4).map((card) => card.playerId) }];
    const store = memoryScores({ ...fictionalRoundScores, cards, groups, supportedGameKinds: ['stableford', 'dots'],
      internalGamesSupported: true, dotsRulesVersions: [1, 2],
      permissions: { role: 'owner', canManageGames: true, writePlayerIds: cards.map((card) => card.playerId) } });
    mount(store);
    const user = userEvent.setup();
    await loaded(user);
    await user.selectOptions(screen.getByLabelText('View group'), '2');
    await user.click(screen.getByRole('button', { name: 'Games' }));
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    await user.selectOptions(screen.getByLabelText('Game type'), 'dots');
    expect(screen.getByLabelText('Dots playing group')).toHaveValue('2');
    expect(screen.getByLabelText('Game name')).toHaveValue('Dots');
    expect(store.client.saveGames).not.toHaveBeenCalled();
  });

  it.each(['String', 'Category Sweep'] as const)('identifies an older %s API and retains the current hole and draft when an app update is required', async (rule) => {
    const initial: RoundScores = { ...fictionalRoundScores, games: {
      configuration: { eventId: fictionalRoundScores.eventId, roundId: fictionalRoundScores.roundId,
        etag: 'fictional-string-revision', games: [{ id: fictionalId(996), name: 'Fictional String',
          kind: 'dots', version: 1, mode: 'individual', groupNumber: 1, playerIds: fictionalRoundScores.cards.map((card) => card.playerId),
          specials: rule === 'String' ? [{ kind: 'string', units: 1 }]
            : [{ kind: 'long-drive', units: 1 }, { kind: 'blue-plate', units: 1 }], stakeMinor: null }] }, results: [],
    } };
    const store = memoryScores(initial);
    vi.mocked(store.client.save).mockRejectedValue(new PrivateRequestError(426,
      'This scoring view needs an app update. Copy any unsaved scores, then refresh the page. Nothing was confirmed saved.'));
    mount(store);
    await loaded();
    expect(screen.getByRole('note')).toHaveTextContent(rule === 'String'
      ? 'This round uses previous String calculations.' : 'Automatic Long Drive + Blue Plate category sweeps are not available in this app version.');
    await enter(userEvent.setup(), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByText(/This scoring view needs an app update/);
    expect(input()).toHaveValue('4');
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    expect(screen.queryByRole('status', { name: 'Scores saved' })).not.toBeInTheDocument();
    expect(store.client.save).toHaveBeenCalledOnce();
    expect(store.read()).toBe(initial);
  });

  it('shows only acknowledged numeric gross progress on personal tees across drafts, saving and refresh', async () => {
    const base = mixedTeeRound();
    const initial: RoundScores = { ...base, cards: base.cards.map((card) => ({
      ...card, holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'unplayed' } })),
    })) };
    const store = memoryScores(initial);
    const original = vi.mocked(store.client.save).getMockImplementation();
    if (!original) throw new Error('Missing fictional saver.');
    mount(store);
    await loaded();
    expect(row().getByRole('heading', { level: 3 })).toHaveTextContent('Thru 0 —');
    await enter(userEvent.setup(), '4');
    expect(row().getByRole('heading', { level: 3 })).toHaveTextContent('Thru 0 —');
    const pending = deferred<ScoreWriteResult>();
    vi.mocked(store.client.save).mockReturnValueOnce(pending.promise);
    await userEvent.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(row().getByRole('heading', { level: 3 })).toHaveTextContent('Thru 0 —');
    const call = vi.mocked(store.client.save).mock.calls[0];
    if (!call) throw new Error('Missing fictional write.');
    await act(async () => { pending.resolve(await original(...call)); });
    expect(await screen.findByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(row().getByRole('heading', { level: 3 })).toHaveTextContent('Thru 1 -1');
    store.replace({ ...store.read(), cards: store.read().cards.map((card, index) => index === 0 ? {
      ...card, holes: card.holes.map((hole) => hole.number === 7 ? { ...hole, score: { kind: 'strokes', strokes: 7 } } : hole),
    } : card) });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh saved round' }));
    await waitFor(() => { expect(row().getByRole('heading', { level: 3 })).toHaveTextContent('Thru 2 +1'); });
    expect(screen.getByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(store.client.save).toHaveBeenCalledOnce();
  });
  it('scopes the supplied round tone over scoring controls without remounting drafts or reloading scores', async () => {
    const store = memoryScores();
    const props = { client: store.client, eventId: fictionalRoundScores.eventId, roundId: fictionalRoundScores.roundId,
      onSessionExpired: vi.fn() };
    const view = render(<OwnerScoresView {...props} roundTone="sky" />);
    await loaded();
    const user = userEvent.setup();
    const field = input();
    await enter(user, '7');
    expect(screen.getByRole('region', { name: 'Round scores' })).toHaveAttribute('data-round-tone', 'sky');
    view.rerender(<OwnerScoresView {...props} roundTone="rose" />);
    expect(screen.getByRole('region', { name: 'Round scores' })).toHaveAttribute('data-round-tone', 'rose');
    expect(input()).toBe(field);
    expect(field).toHaveValue('7');
    view.rerender(<OwnerScoresView {...props} />);
    expect(screen.getByRole('region', { name: 'Round scores' })).not.toHaveAttribute('data-round-tone');
    expect(field).toHaveValue('7');
    expect(store.client.load).toHaveBeenCalledOnce();
    expect(store.client.save).not.toHaveBeenCalled();
  });
  it('keeps navigation visible and entry Refresh below Save & Next, blocking refresh until the save is acknowledged', async () => {
    const store = memoryScores();
    const original = vi.mocked(store.client.save).getMockImplementation();
    if (!original) throw new Error('Missing fictional save implementation.');
    mount(store);
    await loaded();
    const user = userEvent.setup();
    const save = screen.getByRole('button', { name: 'Save & Next Hole' });
    const refresh = screen.getByRole('button', { name: 'Refresh saved round' });
    const toolbar = screen.getByRole('button', { name: 'Games' }).closest('.score-toolbar');
    expect(toolbar).not.toContainElement(refresh);
    expect(save.closest('.group-save-actions')).toContainElement(refresh);
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    await enter(user, '6');
    const pending = deferred<ScoreWriteResult>();
    vi.mocked(store.client.save).mockReturnValueOnce(pending.promise);
    await user.click(save);
    expect(refresh).toBeDisabled();
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    await user.click(refresh);
    expect(store.client.load).toHaveBeenCalledOnce();
    const call = vi.mocked(store.client.save).mock.calls[0];
    if (!call) throw new Error('Missing fictional score request.');
    await act(async () => { pending.resolve(await original(...call)); await pending.promise; });
    expect(await screen.findByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(refresh).toBeEnabled();
    expect(store.client.save).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Scorecards' }));
    expect(screen.getByRole('button', { name: 'Refresh saved round' }).closest('.score-toolbar')).not.toBeNull();
  });
  it('focuses the scoring region without opening the keyboard, keeps tools visible, and discards all local holes without writing', async () => {
    const { client } = mount(memoryScores({ ...fictionalRoundScores, setupLocked: true }));
    await loaded();
    expect(screen.getByRole('region', { name: 'Round scores' })).toHaveFocus();
    expect(screen.queryByText('Round details & tools')).not.toBeInTheDocument();
    for (const name of ['Scorecards', 'Enter scores', 'Games', 'Leaderboard']) {
      const action = screen.getByRole('button', { name });
      expect(action).toBeVisible();
      expect(action.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
    const discard = screen.getByRole('button', { name: 'Discard unsaved scores' });
    expect(discard).toBeDisabled();
    expect(screen.getByRole('status', { name: 'No unsaved scores' })).toBeVisible();
    const user = userEvent.setup();
    await enter(user, '6');
    expect(input()).toHaveFocus();
    expect(discard).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Next hole' }));
    await enter(user, '7');
    expect(screen.getByRole('status', { name: '2 unsaved scores' })).toBeVisible();
    await user.click(discard);
    expect(discard).toBeDisabled();
    expect(input()).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Previous hole' }));
    expect(input()).toHaveValue('');
    expect(client.save).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Games' })).toBeVisible();
  });
  it('begins at the group starting hole, wraps eighteen to one and ends immediately before its start', async () => {
    const layout = [...fictionalRoundScores.layout, ...fictionalRoundScores.layout.map((hole) => ({ ...hole, number: hole.number + 9, allocation: hole.allocation + 9 }))];
    const round = { ...fictionalRoundScores, layout, groups: fictionalRoundScores.groups.map((group) => ({ ...group, startingHole: 10 })),
      cards: fictionalRoundScores.cards.map((card) => ({ ...card, holes: [...card.holes,
        ...card.holes.map((hole) => ({ ...hole, number: hole.number + 9 }))] })) };
    const { client } = mount(memoryScores(round));
    await loaded();
    expect(screen.getByRole('heading', { name: 'Hole 10' })).toBeVisible();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '18');
    await enter(user, '4');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByRole('heading', { name: 'Hole 1' })).toHaveFocus();
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '9');
    await enter(user, '5');
    await user.click(screen.getByRole('button', { name: 'Save Hole' }));
    expect(await screen.findByRole('heading', { name: 'Round scorecard' })).toBeVisible();
    expect(vi.mocked(client.save).mock.calls.map((call) => call[3])).toEqual([18, 9]);
    expect(screen.getByRole('status', { name: 'Scores saved' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scorecards' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('wires personal hole details into group entry and seeds blank nudges from each captured tee', async () => {
    const { client } = mount(memoryScores(mixedTeeRound()));
    const user = userEvent.setup();
    await loaded(user);
    expect(row().getByText(/Fictional Gold \/ Fictional personal category · personal tee · Par 5/)).toBeVisible();
    expect(row(2).getByText(/default tee · Par 4/)).toBeVisible();
    await enter(user, '');
    await enter(user, '', 2);
    await user.click(row().getByRole('button', { name: 'Increase score for Fictional Player 1' }));
    await user.click(row(2).getByRole('button', { name: 'Decrease score for Fictional Player 2' }));
    expect(input()).toHaveValue('5');
    expect(input(2)).toHaveValue('4');
    expect(client.save).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('status', { name: 'Scores saved' });
    expect(vi.mocked(client.save).mock.calls[0]?.[4]).toEqual({ kind: 'strokes', strokes: 5 });
  });
  it('does not pulse status or disable entry during unchanged polls, preserving DOM, focus, caret and scroll while exposing real changes', async () => {
    vi.useFakeTimers();
    const store = memoryScores(scoreResult().round);
    mount(store);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Enter scores' }));
    const field = input();
    field.focus();
    field.setSelectionRange(0, 1);
    document.documentElement.scrollTop = 180;
    const status = screen.getByRole('region', { name: 'Group hole entry' }).querySelector('.score-save-indicator');
    if (!status) throw new Error('Missing score feedback region.');
    expect(status).toHaveAttribute('data-state', 'idle');
    const poll = deferred<RoundScores>();
    vi.mocked(store.client.load).mockReturnValueOnce(poll.promise);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(field).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Refresh saved round' })).toBeEnabled();
    expect(status).toHaveAttribute('data-state', 'idle');
    await act(async () => { poll.resolve(structuredClone(store.read())); await poll.promise; });
    expect(input()).toBe(field);
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(1);
    expect(document.documentElement.scrollTop).toBe(180);
    expect(screen.getByRole('region', { name: 'Group hole entry' }).querySelector('.score-save-indicator')).toBe(status);
    expect(status).toHaveAttribute('data-state', 'idle');
    const changed = scoreResult({ ...fictionalChange, playerId: fictionalId(2), after: { kind: 'strokes', strokes: 6 } }, store.read()).round;
    vi.mocked(store.client.load).mockResolvedValueOnce(changed);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(input(2)).toHaveValue('6');
    expect(input()).toBe(field);
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(1);
    expect(document.documentElement.scrollTop).toBe(180);
  });
  it('preserves edits begun during a poll and does not adopt its changed card revision before an explicit conflict review', async () => {
    vi.useFakeTimers();
    const store = memoryScores();
    mount(store);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Enter scores' }));
    const poll = deferred<RoundScores>();
    vi.mocked(store.client.load).mockReturnValueOnce(poll.promise);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    const field = input();
    field.focus();
    fireEvent.change(field, { target: { value: '47' } });
    field.setSelectionRange(1, 1);
    const changed = scoreResult({ ...fictionalChange, after: { kind: 'strokes', strokes: 9 } }).round;
    store.replace(changed);
    await act(async () => { poll.resolve(changed); await poll.promise; });
    expect(input()).toBe(field);
    expect(field).toHaveValue('47');
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(1);
    expect(screen.getByRole('status', { name: /Scores need attention/ })).toHaveAttribute('data-state', 'attention');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save & Next Hole' })); await Promise.resolve(); });
    expect(screen.getByText(/remaining not confirmed/)).toBeVisible();
    expect(vi.mocked(store.client.save).mock.calls[0]?.[5]).toBeNull();
    expect(field).toHaveValue('47');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh saved round' })); await Promise.resolve(); });
    const review = row().getByRole('button', { name: 'Review my value for Fictional Player 1' });
    expect(review).toBeEnabled();
    expect(row().getByText(/Saved: 9 strokes · Intended: 47/)).toBeVisible();
    fireEvent.click(review);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save & Next Hole' })); await Promise.resolve(); });
    expect(screen.getByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(vi.mocked(store.client.save).mock.calls[1]?.[5]).toBe('card-v2');
  });
  it('lets a foreground group save wait for the pending poll without overlapping reads or losing the eventual acknowledgement', async () => {
    vi.useFakeTimers();
    const store = memoryScores();
    mount(store);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Enter scores' }));
    const poll = deferred<RoundScores>();
    const write = deferred<ScoreWriteResult>();
    vi.mocked(store.client.load).mockReturnValueOnce(poll.promise);
    vi.mocked(store.client.save).mockReturnValueOnce(write.promise);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    fireEvent.change(input(), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(store.client.save).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).toBeDisabled();
    await act(async () => { poll.resolve(structuredClone(fictionalRoundScores)); await poll.promise; });
    expect(store.client.save).toHaveBeenCalledOnce();
    expect(row().getByText('Saving…')).toBeVisible();
    const call = vi.mocked(store.client.save).mock.calls[0];
    if (!call) throw new Error('Missing fictional queued write');
    await act(async () => {
      write.resolve(scoreResult({ ...fictionalChange, id: call[6] }));
      await write.promise;
    });
    expect(screen.getByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(screen.getByRole('status', { name: 'Scores saved' })).toBeVisible();
    expect(store.client.load).toHaveBeenCalledTimes(2);
    expect(store.client.save).toHaveBeenCalledOnce();
  });
  it('shows only one hole and at most four empty entry rows without repeated static warnings', async () => {
    const { client } = mount();
    await loaded();
    expect(screen.getAllByRole('textbox')).toHaveLength(4);
    expect(screen.getAllByRole('form')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Previous hole' })).toBeEnabled();
    for (const field of screen.getAllByRole('textbox')) expect(field).toHaveValue('');
    expect(screen.queryByText(/Unsaved drafts live only in this page/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Games' })).toBeVisible();
    expect(screen.queryByText(/Unsaved drafts live only in this page|first accepted score locks course|Ready for scores/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Group 2/ })).not.toBeInTheDocument();
    expect(client.save).not.toHaveBeenCalled();
  });
  it('uses four direct entries and one Save & Next to save a group, then uses persisted card baselines on the next hole', async () => {
    const { client } = mount();
    await loaded();
    const user = userEvent.setup();
    await fourScores(user);
    expect(client.save).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('heading', { name: 'Hole 2' });
    expect(client.save).toHaveBeenCalledTimes(4);
    expect(vi.mocked(client.save).mock.calls.map((call) => call[5])).toEqual([null, null, null, null]);
    for (const field of screen.getAllByRole('textbox')) expect(field).toHaveValue('');
    await fourScores(user);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('heading', { name: 'Hole 3' });
    expect(client.save).toHaveBeenCalledTimes(8);
    expect(vi.mocked(client.save).mock.calls.slice(4).map((call) => call[5])).toEqual([
      'fictional-card-1', 'fictional-card-2', 'fictional-card-3', 'fictional-card-4',
    ]);
  });
  it('allows unchanged blanks to stay unplayed and advance without fake writes or default par', async () => {
    const { client } = mount();
    await loaded();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('heading', { name: 'Hole 2' });
    expect(screen.getByRole('status', { name: 'No unsaved scores' })).toHaveAttribute('data-state', 'idle');
    expect(client.save).not.toHaveBeenCalled();
    await enter(user, '4');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('heading', { name: 'Hole 3' });
    expect(client.save).toHaveBeenCalledOnce();
    expect(vi.mocked(client.save).mock.calls[0]?.[3]).toBe(2);
    expect(screen.getByRole('status', { name: 'Scores saved' })).toBeVisible();
  });
  it('prevalidates every intended row before sending anything, including invalid pickup and exact-safe bounds', async () => {
    const { client } = mount();
    await loaded();
    const user = userEvent.setup();
    await enter(user, '4');
    await enter(user, '0', 2);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(client.save).not.toHaveBeenCalled();
    expect(screen.getByText(/Nothing sent. Check every intended entry/)).toBeVisible();
    await enter(user, 'X0', 2);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(client.save).not.toHaveBeenCalled();
    await enter(user, String(maximumExactHoleStrokes + 1), 2);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(client.save).not.toHaveBeenCalled();
    expect(input()).toHaveValue('4');
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
  });
  it('keeps unsaved shorthand across group and hole navigation without changing group assignments', async () => {
    const cards = Array.from({ length: 8 }, (_, index) => {
      const card = fictionalRoundScores.cards[index % 4];
      if (!card) throw new Error('Missing fictional card');
      return { ...card, playerId: fictionalId(index + 1), displayName: `Fictional Player ${String(index + 1)}` };
    });
    const groups = [{ number: 1, playerIds: cards.slice(0, 4).map((card) => card.playerId) },
      { number: 2, playerIds: cards.slice(4).map((card) => card.playerId) }];
    const { client } = mount(memoryScores({ ...fictionalRoundScores, cards, groups }));
    await loaded();
    const user = userEvent.setup();
    await enter(user, 'X7');
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '2');
    await enter(user, '5', 2);
    await user.selectOptions(screen.getByLabelText('View group'), '2');
    expect(screen.getAllByRole('textbox')).toHaveLength(4);
    expect(screen.queryByRole('article', { name: 'Fictional Player 1 scorecard' })).not.toBeInTheDocument();
    await enter(user, 'DNF', 5);
    await user.selectOptions(screen.getByLabelText('View group'), '1');
    expect(input(2)).toHaveValue('5');
    await user.click(screen.getByRole('button', { name: 'Previous hole' }));
    expect(input()).toHaveValue('X7');
    expect(screen.getByRole('status', { name: '3 unsaved scores' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Scorecards' }));
    expect(screen.getByText(/3 unsaved scores are not included in this card/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    expect(input()).toHaveValue('X7');
    expect(client.save).not.toHaveBeenCalled();
  });
  it('supports direct scores, +/- and the touch X toggle, persisting X7 as incomplete reported strokes', async () => {
    const { client } = mount();
    await loaded();
    const user = userEvent.setup();
    await enter(user, '6');
    await user.click(row().getByRole('button', { name: 'Increase score for Fictional Player 1' }));
    await user.click(row().getByRole('button', { name: 'Pickup X for Fictional Player 1' }));
    expect(input()).toHaveValue('X7');
    await enter(user, 'DNF', 2);
    await user.click(row(3).getByRole('button', { name: 'Pickup X for Fictional Player 3' }));
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('status', { name: 'Scores saved' });
    expect(screen.getByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(vi.mocked(client.save).mock.calls.map((call) => call[4])).toEqual([
      { kind: 'picked-up', reportedStrokes: 7 }, { kind: 'did-not-finish' }, { kind: 'picked-up' },
    ]);
    await user.click(screen.getByRole('button', { name: 'Previous hole' }));
    expect(input()).toHaveValue('X7');
    await user.click(screen.getByRole('button', { name: 'Scorecards' }));
    await user.click(screen.getByRole('button', { name: 'Open scorecard for Fictional Player 1' }));
    const saved = within(screen.getByRole('region', { name: 'Fictional Player 1 full scorecard' }));
    expect(saved.getByText('7', { selector: 'strong' })).toBeVisible();
    expect(saved.getByText('Incomplete')).toBeVisible();
  });
  it('clearing an existing score is an audited unplayed write, while an untouched blank is not written', async () => {
    const { client } = mount(memoryScores(scoreResult().round));
    await loaded();
    const user = userEvent.setup();
    expect(input()).toHaveValue('4');
    await user.clear(input());
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('status', { name: 'Scores saved' });
    expect(client.save).toHaveBeenCalledOnce();
    expect(vi.mocked(client.save).mock.calls[0]?.[4]).toEqual({ kind: 'unplayed' });
    expect(vi.mocked(client.save).mock.calls[0]?.[5]).toBe('card-v2');
    expect(input()).toHaveValue('');
  });
  it('serializes one active group mutation, preserves partial failures, retries only unacknowledged values with the same IDs', async () => {
    const store = memoryScores();
    const normal = vi.mocked(store.client.save).getMockImplementation();
    if (!normal) throw new Error('Missing fictional save');
    let failed = false;
    vi.mocked(store.client.save).mockImplementation((...args) => {
      if (args[2] === fictionalId(2) && !failed) { failed = true; return Promise.reject(new Error('Network failed.')); }
      return normal(...args);
    });
    mount(store);
    await loaded();
    const user = userEvent.setup();
    await fourScores(user);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByText(/1 saved \/ 3 remaining not confirmed/);
    expect(row().getByText('Saved', { exact: true })).toBeVisible();
    expect(row(2).getByText('Failed — retry')).toBeVisible();
    expect(input(2)).toHaveValue('4');
    expect(input(3)).toHaveValue('4');
    const firstB = vi.mocked(store.client.save).mock.calls[1];
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('heading', { name: 'Hole 2' });
    const calls = vi.mocked(store.client.save).mock.calls;
    expect(calls).toHaveLength(5);
    expect(calls.filter((call) => call[2] === fictionalId(1))).toHaveLength(1);
    expect(calls[2]?.[6]).toBe(firstB?.[6]);
    expect(calls[2]?.[5]).toBe(firstB?.[5]);
  });
  it('replays a timeout-after-save receipt, preserving its old base even after explicit refresh shows X7 persisted', async () => {
    const store = memoryScores();
    const normal = vi.mocked(store.client.save).getMockImplementation();
    if (!normal) throw new Error('Missing fictional save');
    let first = true;
    vi.mocked(store.client.save).mockImplementation(async (...args) => {
      const result = await normal(...args);
      if (first) { first = false; throw new Error('Timed out after persistence.'); }
      return result;
    });
    mount(store);
    await loaded();
    const user = userEvent.setup();
    await enter(user, 'X7');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByText(/0 saved \/ 1 remaining not confirmed/);
    await user.click(screen.getByRole('button', { name: 'Refresh saved round' }));
    await waitFor(() => { expect(store.client.load).toHaveBeenCalledTimes(2); expect(screen.getByRole('button', { name: 'Refresh saved round' })).toBeEnabled(); });
    expect(input()).toHaveValue('X7');
    expect(row().queryByText(/Saved:/)).not.toBeInTheDocument();
    expect(row().getByText('Failed — retry')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('heading', { name: 'Hole 2' });
    const calls = vi.mocked(store.client.save).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]?.[5]).toBeNull();
    expect(calls[1]?.[6]).toBe(calls[0]?.[6]);
  });
  it('does not present a throttled retry as saving or bypass the server minimum', async () => {
    const store = memoryScores();
    vi.mocked(store.client.save).mockRejectedValueOnce(new PrivateRequestError(429, 'Too many requests.', 60));
    mount(store);
    await loaded();
    const user = userEvent.setup();
    await fourScores(user);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByText(/0 saved \/ 4 remaining not confirmed/);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByText(/No new requests sent. Wait for the active operation or service retry delay/)).toBeVisible();
    expect(store.client.save).toHaveBeenCalledOnce();
    expect(input()).toHaveValue('4');
    expect(screen.getByRole('alert')).toHaveTextContent('Wait at least 60 seconds');
  });
  it('never adopts B’s later card revision from A’s projection without explicit refresh and review', async () => {
    const store = memoryScores();
    const normal = vi.mocked(store.client.save).getMockImplementation();
    if (!normal) throw new Error('Missing fictional save');
    let first = true;
    vi.mocked(store.client.save).mockImplementation(async (...args) => {
      const result = await normal(...args);
      if (!first) return result;
      first = false;
      const changed = scoreResult({ ...fictionalChange, playerId: fictionalId(2), after: { kind: 'strokes', strokes: 9 } }, result.round).round;
      const latest = { ...changed, cards: changed.cards.map((card) => card.playerId === fictionalId(2) ? { ...card, etag: 'other-owner-b' } : card) };
      store.replace(latest);
      return { ...result, round: latest };
    });
    const { client } = mount(store);
    await loaded();
    const user = userEvent.setup();
    await fourScores(user);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByText(/1 saved \/ 3 remaining not confirmed/);
    expect(client.save).toHaveBeenCalledOnce();
    expect(input(2)).toHaveValue('4');
    expect(row(2).getByText(/Saved: 9 strokes/)).toBeVisible();
    const review = row(2).getByRole('button', { name: 'Review my value for Fictional Player 2' });
    expect(review).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Refresh saved round' }));
    await waitFor(() => { expect(review).toBeEnabled(); });
    await user.click(review);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('heading', { name: 'Hole 2' });
    expect(vi.mocked(client.save).mock.calls[1]?.[5]).toBe('other-owner-b');
    expect(client.save).toHaveBeenCalledTimes(4);
  });
  it('does not advance when a later returned projection overwrites an acknowledged X7 with X8', async () => {
    const store = memoryScores();
    const normal = vi.mocked(store.client.save).getMockImplementation();
    if (!normal) throw new Error('Missing fictional save');
    vi.mocked(store.client.save).mockImplementation(async (...args) => {
      const result = await normal(...args);
      if (args[2] !== fictionalId(4)) return result;
      const later = scoreResult({ ...fictionalChange, after: { kind: 'picked-up', reportedStrokes: 8 } }, result.round).round;
      store.replace(later);
      return { ...result, round: later };
    });
    const { client } = mount(store);
    await loaded();
    const user = userEvent.setup();
    await fourScores(user);
    await enter(user, 'X7');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByText(/3 saved \/ 1 remaining not confirmed/);
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    expect(input()).toHaveValue('X7');
    expect(row().getByText(/Saved: X8/)).toBeVisible();
    expect(row().getByText('Saved, then changed — review')).toBeVisible();
    expect(client.save).toHaveBeenCalledTimes(4);
    await user.click(row().getByRole('button', { name: 'Use saved value for Fictional Player 1' }));
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('heading', { name: 'Hole 2' });
    expect(client.save).toHaveBeenCalledTimes(4);
  });
  it('keeps server conflicts until refreshed/reviewed, and explicit changed intent gets a fresh request ID', async () => {
    const store = memoryScores();
    vi.mocked(store.client.save).mockRejectedValueOnce(new EventChangedError('Concurrent correction.'));
    const { client } = mount(store);
    await loaded();
    const user = userEvent.setup();
    await enter(user, '4');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByText(/remaining not confirmed/);
    const original = vi.mocked(client.save).mock.calls[0]?.[6];
    const review = row().getByRole('button', { name: 'Review my value for Fictional Player 1' });
    expect(review).toBeDisabled();
    await enter(user, '5');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(client.save).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Refresh saved round' }));
    await waitFor(() => { expect(review).toBeEnabled(); });
    await user.click(review);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('heading', { name: 'Hole 2' });
    expect(vi.mocked(client.save).mock.calls[1]?.[6]).not.toBe(original);
    expect(vi.mocked(client.save).mock.calls[1]?.[4]).toEqual({ kind: 'strokes', strokes: 5 });
  });
  it('opens scorecards after the last source hole without inventing formal finalization', async () => {
    const { client } = mount();
    await loaded();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '9');
    expect(screen.getByRole('button', { name: 'Next hole' })).toBeEnabled();
    await enter(user, 'X7');
    await user.click(screen.getByRole('button', { name: 'Save Hole' }));
    expect(await screen.findByRole('heading', { name: 'Round scorecard' })).toBeVisible();
    expect(screen.getByRole('status', { name: 'Scores saved' })).toBeInTheDocument();
    expect(client.save).toHaveBeenCalledOnce();
    expect(vi.mocked(client.save).mock.calls[0]?.[3]).toBe(9);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Finalize|Finish round/ })).not.toBeInTheDocument();
  });
  it('stays on last-hole entry when a save fails', async () => {
    const store = memoryScores();
    vi.mocked(store.client.save).mockRejectedValueOnce(new Error('Network lost.'));
    mount(store);
    await loaded();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '9');
    await enter(user, '4');
    await user.click(screen.getByRole('button', { name: 'Save Hole' }));
    await screen.findByText(/Stayed on hole 9/);
    expect(screen.getByRole('heading', { name: 'Hole 9' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Round scorecard' })).not.toBeInTheDocument();
  });
  it('keeps reads and polling out of the entire multi-player save, aborting late private responses on unmount', async () => {
    const store = memoryScores();
    const pending = deferred<ScoreWriteResult>();
    vi.mocked(store.client.save).mockReturnValueOnce(pending.promise);
    const view = mount(store);
    await loaded();
    const user = userEvent.setup();
    await fourScores(user);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(store.client.save).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Refresh saved round' })).toBeDisabled();
    expect(screen.getByLabelText('View group')).toBeDisabled();
    expect(row().getByText('Saving…')).toBeVisible();
    const signal = vi.mocked(store.client.save).mock.calls[0]?.[7];
    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(scoreResult()); await pending.promise; });
    expect(store.client.save).toHaveBeenCalledOnce();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
  it('starts fresh route-local drafts and aborts the old group mutation when event/round props change', async () => {
    const store = memoryScores();
    const pending = deferred<ScoreWriteResult>();
    vi.mocked(store.client.save).mockReturnValueOnce(pending.promise);
    const view = mount(store);
    await loaded();
    const user = userEvent.setup();
    await fourScores(user);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    const previousSignal = vi.mocked(store.client.save).mock.calls[0]?.[7];
    const nextRound = { ...fictionalRoundScores, roundId: fictionalId(71) };
    store.replace(nextRound);
    view.rerender(<OwnerScoresView client={store.client} eventId={nextRound.eventId} roundId={nextRound.roundId} onSessionExpired={view.onSessionExpired} />);
    await loaded();
    expect(previousSignal?.aborted).toBe(true);
    for (const field of screen.getAllByRole('textbox')) expect(field).toHaveValue('');
    await act(async () => { pending.resolve(scoreResult()); await pending.promise; });
    expect(store.client.save).toHaveBeenCalledOnce();
    expect(input()).toHaveValue('');
    expect(screen.getByRole('status', { name: 'No unsaved scores' })).toHaveAttribute('data-state', 'idle');
  });
  it('removes previously acknowledged score details as well as entry rows on authoritative owner revocation', async () => {
    const store = memoryScores();
    mount(store);
    await loaded();
    const user = userEvent.setup();
    await enter(user, '4');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('status', { name: 'Scores saved' });
    const id = vi.mocked(store.client.save).mock.calls[0]?.[6];
    if (!id) throw new Error('Missing fictional request ID');
    vi.mocked(store.client.load).mockRejectedValueOnce(new PrivateRequestError(403, 'Owner access revoked.'));
    await user.click(screen.getByRole('button', { name: 'Refresh saved round' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Owner access revoked');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText(new RegExp(id))).not.toBeInTheDocument();
  });
  it('opens the actual saved group card by default without requesting or exposing audit records', async () => {
    const store = memoryScores();
    mount(store);
    await screen.findByRole('table', { name: 'Front nine scorecard' });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText(/History|Connection & save details|Request ID|actor|Base revision/)).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open scorecard for Fictional Player 1' }));
    expect(screen.getByRole('region', { name: 'Fictional Player 1 full scorecard' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    expect(screen.getAllByRole('textbox')).toHaveLength(4);
    expect(store.client.history).not.toHaveBeenCalled();
  });
  it('keeps archives read-only, hides private entry on owner denial, and routes expiry explicitly', async () => {
    const archived = mount(memoryScores({ ...fictionalRoundScores, eventStatus: 'archived' }));
    await loaded();
    expect(input()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).toBeDisabled();
    expect(screen.getByText(/Archived event: owner read-only/)).toBeVisible();
    archived.unmount();
    const deniedStore = memoryScores();
    vi.mocked(deniedStore.client.load).mockRejectedValueOnce(new PrivateRequestError(403, 'Owner access denied.'));
    const denied = mount(deniedStore);
    expect(await screen.findByRole('alert')).toHaveTextContent('Owner access denied');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    denied.unmount();
    const expiredStore = memoryScores();
    vi.mocked(expiredStore.client.load).mockRejectedValueOnce(new SessionExpiredError('Sign in again.'));
    const expired = mount(expiredStore);
    await screen.findByRole('alert');
    expect(expired.onSessionExpired).toHaveBeenCalledWith('Sign in again.');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('public KP close and reopen through the scoring controller', () => {
  /** A public round whose API lets the public link toggle KP; the fictional server echoes each saved selection. */
  type KpSaver = NonNullable<ScoresClient['saveKp']>;

  function publicKpStore() {
    const source = fictionalKpRound();
    let round: RoundScores = { ...source, kpPublicEntryToggle: true, permissions: {
      role: 'public', writePlayerIds: source.cards.map((card) => card.playerId), canManageGames: false } };
    const store = memoryScores(round);
    const saveKp = vi.fn<KpSaver>((_eventId, _roundId, selection) => {
      round = { ...round, kp: { ...selection, etag: `kp-${selection.status}` } };
      return Promise.resolve(round);
    });
    store.client = { ...store.client, load: () => Promise.resolve(round), saveKp };
    return { store, saveKp };
  }

  it('sends a public close, then a reopen, and shows each saved state', async () => {
    const user = userEvent.setup();
    const { store, saveKp } = publicKpStore();
    mount(store);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'KP Competition' }));
    await user.click(await screen.findByRole('button', { name: 'Close KP entries' }));
    await user.click(screen.getByRole('button', { name: 'Close KP for every group' }));
    expect(await screen.findByText('Entries closed')).toBeVisible();
    expect(saveKp).toHaveBeenLastCalledWith(fictionalRoundScores.eventId, fictionalRoundScores.roundId,
      expect.objectContaining({ status: 'closed', decisions: [] }), 'kp-current', expect.any(String), expect.any(AbortSignal));
    await user.click(screen.getByRole('button', { name: 'Reopen KP entries' }));
    expect(await screen.findByText('Entries open')).toBeVisible();
    expect(saveKp).toHaveBeenCalledTimes(2);
  });

  it('retries a public close whose response was lost, after a refresh already shows it closed', async () => {
    const user = userEvent.setup();
    const { store, saveKp } = publicKpStore();
    const receipts = new Map<string, RoundScores>();
    const commit = saveKp.getMockImplementation();
    if (!commit) throw new Error('Missing fictional KP server');
    // The first close commits on the fictional server, but its response never arrives.
    saveKp.mockImplementation((eventId, roundId, selection, etag, requestId, signal) => {
      const replay = receipts.get(requestId);
      if (replay) return Promise.resolve(replay);
      return commit(eventId, roundId, selection, etag, requestId, signal).then((saved) => {
        receipts.set(requestId, saved);
        return Promise.reject(new Error('Fictional lost KP response.'));
      });
    });
    mount(store);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'KP Competition' }));
    await user.click(await screen.findByRole('button', { name: 'Close KP entries' }));
    await user.click(screen.getByRole('button', { name: 'Close KP for every group' }));
    expect(await screen.findByText('Fictional lost KP response.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Refresh saved round' }));
    expect(await screen.findByText('Entries closed')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Retry same KP request' }));
    await waitFor(() => { expect(screen.queryByText('Fictional lost KP response.')).toBeNull(); });
    expect(screen.queryByText('KP organizer permission required.')).toBeNull();
    const [first, second] = saveKp.mock.calls;
    expect(second?.[4]).toBe(first?.[4]);
  });
});
