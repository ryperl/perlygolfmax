import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { WolfGameDefinition, WolfHoleRecord } from '../../domain/wolf';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { strokeGameFixture, strokeGameId, strokeGamesRound } from '../../domain/stroke-games.test-support';
import { RoundGamesPanel } from './RoundGamesPanel';
import { withWolfAt } from './wolf-order-draft';

/** A scored round holding the given games; the group-first card can carry Wolf records on hole 1. */
function scoredRound(games: readonly RoundGameDefinition[], orderSupported = true, records: readonly WolfHoleRecord[] = []): RoundScores {
  const base = strokeGamesRound(strokeGameFixture(18));
  const anchor = base.groups[0]?.playerIds[0];
  const cards = base.cards.map((card) => card.playerId !== anchor ? card : { ...card, holes: card.holes.map((hole) =>
    hole.number === 1 ? { ...hole, score: { ...hole.score, wolf: records } } : hole) });
  return { ...base, cards, setupLocked: true, gameHandicapRules: 1, supportedGameKinds: ['stableford', 'wolf'],
    wolfRulesVersions: [1, 2], wolfOrderVersion: 1, wolfHighLowSweep: true, internalGamesSupported: true,
    gameCalculationsVersion: 2, scoredGameSettings: true, ...(orderSupported ? { scoredWolfOrder: true as const } : {}),
    games: { configuration: { eventId: base.eventId, roundId: base.roundId, etag: 'fictional-scored-games', games }, results: [] } };
}

function golfers(): readonly string[] {
  return strokeGameFixture(18).cards.map((card) => card.playerId).slice(0, 4);
}

function wolf(extra: Partial<WolfGameDefinition> = {}): WolfGameDefinition {
  return { id: strokeGameId(963), name: 'Fictional Wolf', kind: 'wolf', version: 2, basis: 'gross', groupNumber: 1,
    playerIds: golfers(), allowPig: true, stakeMinor: 100, ...extra };
}

function show(round: RoundScores) {
  const onSave = vi.fn().mockResolvedValue(null);
  render(<RoundGamesPanel round={round} busy={false} onDirtyChange={vi.fn()} onSave={onSave}
    onRefresh={vi.fn().mockResolvedValue(round)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Fictional Wolf' }));
  return onSave;
}

describe('earned Wolf order after scoring', () => {
  it('swaps two Wolves and saves the earlier order as history', async () => {
    const ids = golfers();
    const onSave = show(scoredRound([wolf()]));
    const order = screen.getByRole('group', { name: 'Wolf order' });
    fireEvent.change(within(order).getByLabelText('First Wolf'), { target: { value: ids[1] } });
    expect(within(order).getByLabelText('Second Wolf')).toHaveValue(ids[0]);
    expect(screen.getByText(/The Wolf order, stake and rules can still change/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    expect(onSave.mock.calls[0]?.[0]).toEqual([wolf({ playerIds: withWolfAt(ids, 0, ids[1] ?? ''), earlierOrders: [ids] })]);
  });

  it('starts a first-tee game from the order chosen on the tee, and keeps it when only the stake changes', async () => {
    const ids = golfers();
    const reversed = [...ids].reverse();
    const firstTee = wolf({ orderMode: 'first-tee-v1' });
    const receipt: WolfHoleRecord = { number: 1, choice: { gameId: firstTee.id, gameEtag: 'fictional', mode: 'order' },
      order: { playerIds: reversed } };
    const onSave = show(scoredRound([firstTee], true, [receipt]));
    expect(within(screen.getByRole('group', { name: 'Wolf order' })).getByLabelText('First Wolf')).toHaveValue(reversed[0]);
    fireEvent.change(screen.getByLabelText('Stake per dot difference ($)'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...firstTee, stakeMinor: 200 }]);
  });

  it('waits for a first-tee order before it can change', () => {
    show(scoredRound([wolf({ orderMode: 'first-tee-v1' })]));
    const order = screen.getByRole('group', { name: 'Wolf order' });
    expect(order).toBeDisabled();
    expect(within(order).getByText(/Choose the Wolf order on this group's first tee first/)).toBeVisible();
  });

  it('keeps the order locked on an API that does not advertise changing it', () => {
    show(scoredRound([wolf()], false));
    expect(screen.queryByRole('group', { name: 'Wolf order' })).not.toBeInTheDocument();
  });
});
