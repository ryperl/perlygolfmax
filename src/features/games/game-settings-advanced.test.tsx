import { fireEvent, render, screen, within } from '@testing-library/react';
import { setupUser } from '../../test/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { RoundGameKind } from '../../domain/games';
import { churchieFixture } from '../../domain/churchie.test-support';
import type { GameDraft } from './game-draft';
import { draftFromGame, newGameDraft, setGameKind } from './game-draft';
import { dotsCommonSpecials, fitPresetSpecials, legacyDotsSpecialKinds } from '../dots';
import type { DotPreset, DotPresetStore } from '../../client/dot-presets';
import { specialUnits } from '../dots/specials.test-support';
import { GameSettings } from './GameSettings';
import { basisLabels, chooseBasis, chosenBasis } from './handicap-basis.test-support';
import { chooseDotsMode, dotsModeRadio } from '../../test/dots-mode';

const supported: readonly RoundGameKind[] = ['stableford', 'ball-drop', 'skins', 'stroke-play', 'nassau', 'match-play',
  'wolf', 'sixes', 'nines', 'dots'];

interface HarnessProps {
  readonly initial: GameDraft;
  readonly existing?: boolean;
  readonly setupLocked?: boolean;
  readonly onDraft?: (draft: GameDraft) => void;
  /** The scorer's own group, which new games prefer. */
  readonly defaultGroupNumber?: number;
  readonly presetStore?: DotPresetStore;
}

/** A game form that keeps its draft, as the games panel does. */
function Harness({ initial, existing = false, setupLocked = false, onDraft, defaultGroupNumber, presetStore }: HarnessProps) {
  const f = churchieFixture();
  const [draft, setDraft] = useState(initial);
  return <GameSettings draft={draft} existing={existing} setupLocked={setupLocked}
    onChange={(next) => { setDraft(next); onDraft?.(next); }} onSave={vi.fn()} onCancel={vi.fn()}
    {...(defaultGroupNumber === undefined ? {} : { defaultGroupNumber })}
    {...(presetStore === undefined ? {} : { presetStore })}
    roster={f.cards} groups={f.snapshot.groups} supportedGameKinds={supported} gameHandicapsSupported
    wolfV2Supported wolfOrderSupported ballDropThreeNetSupported
    churchieEnabled churchieV3Supported allowChurchieCreation={!existing}
    dotsV2Supported dotsV3Supported dotsHighLowSupported dotsManualSweepSupported
    disabled={false} saveDisabled={false} cancelDisabled={false} retry={false} />;
}

function advancedSection(): HTMLElement {
  const summary = screen.getByText('Advanced settings').closest('details');
  if (!summary) throw new Error('Missing Advanced section');
  return summary;
}

// A device preset that is Dots common with Assassin at 3. In Individual, where Assassin is left out, it gives the
// same specials as Dots common.
const bigAssassin: DotPreset = { id: 'custom-fictional big assassin', name: 'Fictional big Assassin',
  specials: dotsCommonSpecials().map((special) => special.kind === 'assassin' ? { ...special, units: 3 } : special) };

/** A new Dots game, on Dots common in Individual, with the big-Assassin preset stored on this device. */
function renderWithBigAssassin() {
  const store: DotPresetStore = { load: () => [bigAssassin], save: vi.fn() };
  render(<Harness initial={newGameDraft(true)} presetStore={store} />);
  fireEvent.change(screen.getByLabelText('Game type'), { target: { value: 'dots' } });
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
    expect(chosenBasis()).toBe('Full handicap');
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
    expect(chosenBasis()).toBe('Full handicap');
    expect(within(advancedSection()).getByLabelText('Points preset')).toHaveValue('standard');
  });

  it('shows a saved SO Stableford on the Net or gross card, with Advanced left collapsed', () => {
    const saved = { ...newGameDraft(true), basis: 'net' as const, handicapRule: 'group-low-v1' as const };
    render(<Harness initial={saved} existing />);
    expect(chosenBasis()).toBe('Strokes off low');
    expect(advancedSection()).not.toHaveAttribute('open');
    expect(advancedSection()).not.toContainElement(screen.getByRole('radiogroup', { name: 'Net or gross?' }));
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

  it('offers a version 3 Churchie only its net choices and draws no empty Advanced section', () => {
    render(<Harness initial={setGameKind(newGameDraft(true), 'churchy', 4)} />);
    expect(basisLabels()).toEqual(['Full handicap', 'Strokes off low']);
    expect(chosenBasis()).toBe('Full handicap');
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
  });
});

describe('GameSettings templates and Advanced for Ball Drop, Stroke Play and Match Play', () => {
  it('asks a net Ball Drop format only Full handicap or SO, with the format on the Golfers card', () => {
    render(<Harness initial={setGameKind(newGameDraft(true), 'ball-drop', 4)} />);
    expect(basisLabels()).toEqual(['Full handicap', 'Strokes off low']);
    const golfers = screen.getByRole('region', { name: 'Golfers' });
    expect(within(golfers).getByLabelText('Game format')).toBeInTheDocument();
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
  });

  it('shows a saved SO Ball Drop as chosen, so the rule is never hidden', () => {
    const saved = { ...setGameKind(newGameDraft(true), 'ball-drop', 4), handicapRule: 'group-low-v1' as const };
    render(<Harness initial={saved} existing />);
    expect(chosenBasis()).toBe('Strokes off low');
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
    expect(chosenBasis()).toBe('Full handicap');
    expect(screen.queryByLabelText('Starting-hole order')).not.toBeInTheDocument();
  });

  it('switches Stroke Play between the gross and net templates on the Net or gross card', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    await user.click(screen.getByRole('button', { name: /^Gross Stroke Play/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('stroke-play');
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Net Stroke Play/ }));
    expect(chosenBasis()).toBe('Full handicap');
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
  });
});

describe('GameSettings templates and Advanced for Wolf, Sixes and Nines', () => {
  it('fills a Wolf with full handicap and its stake on the Stake card', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    await user.click(screen.getByRole('button', { name: /^Wolf/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('wolf');
    expect(chosenBasis()).toBe('Full handicap');
    const stake = screen.getByRole('region', { name: 'Stake' });
    expect(within(stake).getByLabelText('$ per dot difference')).toBeInTheDocument();
  });

  it('keeps a saved legacy Wolf readable, unconverted, with its legacy rule named', () => {
    // A legacy Wolf has no explicit handicap rule and no first-tee order.
    const { handicapRule, wolfOrderMode, ...legacy } = setGameKind(newGameDraft(), 'wolf', 4);
    void handicapRule;
    void wolfOrderMode;
    render(<Harness initial={{ ...legacy, wolfVersion: 1 }} existing />);
    expect(screen.getByText('Legacy Wolf · This game will not convert to earned-dot rules.')).toBeInTheDocument();
    expect(chosenBasis()).toBe('Saved net rule');
    // Legacy Wolf has no dollar settlement, so it asks no stake.
    expect(screen.queryByRole('region', { name: 'Stake' })).not.toBeInTheDocument();
  });

  it('fills Sixes from More templates and makes it net from the Net or gross card', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    const more = screen.getByRole('list', { name: 'More templates' });
    await user.click(within(more).getByRole('button', { name: /^Sixes/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('sixes-6');
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
    expect(chosenBasis()).toBe('Gross');
    await chooseBasis(user, 'Strokes off low');
    expect(chosenBasis()).toBe('Strokes off low');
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

function savedGroup() {
  const { playerIds } = churchieFixture().game;
  return { groupNumber: 1, playerIds };
}

/** A saved 3s Dots game on version 2 rules. */
function savedDotsVersion2(): GameDraft {
  const f = churchieFixture();
  return draftFromGame({ id: 'fictional-dots', name: 'Fictional 3s', kind: 'dots', version: 2, mode: 'rotating',
    rotationHoles: 3, groupNumber: 1, playerIds: f.game.playerIds, specials: [{ kind: 'kp', units: 1 }],
    stakeMinor: null });
}

describe('GameSettings templates and Advanced for Dots and Churchie', () => {
  it('lists the group\'s eight games as the common templates, in the chosen order', () => {
    render(<Harness initial={newGameDraft(true)} />);
    const common = screen.getByRole('list', { name: 'Common templates' });
    const labels = within(common).getAllByRole('button')
      .map((button) => button.querySelector('.game-template-label')?.textContent);
    expect(labels).toEqual(['Dots · 3s', 'Dots · 6s', 'Dots · Individual', 'Churchie', 'Wolf', 'Nines', '$5 Nassau', 'Ball Drop']);
  });

  it('fills individual Dots with common specials and draws no Advanced section', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    const common = screen.getByRole('list', { name: 'Common templates' });
    await user.click(within(common).getByRole('button', { name: /^Dots · Individual/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('dots');
    expect(dotsModeRadio('individual')).toBeChecked();
    expect(screen.getByLabelText('KP')).toBeChecked();
    expect(screen.getByLabelText('Manual Sweep')).toBeChecked();
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
  });

  it('fills 3s from the common templates and shows Dots setup as numbered cards, strokes off low included', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    const common = screen.getByRole('list', { name: 'Common templates' });
    await user.click(within(common).getByRole('button', { name: /^Dots · 3s/ }));
    expect(dotsModeRadio('rotating-3')).toBeChecked();
    expect(screen.getByLabelText('Game name')).toHaveValue('Dots · 3s');
    expect(screen.getByLabelText('Net High/Low')).toBeChecked();
    expect(screen.getByLabelText('Manual Sweep')).not.toBeChecked();
    // Nothing is left for Advanced: the strokes rule is a card of its own.
    expect(screen.queryByText('Advanced settings')).not.toBeInTheDocument();
    const titles = [...document.querySelectorAll('.game-question-title')].map((title) => title.textContent);
    expect(titles).toEqual(['1How are you playing Dots?', '2First teams', '3High/Low scoring', '4Golfers', '5Stake',
      '6Review before saving']);
    // The preset shows on the first card; the grid waits behind "Change specials".
    expect(screen.getByLabelText('Specials preset')).toHaveDisplayValue('Dots common');
    expect(screen.getByLabelText('KP')).not.toBeVisible();
    expect(screen.getByRole('radio', { name: 'Strokes off low' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'Full handicap' }));
    expect(screen.getByRole('radio', { name: 'Full handicap' })).toBeChecked();
  });

  it('starts Dots from the Game type list on Dots common, with its questions before golfers and the name last', () => {
    render(<Harness initial={newGameDraft(true)} />);
    fireEvent.change(screen.getByLabelText('Game type'), { target: { value: 'dots' } });
    expect(dotsModeRadio('individual')).toBeChecked();
    expect(screen.getByLabelText('Specials preset')).toHaveDisplayValue('Dots common');
    const titles = [...document.querySelectorAll('.game-question-title')].map((title) => title.textContent);
    expect(titles).toEqual(['1How are you playing Dots?', '2Golfers', '3Stake']);
    const stake = screen.getByLabelText('$ per dot difference');
    const name = screen.getByLabelText('Game name');
    expect(stake.compareDocumentPosition(name)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    chooseDotsMode('fixed');
    expect(name).toHaveValue('Dots · Fixed partners');
  });

  it('keeps a new game on its preset when the way of playing changes', () => {
    render(<Harness initial={newGameDraft(true)} />);
    fireEvent.change(screen.getByLabelText('Game type'), { target: { value: 'dots' } });
    expect(screen.getByLabelText('Assassin · Automatic')).not.toBeChecked();
    chooseDotsMode('rotating-3');
    expect(screen.getByLabelText('Assassin · Automatic')).toBeChecked();
    expect(screen.getByLabelText('Manual Sweep')).toBeChecked();
    // High/Low adds its own Sweep, so the preset drops the manual one.
    fireEvent.click(screen.getByLabelText('Net High/Low'));
    expect(screen.getByLabelText('Manual Sweep')).not.toBeChecked();
    expect(screen.getByLabelText('Specials preset')).toHaveDisplayValue('Dots common');
    chooseDotsMode('individual');
    expect(screen.getByLabelText('Assassin · Automatic')).not.toBeChecked();
    expect(screen.getByLabelText('Manual Sweep')).toBeChecked();
  });

  it('adds nothing to specials chosen by hand when the way of playing changes', () => {
    render(<Harness initial={newGameDraft(true)} />);
    fireEvent.change(screen.getByLabelText('Game type'), { target: { value: 'dots' } });
    fireEvent.click(screen.getByLabelText('KP'));
    chooseDotsMode('rotating-3');
    expect(screen.getByLabelText('KP')).not.toBeChecked();
    expect(screen.getByLabelText('Assassin · Automatic')).not.toBeChecked();
  });

  it('keeps a Sweep switched off by hand off when High/Low is turned on and off again', () => {
    render(<Harness initial={newGameDraft(true)} />);
    fireEvent.change(screen.getByLabelText('Game type'), { target: { value: 'dots' } });
    chooseDotsMode('rotating-3');
    fireEvent.click(screen.getByLabelText('Manual Sweep'));
    fireEvent.click(screen.getByLabelText('Net High/Low'));
    fireEvent.click(screen.getByLabelText('Net High/Low'));
    expect(screen.getByLabelText('Manual Sweep')).not.toBeChecked();
  });

  it('refits the preset that was picked, not another that looks the same in Individual', () => {
    renderWithBigAssassin();
    fireEvent.change(screen.getByLabelText('Specials preset'), { target: { value: `device:${bigAssassin.id}` } });
    chooseDotsMode('fixed');
    expect(screen.getByLabelText('Assassin · Automatic')).toBeChecked();
    expect(specialUnits('Assassin')).toBe(3);
  });

  it('keeps showing the picked preset after Individual makes it read like Dots common, so Dots common can be picked',
    () => {
      renderWithBigAssassin();
      chooseDotsMode('fixed');
      fireEvent.change(screen.getByLabelText('Specials preset'), { target: { value: `device:${bigAssassin.id}` } });
      chooseDotsMode('individual');
      expect(screen.getByLabelText('Specials preset')).toHaveValue(`device:${bigAssassin.id}`);
      fireEvent.change(screen.getByLabelText('Specials preset'), { target: { value: 'built-in:dots-common' } });
      chooseDotsMode('fixed');
      expect(specialUnits('Assassin')).toBe(1);
    });

  it('stops following a picked preset when a template replaces the game, even with the same specials', () => {
    renderWithBigAssassin();
    fireEvent.change(screen.getByLabelText('Specials preset'), { target: { value: `device:${bigAssassin.id}` } });
    fireEvent.click(within(screen.getByRole('region', { name: 'Start from a template' }))
      .getByRole('button', { name: /^Dots · Individual/ }));
    chooseDotsMode('fixed');
    expect(specialUnits('Assassin')).toBe(1);
  });

  it('never refits a saved game to its preset', () => {
    const { groupNumber, playerIds } = savedGroup();
    const specials = fitPresetSpecials(dotsCommonSpecials(), { mode: 'individual', supportedKinds: legacyDotsSpecialKinds,
      manualSweep: true, highLowSweep: false }).specials;
    const saved = draftFromGame({ id: 'fictional-dots', name: 'Fictional Dots', kind: 'dots', version: 1, mode: 'individual',
      groupNumber, playerIds, specials, stakeMinor: null });
    render(<Harness initial={saved} existing />);
    chooseDotsMode('fixed');
    expect(screen.getByLabelText('Assassin · Automatic')).not.toBeChecked();
  });

  it('fills 6s from the common templates', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    const common = screen.getByRole('list', { name: 'Common templates' });
    await user.click(within(common).getByRole('button', { name: /^Dots · 6s/ }));
    expect(dotsModeRadio('rotating-6')).toBeChecked();
    expect(screen.getByLabelText('Game name')).toHaveValue('Dots · 6s');
    expect(screen.getByRole('radio', { name: 'Strokes off low' })).toBeChecked();
  });

  it('fills a version 3 Churchie from its template', async () => {
    const user = setupUser();
    render(<Harness initial={newGameDraft(true)} />);
    const common = screen.getByRole('list', { name: 'Common templates' });
    await user.click(within(common).getByRole('button', { name: /^Churchie/ }));
    expect(screen.getByLabelText('Game type')).toHaveValue('churchy');
    expect(screen.getByLabelText('Choose Churchie partners')).toHaveValue('approach');
    expect(screen.getByText(/^Specials and presets · 11 selected/)).toBeInTheDocument();
  });

  it('keeps the chosen Churchie group when the template is picked again', async () => {
    const user = setupUser();
    // The scorer's own group 1 must not win over the Churchie group chosen afterwards.
    render(<Harness initial={newGameDraft(true)} defaultGroupNumber={1} />);
    const common = screen.getByRole('list', { name: 'Common templates' });
    await user.click(within(common).getByRole('button', { name: /^Churchie/ }));
    await user.selectOptions(screen.getByLabelText('Churchie playing group'), '2');
    await user.click(within(common).getByRole('button', { name: /^Churchie/ }));
    expect(screen.getByLabelText('Churchie playing group')).toHaveValue('2');
  });

  it('offers the version 3 Dots upgrade only under Advanced for a saved version 2 game', () => {
    render(<Harness initial={savedDotsVersion2()} existing />);
    expect(advancedSection()).toHaveAttribute('open');
    expect(screen.getByText('In use: Version 2 team rules')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Use updated team and scoring rules' })).toHaveLength(1);
    expect(within(advancedSection()).getByRole('button', { name: 'Use updated team and scoring rules' }))
      .toBeInTheDocument();
  });
});
