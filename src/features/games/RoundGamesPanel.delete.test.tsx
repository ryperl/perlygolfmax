import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fictionalId } from '../../client/catalog.test-support';
import { EventChangedError } from '../../client/events';
import { fictionalRoundScores, gameResult, withGameResults } from '../../client/scoring.test-support';
import type { DotsGameDefinition } from '../../domain/dots';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { stablefordPoints } from '../../domain/stableford';
import type { WolfGameDefinition } from '../../domain/wolf';
import { RoundGamesPanel } from './index';
import type { RoundGamesPanelProps } from './index';

const ids = fictionalRoundScores.cards.map((card) => card.playerId);
const points: RoundGameDefinition = { id: fictionalId(3701), name: 'Fictional Stableford', preset: 'standard',
  basis: 'gross', handicapAllowancePercent: 95, points: stablefordPoints('standard') };
const wolf: WolfGameDefinition = { id: fictionalId(3702), name: 'Fictional Wolf', kind: 'wolf', version: 2,
  basis: 'gross', groupNumber: 1, playerIds: ids, allowPig: false, stakeMinor: null };
const linkedDots: DotsGameDefinition = { id: fictionalId(3703), name: 'Fictional linked Dots', kind: 'dots', version: 1,
  groupNumber: 1, playerIds: ids, mode: 'linked', linkedGameId: wolf.id, specials: [{ kind: 'sandy', units: 1 }] };

/** A round whose API advertises game deletion, with the given saved games. */
function roundWith(games: readonly RoundGameDefinition[], changes: Partial<RoundScores> = {}): RoundScores {
  return { ...withGameResults(fictionalRoundScores, games, 'fictional-games'), gameRemoval: true,
    wolfRulesVersions: [1, 2], internalGamesSupported: true, ...changes };
}

const publicVisitor: RoundScores['permissions'] = { role: 'public', writePlayerIds: ids, canManageGames: false,
  canManageInternalGames: true };

function setup(round: RoundScores) {
  const onSave = vi.fn<RoundGamesPanelProps['onSave']>().mockImplementation(
    (games, etag, id) => Promise.resolve(gameResult(games, etag, id, round)),
  );
  const onDirtyChange = vi.fn<RoundGamesPanelProps['onDirtyChange']>();
  const view = render(<RoundGamesPanel round={round} busy={false} onSave={onSave}
    onRefresh={vi.fn<RoundGamesPanelProps['onRefresh']>().mockResolvedValue(round)} onDirtyChange={onDirtyChange} />);
  return { ...view, onSave, onDirtyChange };
}

function deleteButton(name: string) {
  return screen.getByRole('button', { name: `Delete ${name}` });
}

describe('deleting a saved game', () => {
  it('deletes a game in one step, keeping the other games and the saved revision', async () => {
    const { onSave, onDirtyChange } = setup(roundWith([points, wolf]));
    fireEvent.click(deleteButton(points.name));
    await screen.findByText(`${points.name} deleted.`);
    expect(onSave).toHaveBeenCalledExactlyOnceWith([wolf], 'fictional-games', expect.any(String));
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('deletes a linked Dots game with its Wolf and says so before the click', async () => {
    const { onSave } = setup(roundWith([points, wolf, linkedDots]));
    expect(deleteButton(wolf.name)).toHaveAccessibleDescription(`Also deletes ${linkedDots.name}.`);
    fireEvent.click(deleteButton(wolf.name));
    await screen.findByText(`${wolf.name} deleted.`);
    expect(onSave).toHaveBeenCalledExactlyOnceWith([points], 'fictional-games', expect.any(String));
  });

  it('offers deletion of a scored game that can no longer be edited', () => {
    setup(roundWith([wolf, linkedDots], { setupLocked: true }));
    expect(screen.getByRole('button', { name: `Edit ${linkedDots.name}` })).toBeDisabled();
    expect(deleteButton(linkedDots.name)).toBeEnabled();
  });

  it('offers no deletion when the API does not advertise it, or for an archived trip', () => {
    const { gameRemoval: omitted, ...olderApi } = roundWith([points]);
    void omitted;
    const view = setup(olderApi);
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
    view.unmount();
    setup(roundWith([points], { eventStatus: 'archived' }));
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });

  it('lets a public visitor delete only their own internal games, and only before scoring', () => {
    const view = setup(roundWith([points, wolf], { permissions: publicVisitor }));
    expect(screen.queryByRole('button', { name: `Delete ${points.name}` })).not.toBeInTheDocument();
    expect(deleteButton(wolf.name)).toBeEnabled();
    view.unmount();
    setup(roundWith([points, wolf], { permissions: { ...publicVisitor, canManageInternalGames: false },
      setupLocked: true }));
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });

  it('retries an unconfirmed delete with the same request, and asks for a refresh after a conflict', async () => {
    const { onSave } = setup(roundWith([points, wolf]));
    onSave.mockResolvedValueOnce(null);
    fireEvent.click(deleteButton(points.name));
    await screen.findByText(/Deleting Fictional Stableford is not confirmed/);
    fireEvent.click(screen.getByRole('button', { name: `Retry delete ${points.name}` }));
    await screen.findByText(`${points.name} deleted.`);
    expect(onSave.mock.calls[1]?.[2]).toBe(onSave.mock.calls[0]?.[2]);
    onSave.mockRejectedValueOnce(new EventChangedError());
    fireEvent.click(deleteButton(wolf.name));
    await waitFor(() => { expect(screen.getByRole('status')).toHaveTextContent(/Game settings changed\. Refresh/); });
  });
});
