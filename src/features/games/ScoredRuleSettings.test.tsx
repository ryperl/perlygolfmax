import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NassauGameDefinition } from '../../domain/nassau';
import type { WolfGameDefinition } from '../../domain/wolf';
import type { ChurchieGameDefinition } from '../../domain/churchie';
import { defaultChurchieSpecialSelections } from '../../domain/churchie';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { strokeGameFixture, strokeGameId, strokeGamesRound } from '../../domain/stroke-games.test-support';
import { dotsFixture } from '../dots/dots.test-support';
import { setupUser } from '../../test/user-event';
import { RoundGamesPanel } from './RoundGamesPanel';

/** A scored round holding the given games, from an API that lets their settings change after scoring. */
function scoredRound(games: readonly RoundGameDefinition[], settingsSupported = true): RoundScores {
  const f = strokeGameFixture(18);
  const base = strokeGamesRound(f);
  return { ...base, setupLocked: true, gameHandicapRules: 1, wolfRulesVersions: [1, 2], wolfHighLowSweep: true,
    supportedGameKinds: ['stableford', 'wolf', 'nassau', 'dots', 'churchy'], internalGamesSupported: true,
    churchyEnabled: true, churchyRulesVersions: [3], churchyCustomNames: true, gameCalculationsVersion: 2,
    ...(settingsSupported ? { scoredGameSettings: true as const } : {}),
    games: { configuration: { eventId: base.eventId, roundId: base.roundId, etag: 'fictional-scored-games', games }, results: [] } };
}

function golfers(): readonly string[] {
  return strokeGameFixture(18).cards.map((card) => card.playerId);
}

function nassau(): NassauGameDefinition {
  const ids = golfers();
  return { id: strokeGameId(960), name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'gross', groupNumber: 1,
    variant: 'two-v-two-best-ball', automaticPresses: false,
    sides: [{ id: strokeGameId(961), name: 'Fictional Red', playerIds: ids.slice(0, 2) },
      { id: strokeGameId(962), name: 'Fictional Blue', playerIds: ids.slice(2) }],
    stakes: { currency: 'USD', frontMinor: 100, backMinor: 100, overallMinor: 200 } };
}

function show(round: RoundScores) {
  const onSave = vi.fn().mockResolvedValue(null);
  render(<RoundGamesPanel round={round} busy={false} onDirtyChange={vi.fn()} onSave={onSave}
    onRefresh={vi.fn().mockResolvedValue(round)} />);
  return onSave;
}

describe('game settings that stay editable after scoring', () => {
  it('lets a scored Nassau change its score basis and handicap rule with the basis buttons, keeping its sides', async () => {
    const user = setupUser();
    const game = nassau();
    const onSave = show(scoredRound([game]));
    await user.click(screen.getByRole('button', { name: 'Edit Fictional Nassau' }));
    for (const select of within(screen.getByRole('group', { name: 'Edit game' })).getAllByRole('combobox')) {
      expect(select).toBeDisabled();
    }
    const rules = screen.getByRole('group', { name: 'Rules' });
    const basis = within(rules).getByRole('radiogroup', { name: 'Score basis' });
    expect(within(basis).getByRole('radio', { name: 'Gross' })).toBeChecked();
    await user.click(within(basis).getByRole('radio', { name: 'Strokes off low' }));
    expect(within(basis).getByRole('radio', { name: 'Strokes off low' })).toBeChecked();
    expect(within(rules).getByText(/keeps its score basis and handicap rule/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...game, basis: 'net', handicapRule: 'group-low-v1' }]);
  });

  it('keeps a scored net game on its saved legacy rule until another basis is chosen', () => {
    const game = { ...nassau(), basis: 'net' as const };
    show(scoredRound([game]));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Fictional Nassau' }));
    const basis = within(screen.getByRole('group', { name: 'Rules' })).getByRole('radiogroup', { name: 'Score basis' });
    const labels = within(basis).getAllByRole('radio').map((radio) => radio.closest('label')?.textContent);
    expect(labels).toEqual(['Gross', 'Full handicap', 'Strokes off low', 'Saved net rule']);
    expect(within(basis).getByRole('radio', { name: 'Saved net rule' })).toBeChecked();
  });

  it('offers only the stakes on an API that does not advertise settings after scoring', () => {
    show(scoredRound([nassau()], false));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Fictional Nassau' }));
    expect(screen.queryByRole('group', { name: 'Rules' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Front stake per side ($)')).toBeEnabled();
    expect(screen.getByText(/Only the money can change/)).toBeVisible();
  });

  it('lets a scored earned Wolf turn on High/Low Sweep, but keeps its golfers', async () => {
    const ids = golfers();
    const wolf: WolfGameDefinition = { id: strokeGameId(963), name: 'Fictional Wolf', kind: 'wolf', version: 2, basis: 'gross',
      groupNumber: 1, playerIds: ids.slice(0, 4), allowPig: true, stakeMinor: 100, handicapRule: 'full-course-v1' };
    const onSave = show(scoredRound([wolf]));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Fictional Wolf' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Rules' })).getByLabelText('High/Low Sweep'));
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...wolf, highLowSweep: true }]);
  });

  it('lets scored Dots switch a special off, with the golfers and mode locked', async () => {
    const { game, round } = dotsFixture();
    const onSave = show({ ...round, ...scoredRound([game]), supportedGameKinds: ['dots'] });
    fireEvent.click(screen.getByRole('button', { name: 'Edit Fictional specials' }));
    const settings = screen.getByRole('group', { name: 'Dots settings' });
    for (const choice of within(within(settings).getByRole('radiogroup', { name: 'Dots mode' })).getAllByRole('radio')) {
      expect(choice).toBeDisabled();
    }
    fireEvent.click(within(settings).getByLabelText('Sandy'));
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...game, specials: game.specials.filter((special) => special.kind !== 'sandy') }]);
  });

  it('lets a scored Churchie game switch a special off, but not change its order mode', async () => {
    const ids = golfers();
    const churchie: ChurchieGameDefinition = { id: strokeGameId(964), name: 'Churchie', kind: 'churchy', version: 3, basis: 'net',
      currency: 'USD', groupNumber: 1, playerIds: ids.slice(0, 4), amountPerDotMinor: 100, orderMode: 'tee',
      specials: defaultChurchieSpecialSelections };
    const onSave = show(scoredRound([churchie]));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Churchie' }));
    const setup = screen.getByRole('region', { name: 'Churchie setup' });
    expect(within(setup).getByLabelText('Choose Churchie partners')).toBeDisabled();
    fireEvent.click(within(setup).getByLabelText('Sandy'));
    fireEvent.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalledTimes(1); });
    expect(onSave.mock.calls[0]?.[0]).toEqual([{ ...churchie,
      specials: churchie.specials.filter((special) => special.kind !== 'sandy') }]);
  });
});
