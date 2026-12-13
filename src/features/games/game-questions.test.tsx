import { render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import type { RoundGameKind } from '../../domain/games';
import { churchieFixture } from '../../domain/churchie.test-support';
import type { GameDraft } from './game-draft';
import { newGameDraft, setGameKind } from './game-draft';
import { GameSettings } from './GameSettings';
import { basisChoice, chooseBasis, chosenBasis } from './handicap-basis.test-support';

const supported: readonly RoundGameKind[] = ['stableford', 'ball-drop', 'skins', 'stroke-play', 'nassau', 'match-play',
  'wolf', 'sixes', 'nines', 'dots'];

/** A game form that keeps its draft, on an API that offers every kind and explicit handicap rules. */
function Harness({ initial, onDraft }: { readonly initial: GameDraft; readonly onDraft?: (draft: GameDraft) => void }) {
  const f = churchieFixture();
  const [draft, setDraft] = useState(initial);
  return <GameSettings draft={draft} onChange={(next) => { setDraft(next); onDraft?.(next); }} onSave={vi.fn()}
    onCancel={vi.fn()} roster={f.cards} groups={f.snapshot.groups} supportedGameKinds={supported}
    gameHandicapsSupported wolfV2Supported wolfOrderSupported churchieEnabled churchieV3Supported
    allowChurchieCreation dotsV2Supported dotsV3Supported disabled={false} saveDisabled={false}
    cancelDisabled={false} retry={false} />;
}

/** The titles of the numbered cards, in order. */
function questionTitles(): readonly string[] {
  const titles = screen.getAllByRole('heading', { level: 3 })
    .filter((heading) => heading.classList.contains('game-question-title'));
  return titles.map((heading) => heading.textContent);
}

describe('three questions up front', () => {
  it('asks Golfers, Stake and Net or gross, in that order, for a Nassau', () => {
    render(<Harness initial={setGameKind(newGameDraft(true), 'nassau', 4)} />);
    expect(questionTitles()).toEqual(['1Golfers', '2Stake', '3Net or gross?']);
    const golfers = screen.getByRole('region', { name: 'Golfers' });
    expect(within(golfers).getByLabelText('Playing group')).toBeInTheDocument();
    expect(within(golfers).getByLabelText('Nassau format')).toBeInTheDocument();
    const stake = screen.getByRole('region', { name: 'Stake' });
    expect(within(stake).getByLabelText('Front stake per side · $')).toBeInTheDocument();
    expect(within(stake).getByLabelText('Overall stake per side · $')).toBeInTheDocument();
  });

  it('numbers Net or gross second for a game whose money is in the purse', () => {
    render(<Harness initial={newGameDraft(true)} />);
    expect(questionTitles()).toEqual(['1Golfers', '2Net or gross?']);
    expect(screen.getByRole('region', { name: 'Golfers' })).toHaveTextContent('Everyone in this round');
    expect(screen.queryByRole('region', { name: 'Stake' })).not.toBeInTheDocument();
  });

  it('asks the stake in each game\'s own unit', () => {
    const { unmount } = render(<Harness initial={setGameKind(newGameDraft(true), 'churchy', 4)} />);
    expect(within(screen.getByRole('region', { name: 'Stake' })).getByLabelText('$ per dot')).toBeInTheDocument();
    unmount();
    render(<Harness initial={setGameKind(newGameDraft(true), 'dots', 4)} />);
    const stake = screen.getByRole('region', { name: 'Stake' });
    expect(within(stake).getByLabelText('$ per dot difference')).toBeInTheDocument();
    // Dots has no game net rule; its High/Low keeps its own.
    expect(screen.queryByRole('radiogroup', { name: 'Net or gross?' })).not.toBeInTheDocument();
  });

  it('keeps a typed stake when the basis changes, and saves nothing on its own', async () => {
    const user = setupUser();
    const onDraft = vi.fn<(draft: GameDraft) => void>();
    render(<Harness initial={setGameKind(newGameDraft(true), 'wolf', 4)} onDraft={onDraft} />);
    const stake = within(screen.getByRole('region', { name: 'Stake' })).getByLabelText('$ per dot difference');
    await user.type(stake, '.50');
    await chooseBasis(user, 'Strokes off low');
    expect(stake).toHaveValue('.50');
    expect(chosenBasis()).toBe('Strokes off low');
    expect(onDraft.mock.lastCall?.[0]).toMatchObject({ stake: '.50', basis: 'net', handicapRule: 'group-low-v1' });
  });

  it('moves between the basis buttons with arrow keys', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    basisChoice('Gross').focus();
    await user.keyboard('{ArrowRight}');
    expect(basisChoice('Full handicap')).toHaveFocus();
    expect(chosenBasis()).toBe('Full handicap');
    expect(screen.getByText(/full Course Handicap on their own tees/)).toBeInTheDocument();
  });
});
