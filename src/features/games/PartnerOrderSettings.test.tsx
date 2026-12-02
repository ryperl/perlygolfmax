import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { WolfGameDefinition, WolfHoleRecord } from '../../domain/wolf';
import type { SixesGameDefinition, SixesHoleRecord } from '../../domain/sixes';
import type { DotsGameDefinition, DotsHoleRecord } from '../../domain/dots';
import type { ChurchieGameDefinitionV3 } from '../../domain/churchie';
import { defaultChurchieSpecialSelections } from '../../domain/churchie';
import type { RoundGameDefinition } from '../../domain/games';
import type { HoleScore, RoundScores } from '../../domain/scoring';
import { strokeGameFixture, strokeGameId, strokeGamesRound } from '../../domain/stroke-games.test-support';
import { RoundGamesPanel } from './RoundGamesPanel';
import { withGolferAt } from './partner-order';

/** A scored round holding the given games; the group-first card can carry Wolf records on hole 1. */
function scoredRound(games: readonly RoundGameDefinition[], orderSupported = true, records: readonly WolfHoleRecord[] = [],
  sixes: readonly SixesHoleRecord[] = []): RoundScores {
  const base = strokeGamesRound(strokeGameFixture(18));
  const anchor = base.groups[0]?.playerIds[0];
  const cards = base.cards.map((card) => card.playerId !== anchor ? card : { ...card, holes: card.holes.map((hole) =>
    hole.number === 1 ? { ...hole, score: { ...hole.score, wolf: records, sixes } } : hole) });
  const orders = orderSupported ? { scoredWolfOrder: true as const, scoredSixesOrder: true as const } : {};
  return { ...base, cards, setupLocked: true, gameHandicapRules: 1, supportedGameKinds: ['stableford', 'wolf', 'sixes'],
    wolfRulesVersions: [1, 2], wolfOrderVersion: 1, wolfHighLowSweep: true, internalGamesSupported: true,
    gameCalculationsVersion: 2, scoredGameSettings: true, ...orders,
    games: { configuration: { eventId: base.eventId, roundId: base.roundId, etag: 'fictional-scored-games', games }, results: [] } };
}

function golfers(): readonly string[] {
  return strokeGameFixture(18).cards.map((card) => card.playerId).slice(0, 4);
}

function wolf(extra: Partial<WolfGameDefinition> = {}): WolfGameDefinition {
  return { id: strokeGameId(963), name: 'Fictional Wolf', kind: 'wolf', version: 2, basis: 'gross', groupNumber: 1,
    playerIds: golfers(), allowPig: true, stakeMinor: 100, ...extra };
}

function show(round: RoundScores, name = 'Fictional Wolf') {
  const onSave = vi.fn().mockResolvedValue(null);
  render(<RoundGamesPanel round={round} busy={false} onDirtyChange={vi.fn()} onSave={onSave}
    onRefresh={vi.fn().mockResolvedValue(round)} />);
  fireEvent.click(screen.getByRole('button', { name: `Edit ${name}` }));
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
    expect(onSave.mock.calls[0]?.[0]).toEqual([wolf({ playerIds: withGolferAt(ids, 0, ids[1] ?? ''), earlierOrders: [ids] })]);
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
    expect(within(order).getByText(/Choose the order on this group's first hole first/)).toBeVisible();
  });

  it('keeps the order locked on an API that does not advertise changing it', () => {
    show(scoredRound([wolf()], false));
    expect(screen.queryByRole('group', { name: 'Wolf order' })).not.toBeInTheDocument();
  });
});

describe('Sixes order after scoring', () => {
  function sixes(): SixesGameDefinition {
    return { id: strokeGameId(964), name: 'Fictional Sixes', kind: 'sixes', version: 1, basis: 'gross', groupNumber: 1,
      playerIds: golfers(), rotationHoles: 6, orderMode: 'approach', highLowSweep: false, stakeMinor: 100 };
  }

  function receipt(game: SixesGameDefinition, playerIds: readonly string[]): SixesHoleRecord {
    return { number: 1, gameId: game.id, gameEtag: 'fictional', order: { playerIds } };
  }

  it('starts from the order chosen on the first hole and saves a new one with its history', async () => {
    const game = sixes();
    const chosen = [...golfers()].reverse();
    const onSave = show(scoredRound([game], true, [], [receipt(game, chosen)]), 'Fictional Sixes');
    const order = screen.getByRole('group', { name: 'Sixes order' });
    expect(within(order).getByLabelText('Closest approach')).toHaveValue(chosen[0]);
    fireEvent.change(within(order).getByLabelText('Closest approach'), { target: { value: chosen[1] } });
    expect(screen.getByText(/every played hole is scored with the new teams/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...game, playerIds: withGolferAt(chosen, 0, chosen[1] ?? ''), earlierOrders: [chosen] }]);
  });

  it('waits for the order to be chosen on the first hole', () => {
    show(scoredRound([sixes()]), 'Fictional Sixes');
    expect(screen.getByRole('group', { name: 'Sixes order' })).toBeDisabled();
  });
});

describe('rotating Dots and Churchie order after scoring', () => {
  /** A scored round where the first-hole record holds Dots claims or a Churchie order, as given. */
  function rotationRound(games: readonly RoundGameDefinition[], hole: Pick<HoleScore, 'dots' | 'churchy'>): RoundScores {
    const round = scoredRound(games);
    const anchor = round.groups[0]?.playerIds[0];
    const cards = round.cards.map((card) => card.playerId !== anchor ? card : { ...card, holes: card.holes.map((entry) =>
      entry.number === 1 ? { ...entry, score: { ...entry.score, ...hole } } : entry) });
    return { ...round, cards, scoredRotationOrder: true, supportedGameKinds: ['stableford', 'dots', 'churchy'],
      dotsRulesVersions: [1, 2, 3], dotsHighLowVersion: 2, churchyEnabled: true, churchyRulesVersions: [1, 2, 3],
      churchyCustomNames: true };
  }

  it('saves a new rotating Dots order with its history', async () => {
    const ids = golfers();
    const dots: DotsGameDefinition = { id: strokeGameId(965), name: 'Fictional Dots', kind: 'dots', version: 2, mode: 'rotating',
      rotationHoles: 3, groupNumber: 1, playerIds: ids, specials: [{ kind: 'sandy', units: 1 }], stakeMinor: 100 };
    const receipt: DotsHoleRecord = { number: 1, gameId: dots.id, gameEtag: 'fictional', players: [], contests: [],
      rotation: { playerIds: ids } };
    const onSave = show(rotationRound([dots], { dots: [receipt] }), 'Fictional Dots');
    const order = screen.getByRole('group', { name: 'Dots order' });
    fireEvent.change(within(order).getByLabelText('Second in tee flip'), { target: { value: ids[2] } });
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...dots, playerIds: withGolferAt(ids, 1, ids[2] ?? ''), earlierOrders: [ids] }]);
  });

  it('saves a new tee-order Churchie order with its history', async () => {
    const ids = golfers();
    const churchie: ChurchieGameDefinitionV3 = { id: strokeGameId(966), name: 'Fictional Churchie', kind: 'churchy', version: 3,
      basis: 'net', groupNumber: 1, playerIds: ids, currency: 'USD', amountPerDotMinor: 50, orderMode: 'tee',
      specials: defaultChurchieSpecialSelections };
    const onSave = show(rotationRound([churchie], {}), 'Fictional Churchie');
    const order = screen.getByRole('group', { name: 'Churchie order' });
    fireEvent.change(within(order).getByLabelText('Churchie P1'), { target: { value: ids[3] } });
    expect(screen.getByText(/The order, specials, the handicap rule and the amount per dot can still change/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...churchie, playerIds: withGolferAt(ids, 0, ids[3] ?? ''), earlierOrders: [ids] }]);
  });
});
