import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { strokeGameFixture, strokeGameId, strokeGamesRound } from '../../domain/stroke-games.test-support';
import type { RoundScores } from '../../domain/scoring';
import type { SixesGameDefinition } from '../../domain/sixes';
import { OwnerScoresView } from './OwnerScoresView';
import { memoryScores } from './scoring.test-support';
import { planGroup } from './save-group';
import type { HoleDraft } from './entry-state';
import { entryKey } from './entry-state';

/** A 9-hole foursome playing 3s with tee-flip first teams, nothing scored yet, starting on hole 4. */
function fixture() {
  const f = strokeGameFixture(9);
  const ids = f.cards.map((card) => card.playerId);
  const game: SixesGameDefinition = { id: strokeGameId(1900), name: 'Fictional 3s', kind: 'sixes', version: 1,
    basis: 'gross', groupNumber: 1, playerIds: ids, rotationHoles: 3, orderMode: 'tee-flip', highLowSweep: false,
    stakeMinor: null };
  const base = strokeGamesRound(f);
  const round: RoundScores = { ...base, setupLocked: false, supportedGameKinds: ['sixes'],
    groups: base.groups.map((group) => ({ ...group, startingHole: 4 })),
    cards: base.cards.map((card) => ({ ...card, holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'unplayed' as const } })) })),
    games: { configuration: { eventId: base.eventId, roundId: base.roundId, etag: 'fictional-game-revision', games: [game] },
      results: [] } };
  return { ids, game, round };
}

describe('Sixes in the scoring workflow', () => {
  it('chooses P1-P4 above the score fields, saves it once on the group-first card, then shows only current teams', async () => {
    const { ids, game, round } = fixture();
    const store = memoryScores(round);
    const user = userEvent.setup();
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '4');
    const firstScorer = round.cards[0];
    if (!firstScorer) throw new Error('Missing fictional golfer.');
    const firstPosition = screen.getByLabelText('First in tee flip');
    expect(firstPosition.compareDocumentPosition(screen.getByRole('textbox', { name: `${firstScorer.displayName} score` }))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Tee flip order: golfer 3, golfer 1, golfer 4, golfer 2.
    const order = [ids[2], ids[0], ids[3], ids[1]].map((id) => id ?? '');
    for (const [index, label] of ['First', 'Second', 'Third', 'Fourth'].entries()) {
      await user.selectOptions(screen.getByLabelText(`${label} in tee flip`), order[index] ?? '');
    }
    const names = order.map((id) => round.cards.find((card) => card.playerId === id)?.displayName ?? '');
    expect(screen.getByText(/Partner preview/)).toHaveTextContent(`${names[0] ?? ''} + ${names[1] ?? ''} vs ${names[2] ?? ''} + ${names[3] ?? ''}`);
    expect(store.client.save).not.toHaveBeenCalled();
    // Nothing is saved yet, so choosing golfers must not claim scores already exist.
    expect(screen.queryByText(/Scores already exist/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Par for blanks' }));
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('form', { name: 'Group 1 hole 5 entry' });
    const first = vi.mocked(store.client.save).mock.calls[0];
    expect(first?.[2]).toBe(ids[0]);
    expect(first?.[3]).toBe(4);
    expect(first?.[4].sixes).toEqual([{ number: 4, gameId: game.id, gameEtag: 'fictional-game-revision', order: { playerIds: order } }]);
    expect(store.client.save).toHaveBeenCalledTimes(4);
    // Only the group-first golfer's save carries the order.
    expect(vi.mocked(store.client.save).mock.calls.slice(1).every((call) => call[4].sixes === undefined)).toBe(true);
    expect(screen.queryByLabelText('First in tee flip')).not.toBeInTheDocument();
    const teams = within(screen.getByRole('region', { name: `${game.name} current teams` }));
    expect(teams.getByText(new RegExp(`${names[0] ?? ''} \\+ ${names[1] ?? ''}`, 'u'))).toBeVisible();
  });

  it('sends players back to the first played hole to recover a missing order, inferring no partners', async () => {
    const { round } = fixture();
    const scored = { ...round, setupLocked: true, cards: round.cards.map((card, index) => index !== 1 ? card : { ...card,
      etag: 'fictional-card-1', updatedAt: '2026-01-01T00:00:00Z',
      holes: card.holes.map((hole) => hole.number === 4 ? { ...hole, score: { kind: 'strokes' as const, strokes: 4 } } : hole) }) };
    const store = memoryScores({ ...scored, lastUpdatedAt: '2026-01-01T00:00:00Z' });
    const user = userEvent.setup();
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '6');
    expect(screen.getByText(/Return to first played hole 4 to recover it; no partners are inferred/)).toBeVisible();
    expect(screen.queryByLabelText('First in tee flip')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '4');
    expect(screen.getByText(/Saving the recovered order is marked late by the server/)).toBeVisible();
  });

  it('saves the strokes of a draft whose staged order belongs to a game deleted since, without the order', () => {
    const { ids, game, round } = fixture();
    const anchor = ids[0] ?? '';
    const deleted: RoundScores = { ...round, games: { configuration: { eventId: round.eventId, roundId: round.roundId,
      etag: 'fictional-game-revision-2', games: [] }, results: [] } };
    const cardEtag = round.cards.find((card) => card.playerId === anchor)?.etag ?? null;
    const staged: HoleDraft = { text: '4', baseEtag: cardEtag, status: 'draft', rawEdited: true,
      sixes: [{ number: 4, gameId: game.id, gameEtag: 'fictional-game-revision', order: { playerIds: ids } }] };
    const plan = planGroup(deleted, [anchor], 4, new Map([[entryKey(anchor, 4), staged]]));
    expect(plan.invalid).toEqual([]);
    expect(plan.writes.map((write) => write.score)).toEqual([{ kind: 'strokes', strokes: 4 }]);
    expect(plan.writes[0]?.draft.sixes).toBeUndefined();
  });

  it('retries a sent draft with a new request once a deleted game’s order is dropped from it', () => {
    const { ids, game, round } = fixture();
    const anchor = ids[0] ?? '';
    const deleted: RoundScores = { ...round, games: { configuration: { eventId: round.eventId, roundId: round.roundId,
      etag: 'fictional-game-revision-2', games: [] }, results: [] } };
    const cardEtag = round.cards.find((card) => card.playerId === anchor)?.etag ?? null;
    const order = { number: 4, gameId: game.id, gameEtag: 'fictional-game-revision', order: { playerIds: ids } };
    const sent: HoleDraft = { text: '4', baseEtag: cardEtag, status: 'failed', rawEdited: true, mustWrite: true,
      attempt: { id: 'fictional-first-request', etag: cardEtag, sent: true }, sixes: [order] };
    const plan = planGroup(deleted, [anchor], 4, new Map([[entryKey(anchor, 4), sent]]));
    // The first request carried the order; resending its ID without it would be refused as a different request.
    expect(plan.writes[0]?.draft.attempt).toBeUndefined();
    // If the first request did save, the card moved on, so the changed draft becomes a conflict for review.
    const committed: RoundScores = { ...deleted, cards: deleted.cards.map((card) => card.playerId === anchor
      ? { ...card, etag: 'fictional-card-after-first-request' } : card) };
    expect(planGroup(committed, [anchor], 4, new Map([[entryKey(anchor, 4), sent]])).conflicts).toEqual([anchor]);
    // A sent draft that loses nothing keeps its request ID for an exact retry.
    const kept = planGroup(round, [anchor], 4, new Map([[entryKey(anchor, 4), sent]]));
    expect(kept.writes[0]?.draft.attempt?.id).toBe('fictional-first-request');
  });

  it('treats a staged order as a conflict when another scorer already saved a different one', () => {
    const { ids, game, round } = fixture();
    const anchor = ids[0] ?? '';
    const savedOrder = { number: 4, gameId: game.id, gameEtag: 'fictional-game-revision', order: { playerIds: ids } };
    const refreshed: RoundScores = { ...round, cards: round.cards.map((card) => card.playerId !== anchor ? card : {
      ...card, etag: 'fictional-card-2', holes: card.holes.map((hole) => hole.number === 4
        ? { ...hole, score: { kind: 'strokes' as const, strokes: 4, sixes: [savedOrder] } } : hole) }) };
    const staged: HoleDraft = { text: '4', baseEtag: 'fictional-card-2', status: 'draft',
      sixes: [{ ...savedOrder, order: { playerIds: [...ids].reverse() } }] };
    const plan = planGroup(refreshed, [anchor], 4, new Map([[entryKey(anchor, 4), staged]]));
    expect(plan.conflicts).toEqual([anchor]);
    expect(plan.writes).toEqual([]);
    // Resending the very order that is saved is not a conflict.
    const same = planGroup(refreshed, [anchor], 4, new Map([[entryKey(anchor, 4), { ...staged, sixes: [savedOrder] }]]));
    expect(same.conflicts).toEqual([]);
  });

  it('lets the scorer clear a half-chosen order and save the scores, leaving the order pending', async () => {
    const { ids, round } = fixture();
    const store = memoryScores(round);
    const user = userEvent.setup();
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await user.selectOptions(screen.getByLabelText('Jump to hole'), '4');
    await user.selectOptions(screen.getByLabelText('First in tee flip'), ids[2] ?? '');
    await user.click(screen.getByRole('button', { name: 'Par for blanks' }));
    // A partial order cannot be saved...
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(store.client.save).not.toHaveBeenCalled();
    // ...but clearing it saves the raw scores, with no order sent.
    await user.click(screen.getByRole('button', { name: 'Clear order' }));
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    await screen.findByRole('form', { name: 'Group 1 hole 5 entry' });
    expect(store.client.save).toHaveBeenCalledTimes(4);
    expect(vi.mocked(store.client.save).mock.calls.every((call) => call[4].sixes === undefined)).toBe(true);
  });
});
