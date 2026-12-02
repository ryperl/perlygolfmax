import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NassauGameDefinition } from '../../domain/nassau';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { strokeGameFixture, strokeGameId, strokeGamesRound } from '../../domain/stroke-games.test-support';
import { RoundGamesPanel } from './RoundGamesPanel';

/** A scored round holding the given games, from an API that may or may not let Nassau sides change. */
function scoredRound(games: readonly RoundGameDefinition[], sidesSupported = true): RoundScores {
  const base = strokeGamesRound(strokeGameFixture(18));
  return { ...base, setupLocked: true, gameHandicapRules: 1, supportedGameKinds: ['stableford', 'nassau'],
    gameCalculationsVersion: 2, scoredGameSettings: true,
    ...(sidesSupported ? { scoredGameSides: true as const } : {}),
    games: { configuration: { eventId: base.eventId, roundId: base.roundId, etag: 'fictional-scored-games', games }, results: [] } };
}

function golfers(): readonly string[] {
  return strokeGameFixture(18).cards.map((card) => card.playerId);
}

/** 2 vs 2 best ball: the first two golfers against the last two. */
function nassau(sidesVersion?: number): NassauGameDefinition {
  const ids = golfers();
  return { id: strokeGameId(960), name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'gross', groupNumber: 1,
    variant: 'two-v-two-best-ball', automaticPresses: false,
    sides: [{ id: strokeGameId(961), name: 'Fictional Red', playerIds: ids.slice(0, 2) },
      { id: strokeGameId(962), name: 'Fictional Blue', playerIds: ids.slice(2) }],
    stakes: { currency: 'USD', frontMinor: 100, backMinor: 100, overallMinor: 200 },
    ...(sidesVersion === undefined ? {} : { sidesVersion }) };
}

function show(round: RoundScores) {
  const onSave = vi.fn().mockResolvedValue(null);
  render(<RoundGamesPanel round={round} busy={false} onDirtyChange={vi.fn()} onSave={onSave}
    onRefresh={vi.fn().mockResolvedValue(round)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Fictional Nassau' }));
  return onSave;
}

describe('Nassau sides after scoring', () => {
  it('lets a scored Nassau swap partners and saves the next sides version', async () => {
    const ids = golfers();
    const onSave = show(scoredRound([nassau()]));
    const sides = screen.getByRole('group', { name: 'Sides' });
    // Free the third golfer first, since a golfer can only be picked once.
    fireEvent.change(within(sides).getByLabelText('Team 2 golfer 1'), { target: { value: '' } });
    fireEvent.change(within(sides).getByLabelText('Team 1 golfer 2'), { target: { value: ids[2] } });
    fireEvent.change(within(sides).getByLabelText('Team 2 golfer 1'), { target: { value: ids[1] } });
    expect(screen.getByText(/Sides, stakes and rules can still change/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    const game = nassau();
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...game, sidesVersion: 1, sides: [
      { ...game.sides[0], playerIds: [ids[0], ids[2]] }, { ...game.sides[1], playerIds: [ids[1], ids[3]] },
    ] }]);
  });

  it('keeps the saved sides version when only the stake or a team name changes', async () => {
    const onSave = show(scoredRound([nassau(2)]));
    fireEvent.change(within(screen.getByRole('group', { name: 'Sides' })).getByLabelText('Team 1 name'),
      { target: { value: 'Fictional Crimson' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    const game = nassau(2);
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...game, sides: [{ ...game.sides[0], name: 'Fictional Crimson' }, game.sides[1]] }]);
  });

  it('keeps the sides locked on an API that does not advertise changing them', () => {
    show(scoredRound([nassau()], false));
    expect(screen.queryByRole('group', { name: 'Sides' })).not.toBeInTheDocument();
    for (const select of within(screen.getByRole('group', { name: 'Edit game' })).getAllByRole('combobox')) {
      expect(select).toBeDisabled();
    }
    expect(screen.getByText(/locks the golfers, sides and order of this game/)).toBeVisible();
  });
});
