import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fictionalRoundScores, gameResult, scoreResult } from '../../client/scoring.test-support';
import type { GameWriteResult } from '../../domain/scoring';
import { SessionExpiredError } from '../../client/events';
import { OwnerScoresView } from './OwnerScoresView';
import { deferred, memoryScores } from './scoring.test-support';
import { strokeGameFixture, strokeGamesRound } from '../../domain/stroke-games.test-support';
import { calculateGameResults } from '../../domain/stableford';
import { publishedCourseHandicaps } from '../../domain/playing-handicaps';
import type { RoundGameDefinition } from '../../domain/games';

function mount(store = memoryScores(scoreResult().round)) {
  const onSessionExpired = vi.fn();
  return { ...store, onSessionExpired, ...render(<OwnerScoresView client={store.client}
    eventId={fictionalRoundScores.eventId} roundId={fictionalRoundScores.roundId} onSessionExpired={onSessionExpired} />) };
}
async function openGames(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'Round scorecard' });
  await user.click(screen.getByRole('button', { name: 'Games' }));
}

describe('games integrated with owner stroke entry', () => {
  it.each([
    ['full-course-v1', 'ball-drop'], ['group-low-v1', 'ball-drop'],
    ['full-course-v1', 'dots'], ['group-low-v1', 'dots'],
  ] as const)('shows CH and only applicable SO for %s in %s without another read or draft calculation', async (handicapRule, kind) => {
    const f = strokeGameFixture(18);
    const snapshot = { ...f.snapshot, players: f.snapshot.players.map((player, index) => ({
      ...player, handicapIndex: { ...player.handicapIndex, value: ['11', '4', '8', '3'][index] ?? '0' },
    })) };
    const cards = f.cards.map((card) => ({ ...card, etag: null, updatedAt: null,
      holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'unplayed' as const } })) }));
    const game: RoundGameDefinition = kind === 'dots' ? { id: f.ballDrop.id, name: 'Fictional 3s',
      kind: 'dots', version: 2, mode: 'rotating', rotationHoles: 3, groupNumber: 1,
      playerIds: f.snapshot.groups[0]?.playerIds ?? [], specials: [], stakeMinor: null,
      highLow: { version: 1, handicapRule } } : { ...f.ballDrop, handicapRule };
    const base = strokeGamesRound({ ...f, snapshot, cards });
    const round = { ...base, setupLocked: false, lastUpdatedAt: null, gameHandicapRules: 1 as const, teeStrokeAllocation: true,
      ...(kind === 'dots' ? { dotsHighLowVersion: 1 as const, dotsRulesVersions: [1, 2] as const } : {}),
      courseHandicaps: publishedCourseHandicaps(snapshot), games: { configuration: {
        eventId: base.eventId, roundId: base.roundId, etag: 'fictional-games', games: [game],
      }, results: calculateGameResults([game], snapshot, cards) } };
    const source = memoryScores(round);
    render(<OwnerScoresView client={source.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Enter scores' }));
    for (const [index, ch] of [11, 4, 8, 3].entries()) {
      const article = within(screen.getByRole('article', { name: `Fictional golfer ${String(index + 1)} scorecard` }));
      expect(article.getByRole('heading')).toHaveTextContent(`CH ${String(ch)}`);
      if (handicapRule === 'group-low-v1') expect(article.getByRole('heading')).toHaveTextContent(`SO ${String(ch - 3)}`);
      else expect(article.queryByLabelText(/Strokes off the low player/)).not.toBeInTheDocument();
    }
    expect(source.client.load).toHaveBeenCalledOnce();
    expect(source.client.save).not.toHaveBeenCalled();
    expect(source.client.saveGames).not.toHaveBeenCalled();
  });
  it('shows SO only for the Nines threesome, not for a foursome in another group', async () => {
    // Seven golfers: a foursome in group 1, and a net strokes-off Nines threesome in group 2.
    const f = strokeGameFixture(18, 7);
    const indexes = ['11', '4', '8', '3', '12', '6', '9'];
    const snapshot = { ...f.snapshot, players: f.snapshot.players.map((player, index) => ({
      ...player, handicapIndex: { ...player.handicapIndex, value: indexes[index] ?? '0' },
    })) };
    const cards = f.cards.map((card) => ({ ...card, etag: null, updatedAt: null,
      holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'unplayed' as const } })) }));
    const game: RoundGameDefinition = { id: f.ballDrop.id, name: 'Fictional Nines', kind: 'nines', version: 1,
      basis: 'net', handicapRule: 'group-low-v1', groupNumber: 2, playerIds: snapshot.groups[1]?.playerIds ?? [], stakeMinor: null };
    const base = strokeGamesRound({ ...f, snapshot, cards });
    const round = { ...base, setupLocked: false, lastUpdatedAt: null, gameHandicapRules: 1 as const, teeStrokeAllocation: true,
      courseHandicaps: publishedCourseHandicaps(snapshot), games: { configuration: {
        eventId: base.eventId, roundId: base.roundId, etag: 'fictional-games', games: [game],
      }, results: calculateGameResults([game], snapshot, cards) } };
    const source = memoryScores(round);
    render(<OwnerScoresView client={source.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    for (const index of [1, 2, 3, 4]) {
      const article = within(screen.getByRole('article', { name: `Fictional golfer ${String(index)} scorecard` }));
      expect(article.queryByLabelText(/Strokes off the low player/)).not.toBeInTheDocument();
    }
    await user.selectOptions(screen.getByLabelText('View group'), '2');
    // Group 2's Course Handicaps are 12, 6 and 9, so strokes off the low golfer are 6, 0 and 3.
    for (const [index, strokesOff] of [[5, 6], [6, 0], [7, 3]] as const) {
      const article = within(await screen.findByRole('article', { name: `Fictional golfer ${String(index)} scorecard` }));
      expect(article.getByRole('heading')).toHaveTextContent(`SO ${String(strokesOff)}`);
    }
  });
  it('saves customized gross and net games on existing strokes without writing or changing the raw card', async () => {
    const view = mount();
    const originalCards = view.read().cards;
    const user = userEvent.setup();
    await openGames(user);
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    await user.clear(screen.getByLabelText('Game name'));
    await user.type(screen.getByLabelText('Game name'), 'Fictional custom gross');
    await user.selectOptions(screen.getByLabelText('Points preset'), 'modified');
    await user.clear(screen.getByLabelText('Better than listed points'));
    await user.type(screen.getByLabelText('Better than listed points'), '14');
    await user.click(screen.getByRole('button', { name: 'Add better band' }));
    expect(screen.getByLabelText('Points at -4 relative to par')).toHaveValue('14');
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    await screen.findByText('Game settings saved.');
    expect(view.client.saveGames).toHaveBeenCalledOnce();
    expect(vi.mocked(view.client.saveGames).mock.calls[0]?.[3]).toBeNull();
    expect(view.read().games?.configuration.games[0]?.points?.betterScorePoints).toBe(14);
    expect(screen.getByRole('region', { name: 'Fictional custom gross results' })).toHaveTextContent('Custom points');
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    await user.clear(screen.getByLabelText('Game name'));
    await user.type(screen.getByLabelText('Game name'), 'Fictional net game');
    await user.selectOptions(screen.getByLabelText('Score basis'), 'net');
    expect(screen.getByLabelText('Handicap allowance (%)')).toHaveValue('95');
    await user.clear(screen.getByLabelText('Handicap allowance (%)'));
    await user.type(screen.getByLabelText('Handicap allowance (%)'), '100');
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    await screen.findByText('Game settings saved.');
    expect(view.read().games?.configuration.games).toHaveLength(2);
    expect(view.read().games?.configuration.games[1]?.handicapAllowancePercent).toBe(100);
    expect(screen.getByRole('region', { name: 'Fictional net game results' })).toHaveTextContent('No captured Handicap Index');
    expect(view.client.save).not.toHaveBeenCalled();
    expect(view.read().cards).toEqual(originalCards);
    await user.click(screen.getByRole('button', { name: 'Scorecards' }));
    expect(screen.getByLabelText('Game')).toHaveValue(view.read().games?.configuration.games[0]?.id);
    const points = screen.getByRole('row', { name: 'Fictional Player 1 · Fictional custom gross points' });
    expect(within(points).getAllByRole('cell').at(-1)).toHaveTextContent('0*');
    expect(view.client.saveGames).toHaveBeenCalledTimes(2);
    const netId = view.read().games?.configuration.games[1]?.id;
    if (!netId) throw new Error('Missing fictional net game.');
    await user.selectOptions(screen.getByLabelText('Game'), netId);
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await user.click(screen.getByRole('button', { name: 'Scorecards' }));
    expect(screen.getByLabelText('Game')).toHaveValue(netId);
  });

  it('retains both rule and stroke drafts across tabs and explicitly warns about unsaved settings', async () => {
    const view = mount();
    const user = userEvent.setup();
    await openGames(user);
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    await user.clear(screen.getByLabelText('Game name'));
    await user.type(screen.getByLabelText('Game name'), 'Fictional pending rules');
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    expect(screen.getByText('Unsaved game settings. Open Games to save or cancel them.')).toBeVisible();
    const player = within(screen.getByRole('article', { name: 'Fictional Player 1 scorecard' }));
    await user.clear(player.getByRole('textbox'));
    await user.type(player.getByRole('textbox'), '5');
    await user.click(screen.getByRole('button', { name: 'Games' }));
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional pending rules');
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    expect(screen.getByRole('textbox', { name: 'Fictional Player 1 score' })).toHaveValue('5');
    expect(view.client.save).not.toHaveBeenCalled();
    expect(view.client.saveGames).not.toHaveBeenCalled();
  });

  it('aborts a pending game save on route exit and never accepts a late private round', async () => {
    const store = memoryScores();
    const pending = deferred<GameWriteResult>();
    vi.mocked(store.client.saveGames).mockReturnValueOnce(pending.promise);
    const view = mount(store);
    const user = userEvent.setup();
    await openGames(user);
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    const request = vi.mocked(store.client.saveGames).mock.calls[0];
    if (!request) throw new Error('Missing fictional game request.');
    view.unmount();
    expect(request[5].aborted).toBe(true);
    await act(async () => { pending.resolve(gameResult(request[2], request[3], request[4])); await pending.promise; });
    expect(screen.queryByRole('heading', { name: 'Games' })).not.toBeInTheDocument();
  });

  it('clears private game controls and signals session expiry on a rejected save', async () => {
    const store = memoryScores();
    vi.mocked(store.client.saveGames).mockRejectedValueOnce(new SessionExpiredError('Sign in again.'));
    const view = mount(store);
    const user = userEvent.setup();
    await openGames(user);
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in again');
    expect(view.onSessionExpired).toHaveBeenCalledWith('Sign in again.');
    expect(screen.queryByRole('button', { name: 'Add game' })).not.toBeInTheDocument();
  });
  it('does not imply cancelling an uncertain game save rolled back a committed configuration', async () => {
    const store = memoryScores();
    const save = vi.mocked(store.client.saveGames).getMockImplementation();
    if (!save) throw new Error('Missing fictional game writer.');
    vi.mocked(store.client.saveGames).mockImplementationOnce(async (...args) => {
      await save(...args);
      throw new Error('Fictional response timed out.');
    });
    mount(store);
    const user = userEvent.setup();
    await openGames(user);
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    const panel = within(screen.getByRole('region', { name: 'Round games' }));
    expect(await panel.findByText('Fictional response timed out.')).toBeVisible();
    await user.click(panel.getByRole('button', { name: 'Cancel editing' }));
    expect(panel.getByText('Closing editing does not undo an earlier save. Refresh to see the saved settings.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Refresh saved round' }));
    expect(await panel.findByRole('heading', { name: 'Stableford' })).toBeVisible();
    expect(store.client.saveGames).toHaveBeenCalledOnce();
    expect(store.read().games?.configuration.games).toHaveLength(1);
  });
});

describe('Games tab with an Edit games link', () => {
  function mountWithLink(round = scoreResult().round) {
    const store = memoryScores(round);
    const gamesEditHref = vi.fn(() => '#fictional-games-step');
    render(<OwnerScoresView client={store.client} eventId={fictionalRoundScores.eventId}
      roundId={fictionalRoundScores.roundId} onSessionExpired={vi.fn()} gamesEditHref={gamesEditHref} />);
    return { gamesEditHref };
  }

  it('lists games read-only for the organizer and links to the setup Games step', async () => {
    const user = userEvent.setup();
    mountWithLink();
    await openGames(user);
    expect(screen.getByRole('link', { name: 'Edit games' })).toHaveAttribute('href', '#fictional-games-step');
    expect(screen.queryByRole('button', { name: 'Add game' })).not.toBeInTheDocument();
  });

  it('keeps in-place game settings for a public scorer who may add only their own games', async () => {
    const user = userEvent.setup();
    // An unscored round: public scorers may add their own games only before the first score.
    const round = { ...fictionalRoundScores, internalGamesSupported: true,
      permissions: { role: 'public' as const, canManageGames: false, canManageInternalGames: true,
        writePlayerIds: fictionalRoundScores.permissions?.writePlayerIds ?? [] } };
    const { gamesEditHref } = mountWithLink(round);
    await openGames(user);
    expect(screen.getByRole('button', { name: 'Add game' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Edit games' })).not.toBeInTheDocument();
    expect(gamesEditHref).not.toHaveBeenCalled();
  });

  it('holds Edit games while a typed score is unsaved, since leaving would drop it', async () => {
    const user = userEvent.setup();
    mountWithLink();
    await user.click(await screen.findByRole('button', { name: 'Enter scores' }));
    const player = within(screen.getByRole('article', { name: 'Fictional Player 1 scorecard' }));
    await user.clear(player.getByRole('textbox'));
    await user.type(player.getByRole('textbox'), '5');
    await user.click(screen.getByRole('button', { name: 'Games' }));
    expect(screen.queryByRole('link', { name: 'Edit games' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit games' })).toBeDisabled();
  });
});
