import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { setupUser, type TestUser } from '../../test/user-event';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OwnerScoresView } from './OwnerScoresView';
import { fictionalKpRound } from '../kp/kp.test-support';
import { backToScores, deferred, memoryScores, openSpecialsStep } from './scoring.test-support';
import { EventChangedError } from '../../client/events';
import { refreshButton } from '../../test/refresh-button';
import { fictionalChange, scoreResult } from '../../client/scoring.test-support';

beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); } },
  });
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});
const sixFeet = { kind: 'measured', inches: 72, onGreen: true, measurementId: expect.any(String) as unknown };

/** Another scorer's phone saves a golfer's KP straight to the fictional store. */
async function saveOtherScorersKp(store: ReturnType<typeof memoryScores>, playerId: string, etag: string | null, inches: number) {
  const kp = { kind: 'measured' as const, inches, onGreen: true as const, measurementId: crypto.randomUUID() };
  const round = store.read();
  await store.client.save(round.eventId, round.roundId, playerId, 1, { kind: 'unplayed', kp }, etag,
    crypto.randomUUID(), new AbortController().signal, round.inputRevision ?? null);
}

/** Opens the group's KP sheet, chooses the closest golfer, types whole feet and stages them with Save. */
async function stageFeet(user: TestUser, name: string, feet: string) {
  await openSpecialsStep(user);
  await user.click(screen.getByRole('button', { name: /^KP · / }));
  const sheet = within(screen.getByRole('dialog'));
  await user.click(sheet.getByRole('radio', { name }));
  await user.type(sheet.getByLabelText('Feet'), feet);
  await user.click(sheet.getByRole('button', { name: 'Save' }));
}

describe('atomic KP + raw score drafts and after-round entry', () => {
  it('tells the organizer on a par 3 that KP is closed and where to reopen it', async () => {
    const source = fictionalKpRound();
    if (!source.kp) throw new Error('Missing fixture');
    const store = memoryScores({ ...source, kp: { ...source.kp, status: 'closed' } });
    render(<OwnerScoresView client={store.client} eventId={source.eventId} roundId={source.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await openSpecialsStep(user);
    expect(screen.getByRole('button', { name: /^KP · / })).toBeDisabled();
    expect(screen.getByText('KP entries are closed. Reopen them on the KP screen.')).toBeVisible();
  });
  it('distance-only conflict review preserves a concurrent saved stroke correction instead of rewriting it', async () => {
    const round = fictionalKpRound();
    const store = memoryScores(round);
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'KP Competition' }));
    const first = round.cards[0];
    if (!first) throw new Error('Missing fixture');
    await stageFeet(user, first.displayName, '6');
    store.replace(scoreResult({ ...fictionalChange, playerId: first.playerId, after: { kind: 'strokes', strokes: 6 } }, round).round);
    await user.click(screen.getByRole('button', { name: 'Save KP entries' }));
    expect(await screen.findByText(/hole changed. Saved KP/)).toBeVisible();
    await user.click(refreshButton());
    await user.click(screen.getByRole('button', { name: `Review KP for ${first.displayName}` }));
    await user.click(screen.getByRole('button', { name: 'Save KP entries' }));
    const results = within(screen.getByRole('article', { name: 'KP hole 1 results' }));
    expect(await results.findByLabelText('6 feet 0 inches')).toBeVisible();
    expect(store.read().cards[0]?.holes[0]?.score).toEqual({ kind: 'strokes', strokes: 6, kp: sixFeet });
  });
  it('guards distance-only drafts and advances only after their same score-write acknowledgement', async () => {
    const round = fictionalKpRound();
    const store = memoryScores(round);
    const blocked = vi.fn();
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} onNavigationBlockedChange={blocked} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    const first = round.cards[0];
    if (!first) throw new Error('Missing fixture');
    await stageFeet(user, first.displayName, '6');
    expect(blocked).toHaveBeenLastCalledWith(true);
    await backToScores(user);
    await user.click(screen.getByRole('button', { name: 'Next hole' }));
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    const original = vi.mocked(store.client.save).getMockImplementation();
    if (!original) throw new Error('Missing fixture saver');
    const pending = deferred<Awaited<ReturnType<typeof store.client.save>>>();
    vi.mocked(store.client.save).mockReturnValueOnce(pending.promise);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    const call = vi.mocked(store.client.save).mock.calls[0];
    if (!call) throw new Error('Missing save');
    expect(call[4]).toEqual({ kind: 'unplayed', kp: sixFeet });
    await act(async () => { pending.resolve(await original(...call)); });
    expect(await screen.findByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(store.client.save).toHaveBeenCalledOnce();
    expect(store.read().setupLocked).toBe(true);
  });
  it('afterward edits use the same path; conflict/failure stays on the hole with drafts and discard-all leaves server data unchanged', async () => {
    const round = fictionalKpRound();
    const store = memoryScores(round);
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'KP Competition' }));
    const first = round.cards[0];
    if (!first) throw new Error('Missing fixture');
    await stageFeet(user, first.displayName, '6');
    vi.mocked(store.client.save).mockRejectedValueOnce(new EventChangedError('Fictional conflict'));
    await user.click(screen.getByRole('button', { name: 'Save KP entries' }));
    expect(await screen.findByText(/remaining not confirmed/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Hole 1 · Group 1' })).toBeVisible();
    expect(screen.getByRole('button', { name: /^KP · / })).toHaveTextContent('unsaved');
    await user.click(screen.getByRole('button', { name: 'Discard all round drafts' }));
    expect(store.read().cards[0]?.holes[0]?.score.kp).toBeUndefined();
    await stageFeet(user, first.displayName, '6');
    await user.click(screen.getByRole('button', { name: 'Save KP entries' }));
    const results = within(screen.getByRole('article', { name: 'KP hole 1 results' }));
    expect(await results.findByLabelText('6 feet 0 inches')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Hole 1 · Group 1' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('KP hole'), { target: { value: '2' } });
    expect(screen.getByRole('heading', { name: 'Hole 2 · Group 1' })).toBeVisible();
  });
  it('the later KP save wins: it removes another scorer\'s KP in the group and warns about it', async () => {
    const round = fictionalKpRound();
    const store = memoryScores(round);
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'KP Competition' }));
    const [first, second] = round.cards;
    if (!first || !second) throw new Error('Missing fixture');
    await stageFeet(user, first.displayName, '6');
    // Another scorer's phone saves the second golfer's KP before this one saves.
    const otherKp = { kind: 'measured' as const, inches: 96, onGreen: true as const, measurementId: '50000000-0000-4000-8000-000000000001' };
    await store.client.save(round.eventId, round.roundId, second.playerId, 1, { kind: 'unplayed', kp: otherKp },
      second.etag, '60000000-0000-4000-8000-000000000001', new AbortController().signal, round.inputRevision ?? null);
    await user.click(screen.getByRole('button', { name: 'Save KP entries' }));
    expect(await screen.findByText(/Your later save replaced it/)).toHaveTextContent(`${second.displayName} (8 ft 0 in)`);
    expect(store.read().cards[0]?.holes[0]?.score.kp).toEqual(sixFeet);
    expect(store.read().cards[1]?.holes[0]?.score.kp ?? null).toBeNull();
    expect(screen.getByRole('button', { name: /^KP · / })).toHaveTextContent(`KP · ${first.displayName} · 6 ft 0 in`);
  });
  it('keeps the replaced KP flagged while its removal fails, then finishes it and warns on retry', async () => {
    const round = fictionalKpRound();
    const store = memoryScores(round);
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'KP Competition' }));
    const [first, second] = round.cards;
    if (!first || !second) throw new Error('Missing fixture');
    await stageFeet(user, first.displayName, '6');
    await saveOtherScorersKp(store, second.playerId, second.etag, 96);
    // The follow-up removal of the other scorer's KP fails once.
    const normal = vi.mocked(store.client.save).getMockImplementation();
    if (!normal) throw new Error('Missing fixture saver');
    vi.mocked(store.client.save).mockImplementationOnce((...args) => normal(...args)).mockImplementationOnce(
      () => Promise.reject(new Error('Fictional network failure')));
    await user.click(screen.getByRole('button', { name: 'Save KP entries' }));
    expect(await screen.findByText(/remaining not confirmed/)).toBeVisible();
    expect(screen.getByRole('button', { name: /^KP · / })).toHaveTextContent('2 KPs saved');
    await user.click(screen.getByRole('button', { name: 'Save KP entries' }));
    expect(await screen.findByText(/Your later save replaced it/)).toHaveTextContent(`${second.displayName} (8 ft 0 in)`);
    expect(store.read().cards[1]?.holes[0]?.score.kp ?? null).toBeNull();
    expect(screen.getByRole('button', { name: /^KP · / })).not.toHaveTextContent('KPs saved');
  });
  it('never takes the KP from another golfer when only strokes are edited', async () => {
    const round = fictionalKpRound();
    const store = memoryScores(round);
    const [first, second] = round.cards;
    if (!first || !second) throw new Error('Missing fixture');
    // Two other phones each saved a KP for this group before this scorer edits strokes.
    await saveOtherScorersKp(store, first.playerId, first.etag, 60);
    await saveOtherScorersKp(store, second.playerId, second.etag, 96);
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await user.type(screen.getByRole('textbox', { name: `${first.displayName} score` }), '3');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(store.read().cards[0]?.holes[0]?.score).toMatchObject({ kind: 'strokes', strokes: 3, kp: { inches: 60 } });
    expect(store.read().cards[1]?.holes[0]?.score.kp).toMatchObject({ inches: 96 });
    expect(screen.queryByText(/Your later save replaced it/)).toBeNull();
  });
  it('finishes the KP cleanup on retry even after another hole is saved in between', async () => {
    const round = fictionalKpRound();
    const store = memoryScores(round);
    const [first, second, , fourth] = round.cards;
    if (!first || !second || !fourth) throw new Error('Missing fixture');
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await stageFeet(user, first.displayName, '6');
    await backToScores(user);
    await user.type(screen.getByRole('textbox', { name: `${fourth.displayName} score` }), '4');
    await saveOtherScorersKp(store, second.playerId, second.etag, 96);
    // The KP write succeeds, then the fourth golfer's stroke write fails.
    const normal = vi.mocked(store.client.save).getMockImplementation();
    if (!normal) throw new Error('Missing fixture saver');
    vi.mocked(store.client.save).mockImplementationOnce((...args) => normal(...args)).mockImplementationOnce(
      () => Promise.reject(new Error('Fictional network failure')));
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByText(/remaining not confirmed/)).toBeVisible();
    // Save a score on hole 2 before coming back to retry hole 1.
    await user.click(screen.getByRole('button', { name: 'Next hole' }));
    await user.type(screen.getByRole('textbox', { name: `${second.displayName} score` }), '5');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByRole('heading', { name: 'Hole 3' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Jump to hole'), { target: { value: '1' } });
    await user.click(await screen.findByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByText(/Your later save replaced it/)).toHaveTextContent(`${second.displayName} (8 ft 0 in)`);
    expect(store.read().cards[1]?.holes[0]?.score.kp ?? null).toBeNull();
    expect(store.read().cards[0]?.holes[0]?.score.kp).toMatchObject({ inches: 72 });
  });
});
