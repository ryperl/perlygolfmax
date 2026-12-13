import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { RoundGameKind } from '../../domain/games';
import { churchieFixture } from '../../domain/churchie.test-support';
import type { GameDraft } from './game-draft';
import { draftFromGame, newGameDraft, setGameKind } from './game-draft';
import { GameSettings } from './GameSettings';

const supported: readonly RoundGameKind[] = ['stableford', 'ball-drop', 'skins', 'stroke-play', 'nassau', 'match-play'];

interface HarnessProps {
  readonly initial: GameDraft;
  readonly existing?: boolean;
  readonly setupLocked?: boolean;
  readonly onDraft?: (draft: GameDraft) => void;
}

/** A game form that keeps its draft, as the games panel does. */
function Harness({ initial, existing = false, setupLocked = false, onDraft }: HarnessProps) {
  const f = churchieFixture();
  const [draft, setDraft] = useState(initial);
  return <GameSettings draft={draft} existing={existing} setupLocked={setupLocked}
    onChange={(next) => { setDraft(next); onDraft?.(next); }} onSave={vi.fn()} onCancel={vi.fn()}
    roster={f.cards} groups={f.snapshot.groups} supportedGameKinds={supported} gameHandicapsSupported
    disabled={false} saveDisabled={false} cancelDisabled={false} retry={false} />;
}

function advancedSection(): HTMLElement {
  const summary = screen.getByText('Advanced settings').closest('details');
  if (!summary) throw new Error('Missing Advanced section');
  return summary;
}

describe('GameSettings templates and Advanced section', () => {
  it('fills a new game from the $5 Nassau template without saving', async () => {
    const user = userEvent.setup();
    const onDraft = vi.fn();
    render(<Harness initial={newGameDraft(true)} onDraft={onDraft} />);
    await user.click(screen.getByRole('button', { name: /^\$5 Nassau/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('nassau');
    expect(screen.getByLabelText('Front stake per side · $')).toHaveValue('5');
    expect(screen.getByLabelText('Back stake per side · $')).toHaveValue('5');
    expect(screen.getByLabelText('Overall stake per side · $')).toHaveValue('5');
    expect(screen.getByLabelText('Score basis')).toHaveValue('net');
    expect(screen.getByLabelText('Playing group')).toHaveValue('1');
    expect(onDraft).toHaveBeenCalledOnce();
  });

  it('shows no templates while editing a saved game', () => {
    const saved = draftFromGame({ id: 'fictional-saved', name: 'Fictional Stableford', preset: 'standard', basis: 'gross',
      handicapAllowancePercent: 95, points: { rows: [], betterScorePoints: 0, worseScorePoints: 0 } });
    render(<Harness initial={saved} existing />);
    expect(screen.queryByRole('region', { name: 'Start from a template' })).not.toBeInTheDocument();
  });

  it('does not offer the Nassau template once scoring locks setup', () => {
    render(<Harness initial={newGameDraft(true)} setupLocked />);
    const templates = screen.getByRole('region', { name: 'Start from a template' });
    expect(within(templates).queryByRole('button', { name: /Nassau/ })).not.toBeInTheDocument();
    expect(within(templates).getByRole('button', { name: /^Net Skins/ })).toBeInTheDocument();
  });

  it('starts collapsed for a new game on default rules', () => {
    render(<Harness initial={{ ...newGameDraft(true), basis: 'net' }} />);
    expect(advancedSection()).not.toHaveAttribute('open');
    expect(within(advancedSection()).getByLabelText('Net handicap rule')).toHaveValue('full-course-v1');
    expect(within(advancedSection()).getByLabelText('Points preset')).toHaveValue('standard');
  });

  it('opens a saved SO Stableford with Advanced expanded and names the rule in the summary', () => {
    const saved = { ...newGameDraft(true), basis: 'net' as const, handicapRule: 'group-low-v1' as const };
    render(<Harness initial={saved} existing />);
    expect(advancedSection()).toHaveAttribute('open');
    expect(screen.getByText('In use: SO handicap')).toBeInTheDocument();
    expect(within(advancedSection()).getByLabelText('Net handicap rule')).toHaveValue('group-low-v1');
  });

  it('keeps a saved printed Skins carry order visible and unchanged', () => {
    const { carryOrder, ...skins } = setGameKind(newGameDraft(true), 'skins', 4);
    void carryOrder;
    render(<Harness initial={{ ...skins, carryovers: true }} existing />);
    expect(advancedSection()).toHaveAttribute('open');
    expect(screen.getByText('In use: Printed carry order')).toBeInTheDocument();
    expect(within(advancedSection()).getByLabelText('Skins carry order')).toHaveValue('legacy');
  });

  it('names a newly chosen option in the summary as it changes', () => {
    render(<Harness initial={{ ...newGameDraft(true), basis: 'net' }} />);
    fireEvent.change(within(advancedSection()).getByLabelText('Points preset'), { target: { value: 'modified' } });
    expect(screen.getByText('In use: Modified points')).toBeInTheDocument();
  });

  it('keeps the Net handicap rule in place for other game types', () => {
    render(<Harness initial={{ ...setGameKind(newGameDraft(true), 'ball-drop', 4), basis: 'net' }} />);
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Net handicap rule')).toBeInTheDocument();
  });
});
