import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fictionalEvent, fictionalWorkspace } from '../../client/catalog.test-support';
import { fakeScores } from '../../client/scoring.test-support';
import { setupUser } from '../../test/user-event';
import { SetupGamesStep, type SetupGamesStepProps } from './SetupGamesStep';

function stepProps(overrides: Partial<SetupGamesStepProps> = {}): SetupGamesStepProps {
  return {
    eventId: fictionalEvent.id, roundId: fictionalWorkspace.rounds[0]?.id ?? '', savedKey: 'saved-v1', block: null,
    setupChanged: false, active: true, busy: false, scores: fakeScores(),
    onGamesSaved: vi.fn(), onDenied: vi.fn(), onDirtyChange: vi.fn(), ...overrides,
  };
}

describe('SetupGamesStep', () => {
  it('keeps an open game editor when the round\'s saved inputs change, then reads the games once it closes', async () => {
    const props = stepProps();
    const user = setupUser();
    const view = render(<SetupGamesStep {...props} />);
    await user.click(await screen.findByRole('button', { name: 'Add game' }));
    await user.type(screen.getByLabelText('Game name'), ' kept');
    // Dirty state is reported from an effect, so it can settle a tick after the last keystroke (seen on CI).
    await waitFor(() => { expect(props.onDirtyChange).toHaveBeenLastCalledWith(true); });

    // Another round's game save reread setup and found this round's saved inputs changed.
    view.rerender(<SetupGamesStep {...props} savedKey="saved-v2" />);
    expect(screen.getByLabelText('Game name')).toHaveDisplayValue(/ kept$/);
    expect(props.scores?.load).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: 'Cancel editing' }));
    await waitFor(() => { expect(props.scores?.load).toHaveBeenCalledTimes(2); });
    await waitFor(() => { expect(props.onDirtyChange).toHaveBeenLastCalledWith(false); });
  });

  it('reads no games while hidden or blocked', () => {
    const scores = fakeScores();
    render(<SetupGamesStep {...stepProps({ scores, active: false })} />);
    render(<SetupGamesStep {...stepProps({ scores, block: 'not-saved' })} />);
    expect(scores.load).not.toHaveBeenCalled();
    expect(screen.getByText('Save the event setup to add games to this round.')).toBeVisible();
  });
});
