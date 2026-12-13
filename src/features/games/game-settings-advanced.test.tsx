import { fireEvent, render, screen, within } from '@testing-library/react';
import { setupUser } from '../../test/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { RoundGameKind } from '../../domain/games';
import { churchieFixture } from '../../domain/churchie.test-support';
import type { GameDraft } from './game-draft';
import { draftFromGame, newGameDraft, setGameKind } from './game-draft';
import { GameSettings } from './GameSettings';

const supported: readonly RoundGameKind[] = ['stableford', 'ball-drop', 'skins', 'stroke-play', 'nassau', 'match-play',
  'wolf', 'sixes', 'nines'];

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
    wolfV2Supported wolfOrderSupported ballDropThreeNetSupported
    disabled={false} saveDisabled={false} cancelDisabled={false} retry={false} />;
}

function advancedSection(): HTMLElement {
  const summary = screen.getByText('Advanced settings').closest('details');
  if (!summary) throw new Error('Missing Advanced section');
  return summary;
}

describe('GameSettings templates and Advanced section', () => {
  it('fills a new game from the $5 Nassau template without saving', async () => {
    const user = setupUser();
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

  it('keeps the Net handicap rule in place for Churchie, which has no Advanced section yet', () => {
    render(<Harness initial={setGameKind(newGameDraft(true), 'churchy', 4)} />);
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Net handicap rule')).toBeInTheDocument();
  });
});

describe('GameSettings templates and Advanced for Ball Drop, Stroke Play and Match Play', () => {
  it('moves the Ball Drop SO choice under a collapsed Advanced section', () => {
    render(<Harness initial={setGameKind(newGameDraft(true), 'ball-drop', 4)} />);
    expect(advancedSection()).not.toHaveAttribute('open');
    expect(within(advancedSection()).getByLabelText('Net handicap rule')).toHaveValue('full-course-v1');
    // The team format stays one of the main questions.
    expect(advancedSection()).not.toContainElement(screen.getByLabelText('Game format'));
  });

  it('opens a saved SO Ball Drop with Advanced expanded so the rule is never hidden', () => {
    const saved = { ...setGameKind(newGameDraft(true), 'ball-drop', 4), handicapRule: 'group-low-v1' as const };
    render(<Harness initial={saved} existing />);
    expect(advancedSection()).toHaveAttribute('open');
    expect(screen.getByText('In use: SO handicap')).toBeInTheDocument();
  });

  it('fills a 3 Net Ball Drop from the More templates list', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    const more = screen.getByRole('list', { name: 'More templates' });
    await user.click(within(more).getByRole('button', { name: /^Ball Drop · 3 Net/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('ball-drop');
    expect(screen.getByLabelText('Game format')).toHaveValue('ball-drop-three-net');
  });

  it('fills a $5 Match Play with its one match stake', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    await user.click(screen.getByRole('button', { name: /^\$5 Match Play/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('match-play');
    expect(screen.getByLabelText('Match stake per side · $')).toHaveValue('5');
    expect(within(advancedSection()).getByLabelText('Net handicap rule')).toHaveValue('full-course-v1');
    expect(screen.queryByLabelText('Starting-hole order')).not.toBeInTheDocument();
  });

  it('shows no Advanced section for gross Stroke Play and opens it for the net template', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    await user.click(screen.getByRole('button', { name: /^Gross Stroke Play/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('stroke-play');
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Net Stroke Play/ }));
    expect(screen.getByLabelText('Score basis')).toHaveValue('net');
    expect(within(advancedSection()).getByLabelText('Net handicap rule')).toBeInTheDocument();
  });
});

describe('GameSettings templates and Advanced for Wolf, Sixes and Nines', () => {
  it('fills a Wolf and keeps its net rule under Advanced', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    await user.click(screen.getByRole('button', { name: /^Wolf/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('wolf');
    expect(within(advancedSection()).getByLabelText('Net handicap rule')).toHaveValue('full-course-v1');
  });

  it('keeps a saved legacy Wolf readable, unconverted, with its legacy rule named', () => {
    // A legacy Wolf has no explicit handicap rule and no first-tee order.
    const { handicapRule, wolfOrderMode, ...legacy } = setGameKind(newGameDraft(), 'wolf', 4);
    void handicapRule;
    void wolfOrderMode;
    render(<Harness initial={{ ...legacy, wolfVersion: 1 }} existing />);
    expect(screen.getByText('Legacy Wolf · This game will not convert to earned-dot rules.')).toBeInTheDocument();
    expect(advancedSection()).toHaveAttribute('open');
    expect(screen.getByText('In use: Saved legacy net rule')).toBeInTheDocument();
    expect(within(advancedSection()).getByLabelText('Net handicap rule')).toHaveValue('legacy');
  });

  it('fills Sixes from More templates and shows the net rule only once the game is net', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    const more = screen.getByRole('list', { name: 'More templates' });
    await user.click(within(more).getByRole('button', { name: /^Sixes/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('sixes-6');
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Score basis'), 'net');
    expect(within(advancedSection()).getByLabelText('Net handicap rule')).toHaveValue('full-course-v1');
  });

  it('offers no Wolf, Sixes, Nines or Match Play template once scoring locks setup', () => {
    render(<Harness initial={newGameDraft(true)} setupLocked />);
    const templates = screen.getByRole('region', { name: 'Start from a template' });
    for (const name of [/^Wolf/, /^Sixes/, /^3s/, /^Nines/, /^\$5 Match Play/]) {
      expect(within(templates).queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(within(templates).getByRole('button', { name: /^Ball Drop · 3 Net/ })).toBeInTheDocument();
  });
});
