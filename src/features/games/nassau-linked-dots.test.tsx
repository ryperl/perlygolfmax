import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import type { RoundGameDefinition } from '../../domain/games';
import { roundGameKinds } from '../../domain/games';
import { nassauLinkedRound } from '../../domain/nassau-dots.test-support';
import type { NassauLinkedRoundOptions } from '../../domain/nassau-dots.test-support';
import type { RoundScores } from '../../domain/scoring';
import { gameResult } from '../../client/scoring.test-support';
import { dotsModeRadio } from '../../test/dots-mode';
import { buildGame, newGameDraft } from './game-draft';
import { GameSettings } from './GameSettings';
import { RoundGamesPanel } from './index';
import type { RoundGamesPanelProps } from './index';
import { RoundGameHoleControls } from './RoundGameHoleControls';

/** The new-game form for the foursome, with only its Nassau saved so far. */
function NewDotsForm({ save, options = {}, supported = true }: {
  readonly save: (game: RoundGameDefinition | null) => void;
  readonly options?: NassauLinkedRoundOptions;
  readonly supported?: boolean;
}) {
  const { round, nassau } = nassauLinkedRound({ ...options, linked: false });
  const [draft, change] = useState(() => newGameDraft(true));
  const ids = round.cards.map((card) => card.playerId);
  return <GameSettings draft={draft} roster={round.cards} groups={round.groups} supportedGameKinds={roundGameKinds}
    games={[nassau]} nassauDotsSupported={supported} dotsIndividualPlayerCounts={[1, 2, 3, 4]} holeNumbers={[]}
    dotsManualSweepSupported disabled={false} saveDisabled={false} cancelDisabled={false} retry={false}
    onChange={change} onSave={() => { save(buildGame(draft, ids)); }} onCancel={vi.fn()} />;
}

/** Opens a new Dots game in the form, linked to the group's Nassau. */
async function linkNewDotsToNassau(user: ReturnType<typeof setupUser>, nassauId: string) {
  await user.selectOptions(screen.getByLabelText('Game type'), 'dots');
  await user.selectOptions(screen.getByLabelText('Dots playing group'), '1');
  await user.click(dotsModeRadio('linked'));
  await user.selectOptions(screen.getByLabelText('Linked game'), nassauId);
}

function renderPanel(round: RoundScores) {
  const onSave = vi.fn<RoundGamesPanelProps['onSave']>().mockImplementation(
    (games, etag, id) => Promise.resolve(gameResult(games, etag, id, round)));
  render(<RoundGamesPanel round={round} busy={false} onSave={onSave} onRefresh={vi.fn().mockResolvedValue(round)}
    onDirtyChange={vi.fn()} />);
  return { onSave };
}

function renderHoleControls(round: RoundScores, playerId?: string) {
  const saved = round.cards[0]?.holes.find((hole) => hole.number === 1)?.score;
  if (!saved) throw new Error('Missing fictional hole');
  render(<RoundGameHoleControls round={round} groupNumber={1} holeNumber={1} saved={saved} disabled={false}
    {...(playerId ? { playerId } : {})}
    onNassauChange={vi.fn()} onWolfChange={vi.fn()} onSpecialDotsChange={vi.fn()} />);
}

describe('Dots linked to a Nassau: setup', () => {
  it('links new Dots to a singles Nassau in a foursome, playing only its two golfers at half the Front stake',
    async () => {
      const user = setupUser();
      const save = vi.fn();
      const { nassau, a, b } = nassauLinkedRound({ linked: false });
      render(<NewDotsForm save={save} />);
      await linkNewDotsToNassau(user, nassau.id);
      expect(screen.getByText('Fictional golfer 1 · Fictional golfer 2')).toBeVisible();
      expect(screen.getByRole('radio', { name: '50% of the front stake' })).toBeChecked();
      expect(screen.getByText('$2.50 a dot')).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Save game' }));
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'dots', mode: 'linked', linkedGameId: nassau.id,
        playerIds: [a, b], nassauDotPrice: { kind: 'half-front' } }));
    });

  it('saves a set price typed in dollars as exact cents, and shows what it comes to', async () => {
    const user = setupUser();
    const save = vi.fn();
    const { nassau } = nassauLinkedRound({ linked: false });
    render(<NewDotsForm save={save} />);
    await linkNewDotsToNassau(user, nassau.id);
    await user.click(screen.getByRole('radio', { name: 'Set price' }));
    await user.type(screen.getByLabelText('$ per dot'), '.50');
    expect(screen.getByText('$0.50 a dot')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({
      nassauDotPrice: { kind: 'set', amountMinor: 50 } }));
  });

  it('refuses a set price that is not dollars and cents, and says how to enter it', async () => {
    const user = setupUser();
    const save = vi.fn();
    const { nassau } = nassauLinkedRound({ linked: false });
    render(<NewDotsForm save={save} />);
    await linkNewDotsToNassau(user, nassau.id);
    await user.click(screen.getByRole('radio', { name: 'Set price' }));
    await user.type(screen.getByLabelText('$ per dot'), '2.505');
    expect(screen.getByText('Enter the price as dollars and cents, like 1 or .50.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    expect(save).toHaveBeenLastCalledWith(null);
  });

  it('names the leftover cent when half an odd Front stake is not a whole cent', async () => {
    const user = setupUser();
    const { nassau } = nassauLinkedRound({ linked: false, frontMinor: 501 });
    render(<NewDotsForm save={vi.fn()} options={{ frontMinor: 501 }} />);
    await linkNewDotsToNassau(user, nassau.id);
    expect(screen.getByText('$2.50 a dot · 1¢ of the Front stake stays unallocated')).toBeVisible();
  });

  it('never offers a Nassau to link when the API does not advertise Dots on a Nassau', async () => {
    const user = setupUser();
    const { nassau } = nassauLinkedRound({ linked: false });
    render(<NewDotsForm save={vi.fn()} supported={false} />);
    await user.selectOptions(screen.getByLabelText('Game type'), 'dots');
    await user.selectOptions(screen.getByLabelText('Dots playing group'), '1');
    await user.click(dotsModeRadio('linked'));
    const picker = screen.getByLabelText('Linked game');
    expect(within(picker).queryByRole('option', { name: nassau.name })).toBeNull();
  });

  it('returns to the whole group and drops the price when the Dots game leaves the Nassau link', async () => {
    const user = setupUser();
    const save = vi.fn();
    const { nassau, f } = nassauLinkedRound({ linked: false });
    render(<NewDotsForm save={save} />);
    await linkNewDotsToNassau(user, nassau.id);
    await user.click(dotsModeRadio('individual'));
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    const saved: unknown = save.mock.lastCall?.[0];
    expect(saved).toMatchObject({ mode: 'individual', playerIds: f.ids });
    expect(saved).not.toHaveProperty('nassauDotPrice');
  });
});

describe('Dots linked to a Nassau: saving', () => {
  it('keeps the price editable after scoring and saves a new one', async () => {
    const user = setupUser();
    const { round, dots } = nassauLinkedRound();
    const { onSave } = renderPanel({ ...round, setupLocked: true, scoredGameSettings: true });
    await user.click(screen.getByRole('button', { name: /^Edit Fictional Nassau Dots/u }));
    expect(screen.getByLabelText('Linked game')).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Set price' }));
    await user.type(screen.getByLabelText('$ per dot'), '1');
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSave).toHaveBeenCalled(); });
    const games = onSave.mock.lastCall?.[0] ?? [];
    expect(games.find((game) => game.id === dots.id)).toMatchObject({ nassauDotPrice: { kind: 'set', amountMinor: 100 } });
  });

  it('keeps the draft and explains when the API cannot save a Nassau link', async () => {
    const user = setupUser();
    const { round } = nassauLinkedRound({ nassauDots: false });
    const { onSave } = renderPanel(round);
    await user.click(screen.getByRole('button', { name: /^Edit Fictional Nassau Dots/u }));
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => {
      expect(screen.getByText(/Linking Dots to a Nassau is temporarily unavailable/u)).toBeVisible();
    });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('keeps a Nassau with linked Dots on its golfers, and says how to change them', async () => {
    const user = setupUser();
    const { round } = nassauLinkedRound();
    const { onSave } = renderPanel(round);
    await user.click(screen.getByRole('button', { name: /^Edit Fictional Nassau$/u }));
    expect(screen.getByText(/Dots is linked to this Nassau, so it keeps these golfers/u)).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Opponent'), 'Fictional golfer 3');
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(screen.getByText(/so it keeps its golfers\. Move the same golfers/u)).toBeVisible(); });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('says deleting the Nassau also deletes its Dots game', () => {
    const { round } = nassauLinkedRound();
    renderPanel(round);
    expect(screen.getByText('Also deletes Fictional Nassau Dots.')).toBeVisible();
  });
});

describe('Dots linked to a Nassau: results', () => {
  it('settles 2v2 team dots on their own line at the price per dot', () => {
    const { round } = nassauLinkedRound({ variant: 'two-v-two-best-ball' });
    renderPanel(round);
    const settlement = screen.getByRole('region', { name: /Fictional Nassau Dots internal settlement/u });
    expect(within(settlement).getByText('$2.50 a dot · Separate from the Nassau bets')).toBeVisible();
    expect(within(settlement).getAllByText('Side A · team dots')).toHaveLength(2);
    expect(within(settlement).getByText(/Team dots: partners share each dot/u)).toBeInTheDocument();
  });

  it('settles 1v2 per golfer with opponents only, without the everyone-pays formula', () => {
    const { round } = nassauLinkedRound({ variant: 'one-v-two' });
    renderPanel(round);
    const settlement = screen.getByRole('region', { name: /Fictional Nassau Dots internal settlement/u });
    expect(within(settlement).queryByText(/team dots/u)).toBeNull();
    expect(within(settlement).queryByText(/^\(3 ×/u)).toBeNull();
    expect(within(settlement).getByText(/Fictional golfer 1 settles with each opponent; partners never settle/u))
      .toBeInTheDocument();
  });

  it('shows an odd Front stake\'s leftover cent as unallocated', () => {
    const { round } = nassauLinkedRound({ frontMinor: 501 });
    renderPanel(round);
    const settlement = screen.getByRole('region', { name: /Fictional Nassau Dots internal settlement/u });
    expect(within(settlement).getByText('$2.50 a dot · half the $5.01 Front stake, the same all round.'))
      .toBeInTheDocument();
    expect(within(settlement).getByText('$0.01 of the Front stake stays unallocated.')).toBeInTheDocument();
  });

  it('still explains a 1¢ Front stake, which leaves a zero price and only points, and its leftover cent', () => {
    const { round } = nassauLinkedRound({ frontMinor: 1 });
    renderPanel(round);
    const settlement = screen.getByRole('region', { name: /Fictional Nassau Dots internal settlement/u });
    expect(within(settlement).getByText(/No money configured · Points-only/u)).toBeInTheDocument();
    expect(within(settlement).getByText('$0.01 of the Front stake stays unallocated.')).toBeInTheDocument();
    expect(within(settlement).queryByText(/Total to settle/u)).toBeNull();
  });
});

describe('Dots linked to a Nassau: score entry', () => {
  it('offers Dots entry only to the two singles golfers, even in a foursome', () => {
    const { round, a, c } = nassauLinkedRound();
    renderHoleControls(round);
    expect(screen.getByText('Each golfer plays alone · Fictional golfer 1 · Fictional golfer 2')).toBeVisible();
    cleanup();
    renderHoleControls(round, c);
    expect(screen.queryByRole('button', { name: /Dots/u })).toBeNull();
    cleanup();
    renderHoleControls(round, a);
    expect(screen.getByRole('button', { name: /Dots/u })).toBeVisible();
  });

  it('shows 1v2 sides with each golfer keeping their own dots', () => {
    const { round } = nassauLinkedRound({ variant: 'one-v-two' });
    renderHoleControls(round);
    expect(screen.getByText('Fictional golfer 1 vs Fictional golfer 2 + Fictional golfer 3 · Each golfer keeps their own dots'))
      .toBeVisible();
  });

  it('locks Nassau-linked specials when the API does not advertise the link', () => {
    const { round } = nassauLinkedRound({ nassauDots: false });
    renderHoleControls(round);
    expect(screen.getByText('Dots linked to Nassau edits are temporarily unavailable in this app version.')).toBeVisible();
    expect(screen.getByRole('group', { name: /Fictional Nassau Dots specials/u })).toBeDisabled();
  });
});
