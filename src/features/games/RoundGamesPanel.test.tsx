import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { pickBasis } from './handicap-basis.test-support';
import { StrictMode } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { fictionalId } from '../../client/catalog.test-support';
import { EventChangedError } from '../../client/events';
import { fictionalRoundScores, gameResult, withGameResults } from '../../client/scoring.test-support';
import type { RoundGameDefinition } from '../../domain/games';
import type { GameWriteResult, RoundScores } from '../../domain/scoring';
import { stablefordPoints } from '../../domain/stableford';
import { RoundGamesPanel } from './index';
import type { RoundGamesPanelProps } from './index';
import { teamLeaderboardGame, teamLeaderboardRound } from '../../client/leaderboard.test-support';

const original: RoundGameDefinition = {
  id: fictionalId(701), name: 'Fictional original game', preset: 'standard', basis: 'gross',
  handicapAllowancePercent: 95, points: stablefordPoints('standard'),
};
const configured = withGameResults(fictionalRoundScores, [original], 'fictional-base');
const peer: RoundGameDefinition = {
  ...original, id: fictionalId(702), name: 'Fictional peer game', basis: 'net',
  preset: 'modified', points: stablefordPoints('modified'),
};

function setup(round: RoundScores = fictionalRoundScores, initialAdd?: boolean, defaultGroupNumber?: number) {
  const onSave = vi.fn<RoundGamesPanelProps['onSave']>().mockImplementation(
    (games, etag, id) => Promise.resolve(gameResult(games, etag, id, round)),
  );
  const onRefresh = vi.fn<RoundGamesPanelProps['onRefresh']>().mockResolvedValue(round);
  const onDirtyChange = vi.fn<RoundGamesPanelProps['onDirtyChange']>();
  const props = { round, busy: false, onSave, onRefresh, onDirtyChange, ...(initialAdd === undefined ? {} : { initialAdd }),
    ...(defaultGroupNumber === undefined ? {} : { defaultGroupNumber }) };
  return { ...render(<RoundGamesPanel {...props} />), props, onSave, onRefresh, onDirtyChange };
}

function field(name: string, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
async function saved() {
  await waitFor(() => { expect(screen.getByRole('status')).toHaveTextContent('Game settings saved.'); });
}

describe('RoundGamesPanel', () => {
  it.each([[9, 9], [99, 4]])('prefers saved group %i when eligible, otherwise uses group %i without resetting drafts on rerenders', (preferred, expected) => {
    const round: RoundScores = { ...fictionalRoundScores, internalGamesSupported: true, supportedGameKinds: ['dots'],
      dotsIndividualPlayerCounts: [1, 2, 3, 4],
      groups: [{ number: 4, playerIds: fictionalRoundScores.cards.slice(0, 2).map((card) => card.playerId) },
        { number: 9, playerIds: fictionalRoundScores.cards.slice(2).map((card) => card.playerId) }],
      permissions: { role: 'public', writePlayerIds: fictionalRoundScores.cards.map((card) => card.playerId),
        canManageGames: false, canManageInternalGames: true } };
    const view = setup(round, true, preferred);
    expect(screen.getByLabelText('Dots playing group')).toHaveValue(String(expected));
    const manual = expected === 9 ? 4 : 9;
    field('Dots playing group', String(manual));
    view.rerender(<RoundGamesPanel {...view.props} defaultGroupNumber={expected} round={{ ...round }} />);
    expect(screen.getByLabelText('Dots playing group')).toHaveValue(String(manual));
    expect(view.onSave).not.toHaveBeenCalled();
  });

  it('does not apply the caller default to an existing saved game', () => {
    const ids = fictionalRoundScores.cards.map((card) => card.playerId);
    const game: RoundGameDefinition = { id: fictionalId(2200), name: 'Fictional saved group game',
      kind: 'dots', version: 1, mode: 'individual', groupNumber: 9, playerIds: ids.slice(2).reverse(), stakeMinor: null, specials: [] };
    const round: RoundScores = { ...withGameResults(fictionalRoundScores, [game], 'saved-dots'),
      supportedGameKinds: ['dots'], dotsIndividualPlayerCounts: [1, 2, 3, 4],
      groups: [{ number: 4, playerIds: ids.slice(0, 2) }, { number: 9, playerIds: ids.slice(2) }] };
    const view = setup(round, undefined, 4);
    click(`Edit ${game.name}`);
    expect(screen.getByLabelText('Dots playing group')).toHaveValue('9');
    expect(screen.getByLabelText('Game name')).toHaveValue(game.name);
    view.rerender(<RoundGamesPanel {...view.props} defaultGroupNumber={4} />);
    expect(screen.getByLabelText('Dots playing group')).toHaveValue('9');
    expect(view.onSave).not.toHaveBeenCalled();
  });

  it('initially opens only the permitted internal draft with its eligible saved group for ordinary public setup', () => {
    const round: RoundScores = { ...fictionalRoundScores, internalGamesSupported: true, supportedGameKinds: ['dots'],
      permissions: { role: 'public', writePlayerIds: fictionalRoundScores.cards.map((card) => card.playerId),
        canManageGames: false, canManageInternalGames: true } };
    const view = setup(round, true);
    expect(screen.getByLabelText('Game type')).toHaveValue('dots');
    expect(screen.getByLabelText('Game name')).toHaveValue('Dots · Individual');
    expect(screen.getByLabelText('Dots playing group')).toHaveValue(String(round.groups[0]?.number));
    expect(screen.queryByRole('option', { name: 'Stableford' })).not.toBeInTheDocument();
    expect(view.onSave).not.toHaveBeenCalled();
  });

  it('saves an editable named Churchie using its saved round group and retains draft/retry identity on failure or capability loss', async () => {
    const round: RoundScores = { ...fictionalRoundScores, churchyEnabled: true,
      churchyRulesVersions: [1, 2, 3], churchyCustomNames: true };
    const view = setup(round, true);
    view.onSave.mockResolvedValue(null);
    field('Game type', 'churchy');
    expect(screen.getByLabelText('Churchie playing group')).toHaveValue(String(round.groups[0]?.number));
    field('Game name', 'Fictional mobile Churchie');
    click('Save game');
    await screen.findByText(/Save is not confirmed/);
    const first = view.onSave.mock.calls[0];
    expect(first?.[0][0]).toMatchObject({ kind: 'churchy', version: 3, name: 'Fictional mobile Churchie',
      groupNumber: round.groups[0]?.number, playerIds: round.groups[0]?.playerIds });
    click('Retry save');
    await waitFor(() => { expect(view.onSave).toHaveBeenCalledTimes(2); });
    expect(view.onSave.mock.calls[1]).toEqual(first);
    const legacy = { ...round };
    delete legacy.churchyCustomNames;
    view.rerender(<RoundGamesPanel {...view.props} round={legacy} />);
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional mobile Churchie');
    expect(screen.getByLabelText('Game name')).toBeDisabled();
    click('Retry save');
    expect(view.onSave).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Custom Churchie names are temporarily unavailable in this app version. Your draft is retained.')).toBeVisible();
  });

  it('opens one unsaved initial draft, retains edits across refresh props and does not reopen after cancel or save', async () => {
    const view = setup(configured, true);
    expect(screen.getByLabelText('Game name')).toHaveValue('Stableford');
    expect(view.onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(view.onSave).not.toHaveBeenCalled();
    field('Game name', 'Fictional mobile draft');
    view.rerender(<RoundGamesPanel {...view.props} round={{ ...configured }} />);
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional mobile draft');
    click('Cancel editing');
    view.rerender(<RoundGamesPanel {...view.props} round={{ ...configured }} />);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    click('Add game');
    click('Save game');
    await saved();
    view.rerender(<RoundGamesPanel {...view.props} round={{ ...configured }} />);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(view.onSave.mock.calls[0]?.[0]).toHaveLength(2);
    expect(view.onSave.mock.calls[0]?.[0][0]).toEqual(original);
  });

  it.each(['unauthorized', 'archived', 'limit', 'busy', 'locked-public'] as const)(
    'does not initially open a draft when %s', (condition) => {
      const round: RoundScores = condition === 'unauthorized' ? { ...configured,
        permissions: { role: 'public', writePlayerIds: [], canManageGames: false } }
        : condition === 'archived' ? { ...configured, eventStatus: 'archived' }
          : condition === 'locked-public' ? { ...configured, setupLocked: true, internalGamesSupported: true,
            permissions: { role: 'public', writePlayerIds: [], canManageGames: false, canManageInternalGames: true } }
            : condition === 'limit' ? withGameResults(fictionalRoundScores,
              Array.from({ length: 16 }, (_, index) => ({ ...original, id: fictionalId(2000 + index) })), 'full')
              : configured;
      const props = { round, initialAdd: true, busy: condition === 'busy', onDirtyChange: vi.fn(),
        onSave: vi.fn(), onRefresh: vi.fn() };
      render(<RoundGamesPanel {...props} />);
      expect(screen.queryByRole('form')).not.toBeInTheDocument();
      expect(props.onSave).not.toHaveBeenCalled();
      expect(props.onDirtyChange).not.toHaveBeenCalledWith(true);
    });

  it('does not open a draft when initialAdd changes after the first mount', () => {
    const view = setup();
    view.rerender(<RoundGamesPanel {...view.props} initialAdd />);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(view.onSave).not.toHaveBeenCalled();
  });

  it('does not reopen the initial draft after authority is lost and regained', () => {
    const view = setup(configured, true);
    field('Game name', 'Fictional interrupted draft');
    view.rerender(<RoundGamesPanel {...view.props} round={{ ...configured,
      permissions: { role: 'public', writePlayerIds: [], canManageGames: false } }} />);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    view.rerender(<RoundGamesPanel {...view.props} />);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(view.onSave).not.toHaveBeenCalled();
    click('Add game');
    expect(screen.getByLabelText('Game name')).toHaveValue('Stableford');
  });

  it('uses explicit public Quick capability without elevating public or player roles to owner', () => {
    const round: RoundScores = { ...fictionalRoundScores, quickRound: true,
      permissions: { role: 'public', writePlayerIds: [], canManageGames: true } };
    const view = setup(round);
    click('Add game');
    expect(screen.getByLabelText('Game type')).toBeEnabled();
    const ordinary = { ...round };
    delete ordinary.quickRound;
    view.rerender(<RoundGamesPanel {...view.props} round={ordinary} />);
    expect(screen.queryByLabelText('Game type')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add game' })).not.toBeInTheDocument();
    view.rerender(<RoundGamesPanel {...view.props} round={{ ...round,
      permissions: { role: 'player', writePlayerIds: [], canManageGames: true } }} />);
    expect(screen.queryByRole('button', { name: 'Add game' })).not.toBeInTheDocument();
  });
  it.each(['skins', 'ball-drop'] as const)('creates %s with dedicated wire fields and retains the complete draft/request on unconfirmed save', async (kind) => {
    const view = setup({ ...fictionalRoundScores, gameHandicapRules: 1 });
    view.onSave.mockResolvedValue(null);
    click('Add game');
    field('Game type', kind);
    field('Game name', `Fictional new ${kind}`);
    if (kind === 'ball-drop') {
      for (const [index, card] of fictionalRoundScores.cards.entries()) field(`Team 1 member ${String(index + 1)}`, card.playerId);
    } else fireEvent.click(screen.getByLabelText('Carry tied skins forward'));
    click('Save game');
    await screen.findByText('Save is not confirmed. Your draft is retained; retry when other work finishes.');
    expect(screen.getByLabelText('Game name')).toHaveValue(`Fictional new ${kind}`);
    const first = view.onSave.mock.calls[0];
    expect(first?.[0][0]).toMatchObject({ kind, version: 1 });
    expect(first?.[0][0]).not.toHaveProperty('points');
    expect(first?.[0][0]).not.toHaveProperty('handicapAllowancePercent');
    if (kind === 'skins') expect(first?.[0][0]).toHaveProperty('carryOrder', 'shared-group-v1');
    click('Retry save');
    await waitFor(() => { expect(view.onSave).toHaveBeenCalledTimes(2); });
    expect(view.onSave.mock.calls[1]).toEqual(first);
    // Mounting reports a clean list; once the editor opened, the unconfirmed draft never reads as clean.
    const dirtyStates = view.onDirtyChange.mock.calls.map(([dirty]) => dirty);
    expect(dirtyStates.slice(dirtyStates.indexOf(true))).not.toContain(false);
  });
  describe('Ball Drop 3 Net', () => {
    const supported: RoundScores = { ...fictionalRoundScores, gameHandicapRules: 1, ballDropThreeNet: true };
    // Starts a new Ball Drop draft in 3 Net with the round's four golfers as team 1.
    function draftThreeNet() {
      click('Add game');
      field('Game type', 'ball-drop');
      field('Game name', 'Fictional 3 Net');
      field('Game format', 'ball-drop-three-net');
      for (const [index, card] of fictionalRoundScores.cards.entries()) field(`Team 1 member ${String(index + 1)}`, card.playerId);
    }

    it('saves a 3 Net game when the API advertises it', async () => {
      const view = setup(supported);
      draftThreeNet();
      click('Save game');
      await saved();
      expect(view.onSave.mock.calls[0]?.[0][0]).toMatchObject({ kind: 'ball-drop', format: 'ball-drop-three-net', basis: 'net' });
    });

    it('blocks saving and keeps the draft when the API stops advertising 3 Net, then saves once it returns', async () => {
      const view = setup(supported);
      draftThreeNet();
      const { ballDropThreeNet, ...withoutSupport } = supported;
      void ballDropThreeNet;
      view.rerender(<RoundGamesPanel {...view.props} round={withoutSupport} />);
      click('Save game');
      expect(await screen.findByText('Ball Drop 3 Net is temporarily unavailable in this app version. Your draft is retained.'))
        .toBeVisible();
      expect(view.onSave).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Game name')).toHaveValue('Fictional 3 Net');
      expect(screen.getByLabelText('Game format')).toHaveValue('ball-drop-three-net');
      view.rerender(<RoundGamesPanel {...view.props} round={supported} />);
      click('Save game');
      await saved();
      expect(view.onSave.mock.calls[0]?.[0][0]).toMatchObject({ name: 'Fictional 3 Net', format: 'ball-drop-three-net' });
    });
  });
  it('renders saved results directly for players and discards an owner editor on permission loss without permitting save', () => {
    const view = setup(configured);
    click(`Edit ${original.name}`);
    expect(screen.getByRole('button', { name: /Save game/ })).toBeVisible();
    view.rerender(<RoundGamesPanel {...view.props} round={{ ...configured,
      permissions: { role: 'player', viewerPlayerId: fictionalId(1), writePlayerIds: [fictionalId(1)], canManageGames: false } }} />);
    expect(screen.getByRole('region', { name: `${original.name} results` })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Add game|Edit Fictional|Save game/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Game name')).not.toBeInTheDocument();
    expect(view.onSave).not.toHaveBeenCalled();
    view.rerender(<RoundGamesPanel {...view.props} />);
    expect(screen.queryByRole('button', { name: /Save game/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Edit ${original.name}` })).toBeVisible();
  });
  it('repairs stale assignments using current round cards, preserves peer games, and clears stale state after confirmation', async () => {
    const savedGames = teamLeaderboardRound.games;
    const result = savedGames?.results[0];
    if (!savedGames || !result) throw new Error('Missing fictional games.');
    const replacementId = fictionalId(970);
    const round: RoundScores = {
      ...teamLeaderboardRound,
      cards: teamLeaderboardRound.cards.map((card, index) => index === 0
        ? { ...card, playerId: replacementId, displayName: 'Fictional new golfer' } : card),
      games: {
        ...savedGames, configuration: { ...savedGames.configuration, games: [teamLeaderboardGame, peer] },
        results: [{ ...result, teams: [], teamSetupRequired: true }],
      },
    };
    const { onSave, props, rerender } = setup(round);
    click(`Edit ${teamLeaderboardGame.name}`);
    expect(screen.getByText(/A selected golfer is no longer/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save game' })).toBeDisabled();
    field('Team 1 member 1', replacementId);
    field('Team 1 name', 'Fictional repaired team');
    click('Save game');
    await saved();
    const call = onSave.mock.calls[0];
    if (!call) throw new Error('Missing fictional save.');
    expect(call[0]).toHaveLength(2);
    expect(call[0][1]).toEqual(peer);
    expect(call[0][0]).toMatchObject({
      format: 'two-net-better-ball', handicapAllowancePercent: 100,
      teams: [{ name: 'Fictional repaired team', playerIds: [replacementId, teamLeaderboardRound.cards[1]?.playerId] }, {}, {}],
    });
    rerender(<RoundGamesPanel {...props} round={gameResult(...call, round).round} />);
    expect(screen.queryByText(/Update team assignments/)).not.toBeInTheDocument();
  });

  it('retains explicit assignments and retry identity when a team save is unconfirmed', async () => {
    const { onSave } = setup(teamLeaderboardRound);
    onSave.mockResolvedValueOnce(null);
    click(`Edit ${teamLeaderboardGame.name}`);
    field('Points preset', 'standard');
    click('Save game');
    await waitFor(() => { expect(screen.getByText(/Save is not confirmed/)).toBeVisible(); });
    expect(screen.getByLabelText('Team 1 member 1')).toHaveValue(teamLeaderboardRound.cards[0]?.playerId);
    click('Retry save');
    await saved();
    expect(onSave.mock.calls[1]).toEqual(onSave.mock.calls[0]);
  });

  it('does not invent defaults for a legacy round and cancels an unsaved draft', () => {
    const { onSave, onDirtyChange } = setup();
    expect(screen.getByRole('heading', { name: `Games · ${fictionalRoundScores.roundName}` })).toBeVisible();
    expect(screen.getByText(fictionalRoundScores.eventName)).toBeVisible();
    expect(screen.getByText(`${fictionalRoundScores.courseName} · ${fictionalRoundScores.teeName} / ${fictionalRoundScores.teeCategory}`)).toBeVisible();
    expect(screen.getByText('No games configured for this round.')).toBeVisible();
    expect(onSave).not.toHaveBeenCalled();
    click('Add game');
    expect(screen.getByLabelText('Points at -4 relative to par')).toHaveValue('6');
    expect(screen.queryByLabelText('Handicap allowance (%)')).not.toBeInTheDocument();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    click('Cancel editing');
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves several gross/net games from seeds and displays server-derived results in configured order', async () => {
    const { onSave, onDirtyChange, rerender, props } = setup();
    click('Add game');
    field('Game name', 'Fictional gross game');
    click('Save game');
    await saved();
    expect(onSave).toHaveBeenCalledOnce();
    const call = onSave.mock.calls[0];
    if (!call) throw new Error('Missing fictional save.');
    const [games, etag, id] = call;
    expect(etag).toBeNull();
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    expect(games[0]).toMatchObject({ name: 'Fictional gross game', basis: 'gross', handicapAllowancePercent: 95 });
    expect(games[0]?.id).not.toBe(id);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    rerender(<RoundGamesPanel {...props} round={gameResult(games, etag, id).round} />);
    click('Add game');
    field('Game name', 'Fictional net game');
    field('Points preset', 'modified');
    pickBasis('Net');
    expect(screen.getByLabelText('Handicap allowance (%)')).toHaveValue('95');
    field('Better than listed points', '13');
    field('Worse than listed points', '-6');
    click('Add better band');
    field('Points at -4 relative to par', '10');
    click('Save game');
    await saved();
    const second = onSave.mock.calls[1];
    if (!second) throw new Error('Missing second fictional save.');
    expect(second[0]).toHaveLength(2);
    expect(second[0][0]).toEqual(games[0]);
    expect(second[0][1]).toMatchObject({
      basis: 'net', preset: 'modified', handicapAllowancePercent: 95,
      points: { betterScorePoints: 13, worseScorePoints: -6, rows: [
        { scoreToPar: -4, points: 10 }, { scoreToPar: -3, points: 8 }, { scoreToPar: -2, points: 5 },
        { scoreToPar: -1, points: 2 }, { scoreToPar: 0, points: 0 },
        { scoreToPar: 1, points: -1 }, { scoreToPar: 2, points: -2 },
      ] },
    });
    rerender(<RoundGamesPanel {...props} round={gameResult(...second).round} />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent))
      .toEqual(['Fictional gross game', 'Fictional net game']);
    expect(screen.queryByText(/ranking/i)).not.toBeInTheDocument();
  });

  it.each([
    ['Game name', ' '],
    ['Game name', 'x'.repeat(101)],
    ['Better than listed points', ''],
    ['Worse than listed points', '3.5'],
    ['Points at 0 relative to par', '9007199254740992'],
    ['Points at 0 relative to par', 'Infinity'],
  ])('does not call save for invalid %s = %j', (name, value) => {
    const { onSave } = setup();
    click('Add game');
    field(name, value);
    click('Save game');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Check the game name');
  });

  it('shows save feedback directly above the Save button while editing, then back at the top after saving', async () => {
    const scroll = vi.fn();
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
    try {
      setup();
      click('Add game');
      field('Game name', ' ');
      click('Save game');
      const notice = screen.getByRole('status');
      expect(notice).toHaveTextContent('Check the game name');
      const actions = screen.getByRole('button', { name: 'Save game' }).parentElement;
      expect(notice.nextElementSibling).toBe(actions);
      expect(notice.closest('form')).toBe(actions?.closest('form'));
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' });
      field('Game name', 'Fictional fixed game');
      click('Save game');
      await saved();
      expect(screen.queryByRole('button', { name: 'Save game' })).not.toBeInTheDocument();
      expect(screen.getByRole('status').closest('form')).toBeNull();
    } finally {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', descriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });

  it.each(['', '0', '101', '1.2'])('rejects invalid visible net allowance %j', (value) => {
    const { onSave } = setup();
    click('Add game');
    pickBasis('Net');
    field('Handicap allowance (%)', value);
    click('Save game');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('net allowance');
  });

  it('ignores a hidden invalid allowance for gross, accepting zero and negative points', async () => {
    const { onSave } = setup();
    click('Add game');
    pickBasis('Net');
    field('Handicap allowance (%)', '');
    pickBasis('Gross');
    field('Better than listed points', '0');
    field('Worse than listed points', '-3');
    click('Save game');
    await saved();
    expect(onSave.mock.calls[0]?.[0][0]).toMatchObject({
      handicapAllowancePercent: 95, points: { betterScorePoints: 0, worseScorePoints: -3 },
    });
  });

  it('retains the original body, request identity, game identity, and opening etag across uncertain failures and prop updates', async () => {
    const { onSave, props, rerender, onDirtyChange } = setup(configured);
    onSave.mockRejectedValueOnce(new Error('Connection interrupted.'));
    click(`Edit ${original.name}`);
    field('Game name', 'Fictional intended game');
    click('Save game');
    await screen.findByText('Connection interrupted.');
    const first = onSave.mock.calls[0];
    if (!first) throw new Error('Missing fictional attempt.');
    expect(first[1]).toBe('fictional-base');
    expect(first[0][0]?.id).toBe(original.id);
    rerender(<RoundGamesPanel {...props} round={withGameResults(fictionalRoundScores, [original, peer], 'fictional-newer')} />);
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional intended game');
    click('Retry save');
    await saved();
    expect(onSave.mock.calls[1]?.[0]).toBe(first[0]);
    expect(onSave.mock.calls[1]?.[1]).toBe(first[1]);
    expect(onSave.mock.calls[1]?.[2]).toBe(first[2]);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('creates a new request only for a changed intent and keeps the original etag and game id', async () => {
    const { onSave } = setup(configured);
    onSave.mockRejectedValueOnce(new Error('Uncertain save.'));
    click(`Edit ${original.name}`);
    click('Save game');
    await screen.findByText('Uncertain save.');
    field('Game name', 'Fictional changed intent');
    click('Save game');
    await saved();
    expect(onSave.mock.calls[1]?.[2]).not.toBe(onSave.mock.calls[0]?.[2]);
    expect(onSave.mock.calls[1]?.[1]).toBe('fictional-base');
    expect(onSave.mock.calls[1]?.[0][0]?.id).toBe(original.id);
  });

  it('retains draft and request identity when the shared serial operation returns null', async () => {
    const { onSave, onDirtyChange } = setup();
    onSave.mockResolvedValueOnce(null);
    click('Add game');
    click('Save game');
    await screen.findByText(/Save is not confirmed/);
    expect(screen.getByLabelText('Game name')).toHaveValue('Stableford');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(screen.queryByText('Game settings saved.')).not.toBeInTheDocument();
    click('Retry save');
    await saved();
    expect(onSave.mock.calls[1]).toEqual(onSave.mock.calls[0]);
  });

  it('requires a nonnull explicit refresh and review after a conflict, preserving peer-added and peer-edited games', async () => {
    const initial = withGameResults(fictionalRoundScores, [original, peer], 'fictional-base');
    const { onSave, onRefresh, props, rerender } = setup(initial);
    onSave.mockRejectedValueOnce(new EventChangedError('Changed.'));
    click(`Edit ${original.name}`);
    field('Game name', 'Fictional my draft');
    click('Save game');
    await screen.findByText(/Game settings changed\. Your draft/);
    expect(screen.getByRole('button', { name: 'Retry save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Review my game against latest settings' })).toBeDisabled();
    const added = { ...original, id: fictionalId(703), name: 'Fictional new peer game' };
    const peerEdited = { ...peer, name: 'Fictional peer edited elsewhere' };
    const changedOriginal = { ...original, name: 'Fictional original changed elsewhere' };
    const latest = withGameResults(fictionalRoundScores, [changedOriginal, peerEdited, added], 'fictional-latest');
    rerender(<RoundGamesPanel {...props} round={latest} />);
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional my draft');
    expect(screen.getByRole('button', { name: 'Review my game against latest settings' })).toBeDisabled();
    onRefresh.mockResolvedValueOnce(null);
    click('Refresh latest settings');
    await screen.findByText(/Refresh is not confirmed/);
    expect(screen.getByRole('button', { name: 'Review my game against latest settings' })).toBeDisabled();
    onRefresh.mockRejectedValueOnce(new Error('Refresh interrupted.'));
    click('Refresh latest settings');
    await screen.findByText('Refresh interrupted.');
    expect(screen.getByRole('button', { name: 'Review my game against latest settings' })).toBeDisabled();
    onRefresh.mockResolvedValueOnce(latest);
    click('Refresh latest settings');
    await screen.findByText('Latest settings loaded. Review your game before saving.');
    expect(screen.getByText(/This game changed in the latest settings/)).toBeVisible();
    expect(onSave).toHaveBeenCalledOnce();
    click('Review my game against latest settings');
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional my draft');
    click('Save game');
    await saved();
    const updated = onSave.mock.calls[1];
    expect(updated?.[1]).toBe('fictional-latest');
    expect(updated?.[2]).not.toBe(onSave.mock.calls[0]?.[2]);
    expect(updated?.[0]).toEqual([{ ...original, name: 'Fictional my draft' }, peerEdited, added]);
  });

  it('appends a conflicted new game to refreshed games without changing its original game id', async () => {
    const { onSave, onRefresh } = setup();
    onSave.mockRejectedValueOnce(new EventChangedError('Changed.'));
    onRefresh.mockResolvedValue(withGameResults(fictionalRoundScores, [peer], 'fictional-peer'));
    click('Add game');
    click('Save game');
    await screen.findByText(/Game settings changed\. Your draft/);
    field('Game name', 'Fictional new game');
    expect(screen.getByRole('button', { name: 'Save game' })).toBeDisabled();
    click('Refresh latest settings');
    await screen.findByText('Latest settings loaded. Review your game before saving.');
    click('Review my game against latest settings');
    click('Save game');
    await saved();
    expect(onSave.mock.calls[1]?.[0][0]).toEqual(peer);
    expect(onSave.mock.calls[1]?.[0][1]?.id).toEqual(onSave.mock.calls[0]?.[0][0]?.id);
  });

  it('treats a matching acknowledgement with a later differing projection as review-required, not latest saved', async () => {
    const { onSave, onRefresh, onDirtyChange } = setup(configured);
    const latest = withGameResults(fictionalRoundScores, [{ ...original, name: 'Fictional later game' }, peer], 'fictional-later');
    onSave.mockImplementationOnce((games, etag, id) => Promise.resolve({
      ...gameResult(games, etag, id, configured), round: latest,
    }));
    onRefresh.mockResolvedValue(latest);
    click(`Edit ${original.name}`);
    field('Game name', 'Fictional acknowledged intent');
    click('Save game');
    await screen.findByText(/Your save was acknowledged, but the latest settings differ/);
    expect(screen.queryByText('Game settings saved.')).not.toBeInTheDocument();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional acknowledged intent');
    expect(screen.getByRole('button', { name: 'Review my game against latest settings' })).toBeDisabled();
    click('Refresh latest settings');
    await screen.findByText('Latest settings loaded. Review your game before saving.');
    click('Review my game against latest settings');
    click('Save game');
    await saved();
    expect(onSave.mock.calls[1]?.[0]).toEqual([{ ...original, name: 'Fictional acknowledged intent' }, peer]);
    expect(onSave.mock.calls[1]?.[2]).not.toBe(onSave.mock.calls[0]?.[2]);
  });

  it('does not clear a draft when the acknowledgement confirms a different intent', async () => {
    const { onSave, onDirtyChange } = setup(configured);
    onSave.mockImplementationOnce((_games, etag, id) => Promise.resolve(gameResult([peer], etag, id, configured)));
    click(`Edit ${original.name}`);
    click('Save game');
    await screen.findByText(/The response did not confirm these settings/);
    expect(screen.getByLabelText('Game name')).toHaveValue(original.name);
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it('serializes local saves, respects parent busy, and preserves a draft that becomes archived', async () => {
    const { onSave, props, rerender } = setup(configured);
    let finish: ((value: GameWriteResult | null) => void) | undefined;
    onSave.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    click(`Edit ${original.name}`);
    field('Game name', 'Fictional retained draft');
    rerender(<RoundGamesPanel {...props} busy />);
    expect(screen.getByRole('button', { name: 'Save game' })).toBeDisabled();
    expect(screen.getByLabelText('Game name')).toBeDisabled();
    rerender(<RoundGamesPanel {...props} />);
    click('Save game');
    // The label offers no retry while the first request is still in flight, and a second click sends nothing.
    expect(screen.queryByRole('button', { name: 'Retry save' })).not.toBeInTheDocument();
    click('Save game');
    expect(onSave).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Cancel editing' })).toBeDisabled();
    if (!finish) throw new Error('Missing fictional completion.');
    finish(null);
    await screen.findByText(/Save is not confirmed/);
    rerender(<RoundGamesPanel {...props} round={{ ...configured, eventStatus: 'archived' }} />);
    expect(screen.getByLabelText('Game name')).toHaveValue('Fictional retained draft');
    expect(screen.getByLabelText('Game name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Retry save' })).toBeDisabled();
    expect(screen.getByText(/archived\. Game settings are read-only/)).toBeVisible();
    click('Cancel editing');
    expect(screen.queryByRole('button', { name: 'Add game' })).not.toBeInTheDocument();
  });

  it('shows archived results without editing controls and limits configured games without offering removal', () => {
    const { props, rerender } = setup({ ...configured, eventStatus: 'archived' });
    expect(screen.getByRole('button', { name: `Edit ${original.name}` })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add game' })).not.toBeInTheDocument();
    const games = Array.from({ length: 16 }, (_, index) => ({ ...original, id: fictionalId(800 + index) }));
    rerender(<RoundGamesPanel {...props} round={withGameResults(fictionalRoundScores, games, 'fictional-full')} />);
    expect(screen.getByRole('button', { name: 'Add game' })).toBeDisabled();
    expect(screen.getByText('This round has reached the 16-game limit.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /remove|delete/i })).not.toBeInTheDocument();
  });

  it('clears dirty on unmount and does not clear it just because the callback identity changes', () => {
    const { props, rerender, unmount, onDirtyChange } = setup();
    click('Add game');
    const replacement = vi.fn();
    rerender(<RoundGamesPanel {...props} onDirtyChange={replacement} />);
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(replacement).not.toHaveBeenCalled();
    unmount();
    expect(replacement).toHaveBeenLastCalledWith(false);
  });

  it('shows a safe failure for a non-Error rejection without pretending success', async () => {
    const { onSave } = setup();
    onSave.mockRejectedValueOnce('Fictional unexpected rejection');
    click('Add game');
    click('Save game');
    await screen.findByText('Save failed. Your draft is retained; retry to confirm.');
    expect(screen.getByRole('button', { name: 'Retry save' })).toBeEnabled();
  });
});

describe('read-only games list', () => {
  it('lists saved games and their results with an Edit games link instead of changing them in place', () => {
    const round = { ...configured, gameRemoval: true as const };
    const onSave = vi.fn<RoundGamesPanelProps['onSave']>();
    render(<RoundGamesPanel round={round} busy={false} onSave={onSave} onDirtyChange={vi.fn()}
      onRefresh={vi.fn<RoundGamesPanelProps['onRefresh']>()} initialAdd editHref="#fictional-games-step" />);
    expect(screen.getByText(/Fictional original game/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Edit games' })).toHaveAttribute('href', '#fictional-games-step');
    expect(screen.queryByRole('button', { name: 'Add game' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit Fictional original game/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Game settings' })).not.toBeInTheDocument();
  });

  it('offers no Edit games link once the event is archived', () => {
    render(<RoundGamesPanel round={{ ...configured, eventStatus: 'archived' }} busy={false} onSave={vi.fn()}
      onDirtyChange={vi.fn()} onRefresh={vi.fn<RoundGamesPanelProps['onRefresh']>()} editHref="#fictional-games-step" />);
    expect(screen.queryByRole('link', { name: 'Edit games' })).not.toBeInTheDocument();
  });

  it('holds Edit games while score changes would be lost by leaving', () => {
    render(<RoundGamesPanel round={configured} busy={false} onSave={vi.fn()} onDirtyChange={vi.fn()}
      onRefresh={vi.fn<RoundGamesPanelProps['onRefresh']>()} editHref="#fictional-games-step" editBlocked />);
    expect(screen.queryByRole('link', { name: 'Edit games' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit games' })).toBeDisabled();
    expect(screen.getByText('Save or discard score changes before editing games.')).toBeVisible();
  });
});

describe('starting dirty state', () => {
  it('reports a clean list on mount, so a parent that opened games is not left blocked', () => {
    const onDirtyChange = vi.fn();
    render(<RoundGamesPanel round={configured} busy={false} onSave={vi.fn()} onDirtyChange={onDirtyChange}
      onRefresh={vi.fn<RoundGamesPanelProps['onRefresh']>()} />);
    expect(onDirtyChange).toHaveBeenCalledWith(false);
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });

  it('reports an editor opened on mount as dirty', () => {
    const onDirtyChange = vi.fn();
    render(<RoundGamesPanel round={fictionalRoundScores} busy={false} onSave={vi.fn()}
      onDirtyChange={onDirtyChange} onRefresh={vi.fn<RoundGamesPanelProps['onRefresh']>()} initialAdd />);
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it('keeps an editor opened before the mount report runs marked dirty', async () => {
    await expectTapBeforeMountReportStaysDirty(false);
  });

  it('keeps that editor marked dirty under StrictMode, whose extra effect cleanup reports clean', async () => {
    // The app renders in StrictMode (src/main.tsx), which replays mount effects in development.
    await expectTapBeforeMountReportStaysDirty(true);
  });

  async function expectTapBeforeMountReportStaysDirty(strict: boolean) {
    // Outside act, as when games load asynchronously, React draws the panel a task before running its
    // effects, so a fast tap on Add game can land before the mount-time report (seen on CI).
    const root = createRootOutsideAct();
    const onDirtyChange = vi.fn<RoundGamesPanelProps['onDirtyChange']>();
    const tapped = tapAsSoonAsDrawn(root.container, 'Add game');
    const panel = <RoundGamesPanel round={fictionalRoundScores} busy={false} onSave={vi.fn()}
      onDirtyChange={onDirtyChange} onRefresh={vi.fn<RoundGamesPanelProps['onRefresh']>()} />;
    // Testing Library does not own this root, so it is cleaned up here even when an assertion fails.
    try {
      root.render(strict ? <StrictMode>{panel}</StrictMode> : panel);
      const callsBeforeTap = await tapped;
      await nextTask();

      expect(callsBeforeTap).toBe(0);
      expect(onDirtyChange.mock.calls.length).toBeGreaterThan(0);
      expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    } finally {
      root.unmount();
    }

    /** Clicks the named button in the DOM-change callback right after it is drawn, before React's next task. */
    function tapAsSoonAsDrawn(container: HTMLElement, name: string) {
      return new Promise<number>((resolve) => {
        const observer = new MutationObserver(() => {
          const button = within(container).queryByRole('button', { name });
          if (!button) return;
          observer.disconnect();
          const callsBeforeTap = onDirtyChange.mock.calls.length;
          fireEvent.click(button);
          resolve(callsBeforeTap);
        });
        observer.observe(container, { childList: true, subtree: true });
      });
    }
  }
});

/** A React root rendered without act, so effects run on React's own schedule; restores act on unmount. */
function createRootOutsideAct() {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  return {
    container,
    render: (element: ReactElement) => { root.render(element); },
    unmount: () => {
      root.unmount();
      container.remove();
      if (previous === undefined) delete environment.IS_REACT_ACT_ENVIRONMENT;
      else environment.IS_REACT_ACT_ENVIRONMENT = previous;
    },
  };
}

function nextTask() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}
