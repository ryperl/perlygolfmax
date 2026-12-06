import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { KpPanel } from './KpPanel';
import { fictionalKpRound } from './kp.test-support';
import type { RoundScores } from '../../domain/scoring';
import { calculateKp, kpContext } from '../../domain/kp';
import { fictionalId } from '../../client/catalog.test-support';
import type { ComponentProps } from 'react';

function panel(round: RoundScores, manage = vi.fn().mockResolvedValue(undefined), groupNumber = 1, props: Partial<ComponentProps<typeof KpPanel>> = {}) {
  return render(panelElement(round, manage, groupNumber, props));
}
function panelElement(round: RoundScores, manage = vi.fn().mockResolvedValue(undefined), groupNumber = 1,
  props: Partial<ComponentProps<typeof KpPanel>> = {}) {
  return (<KpPanel round={round} busy={false} dirty={false} groupNumber={groupNumber} holeNumber={1}
    onGroup={vi.fn()} onHole={vi.fn()} onEdit={vi.fn()} draftFor={() => ({ value: undefined, savedValue: undefined, dirty: false, conflict: false, canReview: false })}
    onSave={vi.fn()} onDiscard={vi.fn()} onManage={manage} onPendingChange={vi.fn()} onReview={vi.fn()} onUseSaved={vi.fn()} {...props} />);
}
/** KP was set up on an earlier course: the saved round's first par 3 is now a different length. */
function staleKpRound(apiSupportsReplacement = true): RoundScores {
  const source = fictionalKpRound();
  const layout = source.layout.map((hole) => hole.number === 1 ? { ...hole, length: hole.length + 12 } : hole);
  if (!apiSupportsReplacement) return { ...source, layout };
  return { ...source, layout, kpStaleReplacement: true };
}
/** Taps "Close KP entries", then confirms in the inline confirmation. */
function confirmClose() {
  fireEvent.click(screen.getByRole('button', { name: 'Close KP entries' }));
  confirmCloseFromOpenConfirmation();
}
/** Confirms closing once the inline confirmation is already showing. */
function confirmCloseFromOpenConfirmation() {
  const confirmation = within(screen.getByRole('group', { name: 'Close KP for every group?' }));
  fireEvent.click(confirmation.getByRole('button', { name: 'Close KP for every group' }));
}
/** Saves strokes on every hole for every golfer, so no group has a par 3 left to play. */
function everyHoleScored(round: RoundScores): RoundScores {
  const cards = round.cards.map((card) => ({ ...card,
    holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'strokes' as const, strokes: 3 } })) }));
  return { ...round, cards };
}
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
describe('round KP review', () => {
  it('keeps only compact closure state without routine rule or round-pot paragraphs', () => {
    const round = fictionalKpRound();
    if (!round.kp) throw new Error('Missing fixture');
    panel({ ...round, kp: { ...round.kp, status: 'closed' } });
    expect(screen.getByRole('status')).toHaveTextContent(/^Entries closed$/);
    expect(screen.queryByText(/Closest on-green ball on each|ordinary golf scoring remains open|Round pot:|Fully allocated planned awards/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reopen KP entries' })).toBeVisible();
    const entry = within(screen.getByRole('article', { name: 'KP entry group' }));
    expect(entry.queryByRole('button')).not.toBeInTheDocument();
    expect(entry.getByText('Not entered')).toBeVisible();
    expect(entry.queryByText(/Save KP entries|Discard all round drafts/)).not.toBeInTheDocument();
  });
  it.each([1, 2])('offers one KP for group %s, choosing among its golfers by ID, not card order', (groupNumber) => {
    const source = fictionalKpRound();
    const groups = [
      { number: 1, playerIds: source.cards.slice(0, 2).map((card) => card.playerId) },
      { number: 2, playerIds: source.cards.slice(2).map((card) => card.playerId) },
    ];
    panel({ ...source, groups, cards: [...source.cards].reverse() }, undefined, groupNumber);
    const entry = within(screen.getByRole('article', { name: 'KP entry group' }));
    const selected = groups.find((group) => group.number === groupNumber);
    if (!selected) throw new Error('Missing fictional group.');
    const names = selected.playerIds.map((id) => source.cards.find((card) => card.playerId === id)?.displayName);
    expect(entry.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(entry.getByRole('button', { name: 'KP · Not entered' }));
    const sheet = within(screen.getByRole('dialog', { name: 'KP · hole 1' }));
    expect(sheet.getAllByRole('radio').map((radio) => radio.closest('label')?.textContent)).toEqual(names);
  });
  it('shows a saved ace as the group KP when entry is read-only, without an edit button', () => {
    const round = fictionalKpRound();
    if (!round.kp) throw new Error('Missing fixture');
    panel({ ...round, kp: { ...round.kp, status: 'closed' } }, undefined, 1, {
      draftFor: (id) => ({ value: id === round.cards[0]?.playerId
        ? { kind: 'measured', inches: 0, onGreen: true, measurementId: fictionalId(9100) }
        : id === round.cards[1]?.playerId ? { kind: 'no-measurement' } : undefined,
      savedValue: undefined, dirty: false, conflict: false, canReview: false }),
    });
    const entry = within(screen.getByRole('article', { name: 'KP entry group' }));
    expect(entry.getByText('Hole-in-one · 0 ft 0 in').closest('p')).toHaveTextContent(`KP · ${round.cards[0]?.displayName ?? ''} · `);
    expect(entry.queryByRole('button')).not.toBeInTheDocument();
  });
  it('keeps unauthorized rows read-only and shows round save/discard only while drafts exist', () => {
    const source = fictionalKpRound();
    const writable = source.cards[0];
    if (!writable) throw new Error('Missing golfer');
    const round = { ...source, permissions: { role: 'public' as const, writePlayerIds: [writable.playerId], canManageGames: false } };
    const view = panel(round);
    const entry = within(screen.getByRole('article', { name: 'KP entry group' }));
    fireEvent.click(entry.getByRole('button', { name: 'KP · Not entered' }));
    const sheet = within(screen.getByRole('dialog', { name: 'KP · hole 1' }));
    const enabled = sheet.getAllByRole('radio').filter((radio) => radio instanceof HTMLInputElement && !radio.disabled);
    expect(enabled.map((radio) => radio.closest('label')?.textContent)).toEqual([writable.displayName]);
    fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }));
    expect(entry.queryByRole('button', { name: 'Save KP entries' })).not.toBeInTheDocument();
    view.unmount();
    const save = vi.fn(), discard = vi.fn();
    panel(round, undefined, 1, { dirty: true, onSave: save, onDiscard: discard });
    fireEvent.click(screen.getByRole('button', { name: 'Save KP entries' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard all round drafts' }));
    expect(save).toHaveBeenCalledOnce();
    expect(discard).toHaveBeenCalledOnce();
    expect(screen.getByRole('combobox', { name: 'KP group' })).toBeDisabled();
  });
  it('retains closed-round dirty and conflict recovery without allowing a measurement save', () => {
    const round = fictionalKpRound();
    if (!round.kp) throw new Error('Missing fixture');
    const review = vi.fn(), useSaved = vi.fn(), discard = vi.fn();
    panel({ ...round, kp: { ...round.kp, status: 'closed' } }, undefined, 1, {
      dirty: true, onReview: review, onUseSaved: useSaved, onDiscard: discard,
      draftFor: () => ({ value: { kind: 'no-measurement' }, savedValue: undefined, dirty: true, conflict: true, canReview: true }),
    });
    const first = round.cards[0];
    if (!first) throw new Error('Missing golfer');
    expect(screen.getByRole('button', { name: 'Save KP entries' })).toBeDisabled();
    expect(screen.getByText('unsaved')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: `Review KP for ${first.displayName}` }));
    fireEvent.click(screen.getByRole('button', { name: `Use saved hole for ${first.displayName}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard all round drafts' }));
    expect(review).toHaveBeenCalledWith(first.playerId);
    expect(useSaved).toHaveBeenCalledWith(first.playerId);
    expect(discard).toHaveBeenCalledOnce();
  });
  it('exposes owner closure independently of scoring and hides it from public links on an older API', () => {
    const round = fictionalKpRound();
    const manage = vi.fn().mockResolvedValue(undefined);
    const view = panel(round, manage);
    confirmClose();
    expect(manage).toHaveBeenCalledWith(expect.objectContaining({ status: 'closed', decisions: [] }), 'kp-current', expect.any(String));
    view.unmount();
    panel({ ...round, permissions: { role: 'public', writePlayerIds: round.cards.map((card) => card.playerId), canManageGames: false } });
    expect(screen.queryByRole('button', { name: 'Close KP entries' })).toBeNull();
    expect(screen.getByText(/Entries open/)).toBeVisible();
  });
  it('lets a public event link close and reopen KP when the API allows it, but never set it up or settle ties', () => {
    const source = fictionalKpRound();
    if (!source.kp) throw new Error('Missing fictional KP');
    const { kp: savedKp, ...withoutKp } = source;
    const permissions = { role: 'public' as const, writePlayerIds: source.cards.map((card) => card.playerId), canManageGames: false };
    const open = { ...source, permissions, kpPublicEntryToggle: true as const };
    const manage = vi.fn().mockResolvedValue(undefined);
    const view = panel(open, manage);
    confirmClose();
    expect(manage).toHaveBeenCalledWith(expect.objectContaining({ status: 'closed', decisions: [] }), 'kp-current', expect.any(String));
    view.unmount();
    // Closed with a closest-distance tie on hole 1: reopening is offered, settling the tie is not.
    const tiedCards = open.cards.map((card) => ({ ...card, holes: card.holes.map((hole) => hole.number === 1
      ? { ...hole, score: { ...hole.score, kp: { kind: 'measured' as const, inches: 30, onGreen: true as const, measurementId: fictionalId(4000) } } }
      : hole) }));
    const closed = { ...open, cards: tiedCards, kp: { ...savedKp, status: 'closed' as const } };
    const reopened = panel(closed);
    expect(screen.getByRole('button', { name: 'Reopen KP entries' })).toBeEnabled();
    expect(screen.queryByText('Resolve exact closest-distance tie')).toBeNull();
    reopened.unmount();
    const organizer = panel({ ...closed, permissions: { ...permissions, role: 'owner', canManageGames: true } });
    expect(screen.getByText('Resolve exact closest-distance tie')).toBeVisible();
    organizer.unmount();
    panel({ ...withoutKp, permissions, kpPublicEntryToggle: true });
    expect(screen.queryByRole('button', { name: 'Configure KP Competition' })).toBeNull();
  });
  it('requires explicit extra-cent recipients and binds split decisions to exact current contenders and hole amount', () => {
    const source = fictionalKpRound();
    const cards = source.cards.map((card, index) => ({ ...card, holes: card.holes.map((hole) => ({
      ...hole, score: { ...hole.score, ...(hole.number <= 3 && index < 2 ? {
        kp: { kind: 'measured' as const, inches: index === 1 && hole.number !== 2 ? 24 : 12, onGreen: true as const, measurementId: fictionalId(900 + hole.number * 4 + index) },
      } : {}) },
    })) }));
    const round = { ...source, cards, kp: source.kp ? { ...source.kp, status: 'closed' as const } : undefined };
    if (!round.kp) throw new Error('Missing fixture');
    const manage = vi.fn().mockResolvedValue(undefined);
    panel({ ...round, kp: round.kp }, manage);
    const hole = within(screen.getByRole('article', { name: 'KP hole 2 results' }));
    const split = hole.getByRole('button', { name: 'Split tied hole prize' });
    expect(split).toBeDisabled();
    const first = source.cards[0];
    if (!first) throw new Error('Missing fixture');
    fireEvent.click(hole.getByRole('checkbox', { name: `Extra cent: ${first.displayName}` }));
    expect(split).toBeEnabled();
    fireEvent.click(split);
    expect(manage).toHaveBeenCalledWith(expect.objectContaining({ decisions: [expect.objectContaining({
      kind: 'split', holeAmountMinor: 3333, extraCentPlayerIds: [first.playerId],
      proof: calculateKp({ ...round, kp: round.kp }).holes.find((entry) => entry.number === 2)?.proof,
    })] }), 'kp-current', expect.any(String));
  });
  it('lets the owner set up KP again for the saved course when the old setup is stale and empty', () => {
    const manage = vi.fn().mockResolvedValue(undefined);
    const round = staleKpRound();
    panel(round, manage);
    expect(screen.getByText(/No KP entries are currently saved\./)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Set up KP again for the saved course' }));
    const currentContext = kpContext(round.layout, round.cards.map((card) => card.playerId), round.kpCaptureIdentity);
    expect(manage).toHaveBeenCalledWith({ version: 1, context: currentContext, status: 'open', decisions: [] },
      'kp-current', expect.any(String));
  });
  it('keeps a stale KP read-only once an entry exists, for non-owners, and for an API without the capability', () => {
    const stale = staleKpRound();
    const withEntry = { ...stale, cards: stale.cards.map((card, index) => index > 0 ? card : { ...card,
      holes: card.holes.map((hole) => hole.number === 1 ? { ...hole, score: { ...hole.score, kp: { kind: 'no-measurement' as const } } } : hole) }) };
    const publicViewer = { ...stale, permissions: { role: 'public' as const, writePlayerIds: [], canManageGames: false } };
    const olderApi = staleKpRound(false);
    for (const round of [withEntry, publicViewer, olderApi]) {
      const view = panel(round);
      expect(screen.getByText(/Saved KP layout or roster is stale/)).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Set up KP again for the saved course' })).toBeNull();
      view.unmount();
    }
  });
  it('shows no-par3 unavailability rather than inventing holes', () => {
    const source = fictionalKpRound();
    panel({ ...source, layout: source.layout.map((hole) => ({ ...hole, par: 4 })) });
    expect(screen.getByText(/No par 3 holes/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Configure KP Competition' })).toBeNull();
  });
});

describe('closing KP entries during a round', () => {
  it('asks before closing, with keeping KP open focused and the unscored par 3s named', () => {
    const manage = vi.fn().mockResolvedValue(undefined);
    panel(fictionalKpRound(), manage);
    fireEvent.click(screen.getByRole('button', { name: 'Close KP entries' }));
    expect(manage).not.toHaveBeenCalled();
    const confirmation = within(screen.getByRole('group', { name: 'Close KP for every group?' }));
    expect(confirmation.getByRole('button', { name: 'Keep KP open' })).toHaveFocus();
    expect(confirmation.getByText(/No group can enter KP on any par 3 until it is reopened here\./)).toBeVisible();
    expect(confirmation.getByText('Holes 1, 2, 3 and 4 not scored by every group yet.')).toBeVisible();
  });
  it('keeps KP open and returns focus to the trigger when the organizer backs out', () => {
    const manage = vi.fn().mockResolvedValue(undefined);
    panel(fictionalKpRound(), manage);
    fireEvent.click(screen.getByRole('button', { name: 'Close KP entries' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep KP open' }));
    expect(manage).not.toHaveBeenCalled();
    expect(screen.queryByRole('group', { name: 'Close KP for every group?' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close KP entries' })).toHaveFocus();
  });
  it('backs out with Escape', () => {
    const manage = vi.fn().mockResolvedValue(undefined);
    panel(fictionalKpRound(), manage);
    fireEvent.click(screen.getByRole('button', { name: 'Close KP entries' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Keep KP open' }), { key: 'Escape' });
    expect(manage).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Close KP entries' })).toHaveFocus();
  });
  it('omits the unscored warning once every group has scored every par 3', () => {
    panel(everyHoleScored(fictionalKpRound()));
    fireEvent.click(screen.getByRole('button', { name: 'Close KP entries' }));
    expect(screen.getByRole('group', { name: 'Close KP for every group?' })).toBeVisible();
    expect(screen.queryByText(/not scored by every group yet/)).toBeNull();
  });
  it('reads only saved scores: a group\'s unsaved draft does not mark its par 3 played', () => {
    const round = fictionalKpRound();
    panel(round, undefined, 1, { dirty: false, draftFor: () => ({ value: { kind: 'no-measurement' }, savedValue: undefined,
      dirty: true, conflict: false, canReview: false }) });
    fireEvent.click(screen.getByRole('button', { name: 'Close KP entries' }));
    expect(screen.getByText('Holes 1, 2, 3 and 4 not scored by every group yet.')).toBeVisible();
  });
  it('asks the public event link to confirm too, when the API allows it to close KP', () => {
    const source = fictionalKpRound();
    const permissions = { role: 'public' as const, writePlayerIds: source.cards.map((card) => card.playerId), canManageGames: false };
    const manage = vi.fn().mockResolvedValue(undefined);
    panel({ ...source, permissions, kpPublicEntryToggle: true }, manage);
    fireEvent.click(screen.getByRole('button', { name: 'Close KP entries' }));
    expect(manage).not.toHaveBeenCalled();
    confirmCloseFromOpenConfirmation();
    expect(manage).toHaveBeenCalledWith(expect.objectContaining({ status: 'closed', decisions: [] }), 'kp-current', expect.any(String));
  });
  it.each([
    ['busy', { busy: true }],
    ['holding unsaved drafts', { dirty: true }],
  ])('disables closing and reopening while %s', (_state, props) => {
    const round = fictionalKpRound();
    if (!round.kp) throw new Error('Missing fixture');
    const view = panel(round, undefined, 1, props);
    expect(screen.getByRole('button', { name: 'Close KP entries' })).toBeDisabled();
    view.unmount();
    panel({ ...round, kp: { ...round.kp, status: 'closed' } }, undefined, 1, props);
    expect(screen.getByRole('button', { name: 'Reopen KP entries' })).toBeDisabled();
  });
  it('starts the confirmation over when a refresh closes and then reopens KP', () => {
    const round = fictionalKpRound();
    if (!round.kp) throw new Error('Missing fixture');
    const view = panel(round);
    fireEvent.click(screen.getByRole('button', { name: 'Close KP entries' }));
    // Another scorer closes KP, then reopens it, while this confirmation is still showing.
    view.rerender(panelElement({ ...round, kp: { ...round.kp, status: 'closed' } }));
    view.rerender(panelElement(round));
    expect(screen.queryByRole('group', { name: 'Close KP for every group?' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close KP entries' })).toBeEnabled();
  });
  it('keeps focus on the KP state while closing, then moves it to Reopen once the close is saved', async () => {
    const round = fictionalKpRound();
    if (!round.kp) throw new Error('Missing fixture');
    let acknowledge: (value: undefined) => void = () => undefined;
    const manage = vi.fn(() => new Promise<undefined>((resolve) => { acknowledge = resolve; }));
    const view = panel(round, manage);
    confirmClose();
    expect(screen.getByRole('status')).toHaveFocus();
    // The server acknowledges and the saved round now reads closed.
    await act(async () => { acknowledge(undefined); await Promise.resolve(); });
    view.rerender(panelElement({ ...round, kp: { ...round.kp, status: 'closed' } }, manage));
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Reopen KP entries' })).toHaveFocus(); });
  });
  it('moves focus to Retry when a close is not confirmed', async () => {
    const manage = vi.fn().mockRejectedValue(new Error('Fictional lost KP response.'));
    panel(fictionalKpRound(), manage);
    confirmClose();
    expect(await screen.findByText('Fictional lost KP response.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry same KP request' })).toHaveFocus();
  });
  it('moves focus to Close once a reopen is saved', async () => {
    const round = fictionalKpRound();
    if (!round.kp) throw new Error('Missing fixture');
    const manage = vi.fn().mockResolvedValue(undefined);
    const view = panel({ ...round, kp: { ...round.kp, status: 'closed' } }, manage);
    fireEvent.click(screen.getByRole('button', { name: 'Reopen KP entries' }));
    await act(async () => { await Promise.resolve(); });
    view.rerender(panelElement(round, manage));
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Close KP entries' })).toHaveFocus(); });
  });
  it('reopens in one step, since reopening loses no entry', () => {
    const round = fictionalKpRound();
    if (!round.kp) throw new Error('Missing fixture');
    const manage = vi.fn().mockResolvedValue(undefined);
    panel({ ...round, kp: { ...round.kp, status: 'closed' } }, manage);
    fireEvent.click(screen.getByRole('button', { name: 'Reopen KP entries' }));
    expect(manage).toHaveBeenCalledWith(expect.objectContaining({ status: 'open', decisions: [] }), 'kp-current', expect.any(String));
  });
});
