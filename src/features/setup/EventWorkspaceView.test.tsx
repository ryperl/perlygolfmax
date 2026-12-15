import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupUser, type TestUser } from '../../test/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EventChangedError, SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import { fakeScores } from '../../client/scoring.test-support';
import {
  emptyWorkspace, fakeCatalog, fakeSetup, fictionalEvent, fictionalPlayers, fictionalManifest,
  fictionalProfile, fictionalVersion, fictionalWorkspace, fictionalId, fictionalEntry, fictionalSetup,
} from '../../client/catalog.test-support';
import type { CourseCatalogPage, CourseVersion, IndexObservation, PlayerCatalogPage, PlayerProfile } from '../../domain/catalog';
import type { EventSetupInput, EventWorkspace } from '../../domain/setup';
import { EventWorkspaceView } from './EventWorkspaceView';
import { boardGroupOf, golferOnBoard, placeOnBoard } from './groups-board.test-support';
import type { EarlierEventRoster, EarlierEventSource } from './earlier-events';

/**
 * Every test here renders the whole setup workspace, and since the groups board (PR #48) several flows
 * click through it. On shared CI runners two of them took just over Vitest's 5s default while passing
 * in under 2s locally, so this file gets explicit headroom instead of a per-test limit.
 */
vi.setConfig({ testTimeout: 15_000 });

const oldIndex: IndexObservation = {
  id: fictionalId(301), value: '10.2', effectiveDate: '2026-01-01', source: 'Fictional manual report',
  recordedAt: '2026-01-01T00:00:00Z', recordedBy: { tenantId: fictionalId(201), objectId: fictionalId(202) },
  previousObservationId: null,
};
const latestIndex: IndexObservation = { ...oldIndex, id: fictionalId(302), value: '+1.2', effectiveDate: '2026-02-01', previousObservationId: oldIndex.id };
const capturedWorkspace: EventWorkspace = { ...fictionalWorkspace, rounds: fictionalWorkspace.rounds.map((round) => ({
  ...round, players: round.players.map((player, index) => ({ ...player, handicapIndex: index === 0 ? oldIndex : null })),
})) };
const currentPlayers = fictionalPlayers.map((player, index) => ({ ...player, currentIndex: index === 0 ? latestIndex : null }));
const refreshedWorkspace: EventWorkspace = {
  ...capturedWorkspace, event: { ...fictionalEvent, etag: 'workspace-v2' }, etag: 'workspace-v2',
  rounds: capturedWorkspace.rounds.map((round) => ({ ...round, players: round.players.map((player, index) => ({
    ...player, handicapIndex: index === 0 ? latestIndex : null,
  })) })),
};
function indexRow(name: string) {
  const row = screen.getByRole('heading', { name, level: 4 }).closest('li');
  if (!row) throw new Error('Missing captured-index player row.');
  return within(row);
}

function savedInput(input: EventSetupInput): EventWorkspace {
  return {
    ...fictionalWorkspace, event: { ...fictionalEvent, name: input.name, etag: 'workspace-v2',
      ...(input.startDate ? { startDate: input.startDate } : {}), ...(input.endDate ? { endDate: input.endDate } : {}) },
    etag: 'workspace-v2', location: input.location,
    roster: fictionalWorkspace.roster.filter((player) => input.playerIds.includes(player.playerId)),
    allowPerGolferTees: input.allowPerGolferTees ?? false,
    ...(input.overallCompetition == null ? {} : { overallCompetition: input.overallCompetition }),
    rounds: input.rounds.map((round) => ({
      id: round.id, name: round.name, courseId: round.courseId, courseVersionId: round.courseVersionId,
      ...(round.teeTime ? { teeTime: round.teeTime } : {}),
      ...(round.startDate ? { startDate: round.startDate } : {}),
      teeProfile: fictionalVersion.data.teeProfiles.find((profile) => profile.id === round.teeProfileId) ?? fictionalProfile,
      course: fictionalManifest.course, groups: round.groups,
      playerTees: (round.playerTeeSelections ?? []).map((entry) => ({
        playerId: entry.playerId,
        profile: fictionalVersion.data.teeProfiles.find((profile) => profile.id === entry.teeProfileId) ?? fictionalProfile,
      })),
      players: fictionalPlayers.filter((player) => input.playerIds.includes(player.id))
        .map((player) => ({ playerId: player.id, displayName: player.displayName, handicapIndex: null })),
    })),
  };
}
async function configureRound(user: TestUser, number: number) {
  await user.type(screen.getByLabelText(`Round ${String(number)} name`), `Fictional round ${String(number)}`);
  await user.selectOptions(screen.getByLabelText(`Round ${String(number)} course`), fictionalVersion.courseId);
  expect(screen.getByLabelText(`Round ${String(number)} course version`)).toHaveValue('');
  await user.selectOptions(screen.getByLabelText(`Round ${String(number)} course version`), fictionalVersion.id);
  const tee = screen.getByLabelText(`Round ${String(number)} tee profile`);
  await waitFor(() => { expect(tee).toBeEnabled(); });
  expect(tee).toHaveValue('');
  await user.selectOptions(tee, '905');
  // Each golfer starts their own group, so the saved setup has one group per golfer.
  await user.click(stepButton('Groups'));
  for (const player of fictionalPlayers) await placeOnBoard(user, player.displayName, 'new');
  await user.click(stepButton('Event'));
}

/** Waits for the editable form and opens the collapsed saved-inputs review. */
/**
 * Waits until the organizer's courses and golfers have loaded. The form shows the saved workspace first, with the
 * golfer-dependent controls (roster rows, personal tee choices) missing or disabled until this read finishes.
 */
async function catalogLoaded() {
  await waitFor(() => { expect(screen.queryByText('Loading saved catalog selections...')).toBeNull(); });
}

/**
 * Opens the saved-inputs section once the form is ready. A test that holds the catalog read open on purpose
 * passes `catalog: 'loading'`.
 */
async function openSetupSections(user = setupUser(), catalog: 'loaded' | 'loading' = 'loaded') {
  await screen.findByRole('heading', { name: 'Configure event setup' });
  if (catalog === 'loaded') await catalogLoaded();
  const summary = screen.queryByText('Saved round inputs and handicap review');
  if (summary?.closest('details')?.open === false) await user.click(summary);
}

/** The roster's Add or Remove button for one golfer, or none while the golfer has neither. */
function findGolferToggle(roster: HTMLElement, name: string): HTMLElement | null {
  const remove = within(roster).queryByRole('button', { name: `Remove ${name}`, hidden: true });
  if (remove) return remove;
  return within(roster).queryByRole('button', { name: new RegExp(`^Add ${name},`), hidden: true });
}

/**
 * The Players step button that adds or removes one golfer, once it can be clicked.
 *
 * Until the catalog read finishes, the roster lists saved golfers as unavailable rows that also say
 * "Remove <name>", inside a disabled form. When the catalog arrives React replaces that row, so a button found
 * earlier is no longer on the page. jest-dom calls a detached button enabled, and a click on it does nothing.
 * Waiting here for an enabled button that is still on the page means callers always click the live control.
 */
async function golferToggle(name: string) {
  // Searching only the roster keeps this fast: a role query over the whole setup form, with its hidden steps
  // and rounds, made the longer flows time out on CI. The roster may be hidden while another step shows.
  return waitFor(() => {
    const roster = document.querySelector<HTMLElement>('fieldset.setup-roster');
    if (!roster) throw new Error('The Players roster is not on the page yet.');
    // A cheap check first: role queries are slow, and the form re-renders often while the catalog loads.
    expect(roster).toBeEnabled();
    const toggle = findGolferToggle(roster, name);
    if (!toggle) throw new Error(`The roster has no Add or Remove button for ${name} yet.`);
    expect(toggle).toBeEnabled();
    return toggle;
  });
}

/** Whether the roster still lists the golfer as in the event. */
function golferInEvent(name: string): boolean {
  const roster = document.querySelector<HTMLElement>('fieldset.setup-roster');
  if (!roster) return false;
  return within(roster).queryByRole('button', { name: `Remove ${name}`, hidden: true }) !== null;
}

/** Any add or remove control for the fictional golfers, to check the catalog-dependent list is absent. */
function golferControls() {
  return screen.queryAllByRole('button', { name: /^(Add|Remove) Fictional Player/, hidden: true });
}

/** The progress-row button for one setup step, such as "2. Players". */
function stepButton(label: 'Event' | 'Players' | 'Groups' | 'Games') {
  return screen.getByRole('button', { name: new RegExp(`^\\d\\. ${label}`) });
}

describe('players step shortcuts', () => {
  /** An empty event on the Players step, with the organizer's four fictional golfers to choose from. */
  async function openPlayersStep(earlierEvents?: EarlierEventSource, onSessionExpired = vi.fn()) {
    const catalog = fakeCatalog();
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={fakeSetup()} catalog={catalog}
      earlierEvents={earlierEvents} onSessionExpired={onSessionExpired} />);
    await screen.findByText('No saved rounds.');
    await user.click(stepButton('Players'));
    await screen.findByRole('button', { name: /^Add Fictional Player 1,/ });
    return { catalog, user, onSessionExpired };
  }

  /** The organizer's one earlier event, Fictional Spring, whose golfers and groups come from `load`. */
  function springSource(load: () => Promise<EarlierEventRoster>): EarlierEventSource {
    const spring = { ...fictionalEvent, id: fictionalId(51), name: 'Fictional Spring' };
    return { list: () => Promise.resolve([spring]), load };
  }

  function springRoster(playerIds: readonly string[]): EarlierEventRoster {
    return { name: 'Fictional Spring', playerIds, roundGroups: [] };
  }

  /** Opens the picker and picks Fictional Spring. */
  async function copyFromSpring(user: TestUser) {
    await user.click(screen.getByRole('button', { name: 'Copy from an earlier event' }));
    await user.click(await screen.findByRole('button', { name: /^Fictional Spring/ }));
  }

  /** A request the test finishes by hand, to make edits while it is still waiting. */
  function deferred<T>() {
    let resolve: (value: T) => void = () => undefined;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
  }

  it('creates a new golfer in place and puts them straight into the event', async () => {
    const { catalog, user } = await openPlayersStep();
    const newcomer = { id: fictionalId(90), displayName: 'Fictional Newcomer', currentIndex: null, etag: 'player-v1',
      createdAt: '2026-01-01T00:00:00Z' };
    vi.mocked(catalog.createPlayer).mockResolvedValue(newcomer);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    expect(await screen.findByRole('button', { name: 'Remove Fictional Newcomer' })).toBeVisible();
    expect(screen.getByText('In this event · 1')).toBeVisible();
  });

  it('adds an earlier event\'s golfers who are still saved, keeping anyone already chosen', async () => {
    const loadPlayerIds = vi.fn().mockResolvedValue(springRoster([fictionalId(1), fictionalId(2), fictionalId(99)]));
    const { user } = await openPlayersStep(springSource(loadPlayerIds));
    await user.click(screen.getByRole('button', { name: /^Add Fictional Player 2,/ }));
    await copyFromSpring(user);
    expect(await screen.findByText(
      'Added 1 golfer from Fictional Spring. 1 golfer from that event is archived or no longer in your golfers.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remove Fictional Player 1' })).toBeVisible();
    expect(screen.getByText('In this event · 2')).toBeVisible();
    expect(loadPlayerIds).toHaveBeenCalledOnce();
  });

  it('keeps golfers added while the earlier roster loads, and holds Save until it finishes', async () => {
    const read = deferred<EarlierEventRoster>();
    const { user } = await openPlayersStep(springSource(() => read.promise));
    await copyFromSpring(user);
    await user.click(screen.getByRole('button', { name: /^Add Fictional Player 3,/ }));
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh workspace' })).toBeDisabled();
    read.resolve(springRoster([fictionalId(1)]));
    expect(await screen.findByText('Added 1 golfer from Fictional Spring.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remove Fictional Player 3' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remove Fictional Player 1' })).toBeVisible();
    // Busy is reported from an effect, so Refresh comes back one render after the message.
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Refresh workspace' })).toBeEnabled(); });
  });

  it('holds the captured-HI refresh while a shortcut is still reading', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const read = deferred<EarlierEventRoster>();
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      earlierEvents={springSource(() => read.promise)} />);
    await screen.findByLabelText('Round 1 name');
    await catalogLoaded();
    const refresh = () => screen.getByRole('button', { name: /^Refresh captured setup HI/, hidden: true });
    const confirm = () => refresh().closest('fieldset');
    expect(confirm()).toBeEnabled();
    await user.click(stepButton('Players'));
    await copyFromSpring(user);
    expect(confirm()).toBeDisabled();
    read.resolve(springRoster([]));
    await waitFor(() => { expect(confirm()).toBeEnabled(); });
  });

  it('keeps golfers added while a new golfer is being created', async () => {
    const { catalog, user } = await openPlayersStep();
    const create = deferred<PlayerProfile>();
    vi.mocked(catalog.createPlayer).mockReturnValue(create.promise);
    await user.click(screen.getByRole('button', { name: '+ New golfer' }));
    await user.type(screen.getByLabelText('Name'), 'Fictional Newcomer');
    await user.click(screen.getByRole('button', { name: 'Add golfer' }));
    await user.click(screen.getByRole('button', { name: /^Add Fictional Player 2,/ }));
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    create.resolve({ id: fictionalId(90), displayName: 'Fictional Newcomer', currentIndex: null, etag: 'player-v1',
      createdAt: '2026-01-01T00:00:00Z' });
    expect(await screen.findByRole('button', { name: 'Remove Fictional Newcomer' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remove Fictional Player 2' })).toBeVisible();
  });

  it('clears the private workspace and reports an expired session from a shortcut', async () => {
    const { user, onSessionExpired } = await openPlayersStep(springSource(
      () => Promise.reject(new SessionExpiredError('Your session expired. Sign in again.'))));
    await copyFromSpring(user);
    await waitFor(() => { expect(onSessionExpired).toHaveBeenCalledWith('Your session expired. Sign in again.'); });
    expect(screen.queryByRole('group', { name: /Saved player roster/ })).not.toBeInTheDocument();
  });

  it('does not claim everyone is already here when every golfer from that event is archived', async () => {
    const { user } = await openPlayersStep(springSource(
      () => Promise.resolve(springRoster([fictionalId(98), fictionalId(99)]))));
    await copyFromSpring(user);
    expect(await screen.findByText('No golfers added from Fictional Spring. '
      + '2 golfers from that event are archived or no longer in your golfers.')).toBeVisible();
  });

  it('says so when the earlier event had no golfers', async () => {
    const { user } = await openPlayersStep(springSource(() => Promise.resolve(springRoster([]))));
    await copyFromSpring(user);
    expect(await screen.findByText('Fictional Spring has no golfers to copy.')).toBeVisible();
  });

  it('says so when there is no earlier event', async () => {
    const { user } = await openPlayersStep({ list: () => Promise.resolve([fictionalEvent]), load: vi.fn() });
    await user.click(screen.getByRole('button', { name: 'Copy from an earlier event' }));
    expect(await screen.findByText('No earlier event of yours to copy golfers from.')).toBeVisible();
  });

  it('offers no copy from an earlier event when the app gives no way to read past events', async () => {
    await openPlayersStep();
    expect(screen.queryByRole('button', { name: 'Copy from an earlier event' })).not.toBeInTheDocument();
  });

  it('copies an earlier event\'s foursomes into an empty round, leaving it to Save to keep them', async () => {
    const setup = fakeSetup();
    // A saved round with no groups and nobody on the roster yet.
    vi.mocked(setup.load).mockResolvedValue({ ...fictionalWorkspace, roster: [],
      rounds: fictionalWorkspace.rounds.map((round) => ({ ...round, groups: [], players: [] })) });
    const springGroups = [
      { number: 1, playerIds: [fictionalId(1), fictionalId(2)] },
      { number: 2, playerIds: [fictionalId(3)] },
    ];
    const spring: EarlierEventRoster = {
      name: 'Fictional Spring', playerIds: fictionalPlayers.map((player) => player.id), roundGroups: [springGroups],
    };
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      earlierEvents={springSource(() => Promise.resolve(spring))} />);
    await screen.findByLabelText('Round 1 name');
    await catalogLoaded();
    await user.click(stepButton('Players'));
    await user.click(screen.getByRole('button', { name: 'Copy from an earlier event' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Also copy foursomes' }));
    await user.click(screen.getByRole('button', { name: /^Fictional Spring/ }));
    expect(await screen.findByText('Added 4 golfers from Fictional Spring. Copied foursomes into round 1.'))
      .toBeVisible();
    await user.click(stepButton('Groups'));
    expect(boardGroupOf('Fictional Player 1')).toBe('Group 1');
    expect(boardGroupOf('Fictional Player 3')).toBe('Group 2');
    expect(boardGroupOf('Fictional Player 4')).toBe('none');
    expect(setup.save).not.toHaveBeenCalled();
  });
});

describe('setup steps', () => {
  it('opens on the Event step and walks to Players, Groups and Games with Next, keeping the draft', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    const name = await screen.findByLabelText('Round 1 name');
    await waitFor(() => { expect(name).toBeEnabled(); });
    expect(stepButton('Event')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByLabelText('Workspace name')).toBeVisible();
    expect(screen.queryByRole('group', { name: /Saved player roster/ })).not.toBeInTheDocument();
    await user.clear(name);
    await user.type(name, 'Fictional stepped round');

    await user.click(screen.getByRole('button', { name: 'Next: Players' }));
    expect(stepButton('Players')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('heading', { name: /^Players \(/ })).toHaveFocus();
    expect(screen.getByRole('group', { name: /Saved player roster/ })).toBeVisible();
    expect(screen.getByLabelText('Round 1 name')).not.toBeVisible();
    expect(screen.getByLabelText('Selected round')).not.toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Next: Groups' }));
    expect(stepButton('Groups')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('heading', { name: 'Playing groups' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Fictional Player 1' })).toBeVisible();
    expect(screen.getByLabelText('Selected round')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Add Round' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next: Games' }));
    expect(stepButton('Games')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('heading', { name: 'Games' })).toHaveFocus();
    expect(screen.getByLabelText('Selected round')).toBeVisible();
    expect(screen.getByText(/Setup can be saved without them/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Next:/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeVisible();

    await user.click(stepButton('Event'));
    expect(screen.getByLabelText('Round 1 name')).toHaveValue('Fictional stepped round');
    expect(screen.getByText(/^Unsaved changes\./)).toBeVisible();
  });

  it('summarizes each step from the draft and counts golfers still needing a group', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeEnabled(); });
    expect(stepButton('Players')).toHaveTextContent(`${String(fictionalWorkspace.roster.length)} selected`);
    await user.click(stepButton('Groups'));
    await placeOnBoard(user, 'Fictional Player 1', 'none');
    expect(stepButton('Groups')).toHaveTextContent('1 need a group');
  });

  it('keeps the steps out of read-only workspaces, which show every saved section', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog={false} setup={setup} catalog={fakeCatalog()} />);
    await screen.findByText(/Read-only event projection/);
    expect(screen.queryByRole('navigation', { name: 'Setup steps' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Selected round')).toBeVisible();
  });

  it('reads a round\'s games only once the Games step is shown, then saves a game and rereads setup', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const scores = fakeScores();
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      scores={scores} />);
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeEnabled(); });
    expect(scores.load).not.toHaveBeenCalled();

    await user.click(stepButton('Games'));
    await user.click(await screen.findByRole('button', { name: 'Add game' }));
    expect(scores.load).toHaveBeenCalledOnce();
    await user.click(within(screen.getByRole('form', { name: 'Game settings' })).getByRole('button', { name: 'Save game' }));
    expect(await screen.findByText('Game settings saved.')).toBeVisible();
    expect(scores.saveGames).toHaveBeenCalledOnce();
    // The game save changed the event revision, so setup is read again before its next save.
    await waitFor(() => { expect(setup.load).toHaveBeenCalledTimes(2); });
    expect(setup.save).not.toHaveBeenCalled();
    expect(screen.getByText(/^Matches saved setup\./)).toBeVisible();
  });

  it('asks for a setup save before games change while the draft has unsaved edits', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      scores={fakeScores()} />);
    const name = await screen.findByLabelText('Round 1 name');
    await waitFor(() => { expect(name).toBeEnabled(); });
    await user.type(name, ' edited');
    await user.click(stepButton('Games'));
    expect(await screen.findByText(/Save the event setup before changing games/)).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Add game' })).toBeDisabled();
  });

  it('explains that a new round needs a setup save before it can have games', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const scores = fakeScores();
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      scores={scores} />);
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeEnabled(); });
    await user.click(screen.getByRole('button', { name: 'Add Round' }));
    await user.click(stepButton('Games'));
    expect(screen.getByText('Save the event setup to add games to this round.')).toBeVisible();
    expect(scores.load).not.toHaveBeenCalled();
  });

  it('opens on the Games step for the round an Edit games link names', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const roundId = fictionalWorkspace.rounds[0]?.id;
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      scores={fakeScores()} initialStep="games" initialRoundId={roundId} />);
    expect(await screen.findByRole('button', { name: 'Add game' })).toBeVisible();
    expect(stepButton('Games')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByLabelText('Selected round')).toHaveValue(roundId);
  });

  it('holds setup save and refresh while a game editor is open, so the game draft is never dropped', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      scores={fakeScores()} />);
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeEnabled(); });
    await user.click(stepButton('Games'));
    await user.click(await screen.findByRole('button', { name: 'Add game' }));
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh workspace' })).toBeDisabled();
    expect(screen.getByText('Save or cancel the open game before saving setup.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Cancel editing' }));
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Refresh workspace' })).toBeEnabled();
  });

  it('reads the shown round\'s games again on Refresh workspace, even when only a game changed', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const scores = fakeScores();
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      scores={scores} />);
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeEnabled(); });
    await user.click(stepButton('Games'));
    await screen.findByRole('button', { name: 'Add game' });
    expect(scores.load).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: 'Refresh workspace' }));
    await waitFor(() => { expect(scores.load).toHaveBeenCalledTimes(2); });
  });

  it('leaves setup when the session ends during a game save', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const scores = fakeScores();
    vi.mocked(scores.saveGames).mockRejectedValue(new SessionExpiredError('Fictional session ended.'));
    const onSessionExpired = vi.fn();
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      scores={scores} onSessionExpired={onSessionExpired} />);
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeEnabled(); });
    await user.click(stepButton('Games'));
    await user.click(await screen.findByRole('button', { name: 'Add game' }));
    await user.click(within(screen.getByRole('form', { name: 'Game settings' })).getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(onSessionExpired).toHaveBeenCalledWith('Fictional session ended.'); });
    expect(screen.queryByRole('button', { name: 'Save event workspace' })).not.toBeInTheDocument();
  });

  it('asks for review when setup changed elsewhere while a game saved under local edits', async () => {
    const setup = fakeSetup();
    // Another organizer moved the event while this game was saving.
    const elsewhere: EventWorkspace = { ...fictionalWorkspace, etag: 'fictional-elsewhere-v2', location: 'Fictional elsewhere' };
    vi.mocked(setup.load).mockResolvedValueOnce(fictionalWorkspace).mockResolvedValue(elsewhere);
    const scores = fakeScores();
    const saveGames = scores.saveGames;
    let release = () => { /* set below */ };
    vi.mocked(scores.saveGames).mockImplementationOnce((...args) => new Promise((resolve) => {
      release = () => { resolve(saveGames(...args)); };
    }));
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()}
      scores={scores} />);
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeEnabled(); });
    await user.click(stepButton('Games'));
    await user.click(await screen.findByRole('button', { name: 'Add game' }));
    await user.click(within(screen.getByRole('form', { name: 'Game settings' })).getByRole('button', { name: 'Save game' }));
    await user.click(stepButton('Event'));
    await user.type(screen.getByLabelText('Workspace name'), ' renamed');
    await act(async () => { release(); await Promise.resolve(); });

    expect(await screen.findByText(/Setup was also changed somewhere else/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    expect(screen.getByLabelText('Workspace name')).toHaveValue(`${fictionalWorkspace.event.name} renamed`);
  });

  it('keeps setup saveable without games when this connection has no game client', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeEnabled(); });
    await user.click(stepButton('Games'));
    expect(screen.getByText(/Games are unavailable in this connection/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeEnabled();
  });
});

describe('saved event workspace', () => {
  it('saves event start/end together and blocks a reversed date range', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    vi.mocked(setup.save).mockImplementation((_id, _etag, input) => Promise.resolve(savedInput(input)));
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    await openSetupSections();
    fireEvent.change(screen.getByLabelText('Event start date (optional)'), { target: { value: '2026-11-06' } });
    fireEvent.change(screen.getByLabelText('Event end date (optional)'), { target: { value: '2026-11-05' } });
    expect(screen.getByText('Event end date cannot be before the start date.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Event end date (optional)'), { target: { value: '2026-11-10' } });
    const save = screen.getByRole('button', { name: 'Save event workspace' });
    await waitFor(() => { expect(save).toBeEnabled(); });
    await userEvent.click(save);
    await screen.findByText(/Event workspace saved/);
    expect(vi.mocked(setup.save).mock.calls[0]?.[2]).toMatchObject({ startDate: '2026-11-06', endDate: '2026-11-10' });
  });
  it('retains date-only whole-event drafts when a refreshed round becomes scored and acknowledges saved dates', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValueOnce(fictionalWorkspace).mockResolvedValue({
      ...fictionalWorkspace, rounds: fictionalWorkspace.rounds.map((round) => ({ ...round, scoringStarted: true })),
    });
    vi.mocked(setup.save).mockImplementation((_event, _etag, input) => Promise.resolve(savedInput(input)));
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    await openSetupSections();
    const date = screen.getByLabelText('Round 1 date');
    const eventDate = screen.getByLabelText('Event start date (optional)');
    fireEvent.change(date, { target: { value: '2026-11-07' } });
    fireEvent.change(eventDate, { target: { value: '2024-02-29' } });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh workspace' }));
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeDisabled(); });
    // Refresh reads the catalog again, and the whole form stays disabled until that read finishes.
    await catalogLoaded();
    expect(date).toHaveValue('2026-11-07');
    expect(date).toBeEnabled();
    expect(eventDate).toHaveValue('2024-02-29');
    expect(eventDate).toBeEnabled();
    expect(screen.queryByText('Superseded local setup edits')).not.toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save event workspace' });
    await waitFor(() => { expect(save).toBeEnabled(); });
    await userEvent.click(save);
    await screen.findByText(/Event workspace saved/);
    expect(vi.mocked(setup.save).mock.calls[0]?.[2]).toMatchObject({ startDate: '2024-02-29', rounds: [{ startDate: '2026-11-07' }] });
    expect(screen.getByText('February 29, 2024')).toHaveAttribute('datetime', '2024-02-29');
  });
  it('sorts the saved round selector by dates while preserving round numbers, IDs and the selected round', async () => {
    const setup = fakeSetup();
    const first = fictionalWorkspace.rounds[0];
    if (!first) throw new Error('Missing fictional round.');
    vi.mocked(setup.load).mockResolvedValue({ ...fictionalWorkspace, rounds: [
      { ...first, startDate: '2026-11-08' },
      { ...first, id: fictionalId(72), name: 'Fictional earlier', startDate: '2026-11-07' },
      { ...first, id: fictionalId(73), name: 'Fictional same date', startDate: '2026-11-08' },
      { ...first, id: fictionalId(74), name: 'Fictional undated' },
    ] });
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    const selector = await screen.findByLabelText('Selected round');
    expect(within(selector).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Round 2: Fictional earlier — Saved', `Round 1: ${first.name} — Saved`,
      'Round 3: Fictional same date — Saved', 'Round 4: Fictional undated — Saved',
    ]);
    expect(selector).toHaveValue(first.id);
  });
  it('retains a tee-time-only draft when a refresh reports that the round has started scoring', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValueOnce(fictionalWorkspace).mockResolvedValue({
      ...fictionalWorkspace, rounds: fictionalWorkspace.rounds.map((round) => ({ ...round, scoringStarted: true })),
    });
    vi.mocked(setup.save).mockImplementation((_event, _etag, input) => Promise.resolve(savedInput(input)));
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    await openSetupSections();
    const time = screen.getByLabelText('Round 1 tee time');
    fireEvent.change(time, { target: { value: '08:30' } });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh workspace' }));
    await waitFor(() => { expect(screen.getByLabelText('Round 1 name')).toBeDisabled(); });
    // Refresh reads the catalog again, and the whole form stays disabled until that read finishes.
    await catalogLoaded();
    expect(time).toHaveValue('08:30');
    expect(time).toBeEnabled();
    const save = screen.getByRole('button', { name: 'Save event workspace' });
    await waitFor(() => { expect(save).toBeEnabled(); });
    await userEvent.click(save);
    await screen.findByText(/Event workspace saved/);
    expect(vi.mocked(setup.save).mock.calls[0]?.[2].rounds[0]?.teeTime).toBe('08:30');
  });
  it.each([1, 2, 3])('saves a complete %i-player workspace while still blocking an empty roster', async (count) => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    vi.mocked(setup.save).mockImplementation((_event, _etag, input) => Promise.resolve(savedInput(input)));
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    const user = setupUser();
    await openSetupSections(user);
    for (const player of fictionalPlayers.slice(count)) {
      await user.click(await golferToggle(player.displayName));
      expect(golferInEvent(player.displayName)).toBe(false);
    }
    const save = screen.getByRole('button', { name: 'Save event workspace' });
    await waitFor(() => { expect(save).toBeEnabled(); });
    await user.click(save);
    await screen.findByText(/Event workspace saved/);
    const submitted = vi.mocked(setup.save).mock.calls[0]?.[2];
    expect(submitted?.playerIds).toEqual(fictionalPlayers.slice(0, count).map((player) => player.id));
    expect(submitted?.rounds[0]?.groups[0]?.playerIds).toEqual(submitted?.playerIds);
    for (const player of fictionalPlayers.slice(0, count)) {
      await user.click(await golferToggle(player.displayName));
    }
    expect(screen.getByText('Choose at least one player.')).toBeVisible();
    expect(save).toBeDisabled();
    expect(setup.save).toHaveBeenCalledOnce();
  });
  it('retains accumulated course and player pages across quota waits and retries only the throttled page', async () => {
    vi.useFakeTimers();
    const catalog = fakeCatalog();
    const otherCourse = { ...fictionalEntry, id: 'ghin:902:904', name: 'Fictional later course' };
    vi.mocked(catalog.courses).mockResolvedValueOnce({ courses: [fictionalEntry], continuationToken: 'course-next' })
      .mockRejectedValueOnce(new PrivateRequestError(429, 'Course quota reached.', 2))
      .mockResolvedValueOnce({ courses: [otherCourse] });
    vi.mocked(catalog.players).mockResolvedValueOnce({ players: fictionalPlayers.slice(0, 2), continuationToken: 'player-next' })
      .mockRejectedValueOnce(new PrivateRequestError(429, 'Player quota reached.', 3))
      .mockResolvedValueOnce({ players: fictionalPlayers.slice(2) });
    const view = render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={fakeSetup()} catalog={catalog} />);
    try {
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(catalog.courses).toHaveBeenCalledTimes(2);
      expect(catalog.players).not.toHaveBeenCalled();
      expect(screen.getByText('Loading saved catalog selections...')).toBeVisible();
      expect(screen.getByLabelText('Workspace name')).toBeDisabled();
      expect(golferControls()).toHaveLength(0);
      await act(async () => { await vi.advanceTimersByTimeAsync(1999); });
      expect(catalog.courses).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(vi.mocked(catalog.courses).mock.calls.map((call) => call[1])).toEqual([undefined, 'course-next', 'course-next']);
      expect(vi.mocked(catalog.players).mock.calls.map((call) => call[1])).toEqual([undefined, 'player-next']);
      expect(screen.getByLabelText('Workspace name')).toBeDisabled();
      expect(golferControls()).toHaveLength(0);
      await act(async () => { await vi.advanceTimersByTimeAsync(2999); });
      expect(catalog.players).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(vi.mocked(catalog.players).mock.calls.map((call) => call[1])).toEqual([undefined, 'player-next', 'player-next']);
      expect(catalog.courses).toHaveBeenCalledTimes(3);
      expect(screen.getByLabelText('Workspace name')).toBeEnabled();
      act(() => { stepButton('Players').click(); });
      for (const player of fictionalPlayers) {
        expect(screen.getByRole('button', { name: new RegExp(`^(Add|Remove) ${player.displayName}`) })).toBeVisible();
      }
      act(() => { stepButton('Event').click(); });
      act(() => { screen.getByRole('button', { name: 'Add Round' }).click(); });
      const courses = screen.getByLabelText('Round 1 course');
      expect(within(courses).getByRole('option', { name: /Fictional Meadows/ })).toBeVisible();
      expect(within(courses).getByRole('option', { name: /Fictional later course/ })).toBeVisible();
      expect(screen.queryByText('Loading saved catalog selections...')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally { view.unmount(); vi.useRealTimers(); }
  });

  it.each(['courses', 'players'] as const)('cancels a quota wait between %s pages without retrying or publishing partial selections', async (kind) => {
    vi.useFakeTimers();
    const scheduled = vi.spyOn(globalThis, 'setTimeout');
    const cancelled = vi.spyOn(globalThis, 'clearTimeout');
    const catalog = fakeCatalog();
    if (kind === 'courses') {
      vi.mocked(catalog.courses).mockResolvedValueOnce({ courses: [fictionalEntry], continuationToken: 'course-next' })
        .mockRejectedValue(new PrivateRequestError(429, 'Course quota reached.', 2));
    } else {
      vi.mocked(catalog.players).mockResolvedValueOnce({ players: fictionalPlayers.slice(0, 2), continuationToken: 'player-next' })
        .mockRejectedValue(new PrivateRequestError(429, 'Player quota reached.', 2));
    }
    const view = render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={fakeSetup()} catalog={catalog} />);
    try {
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(catalog[kind]).toHaveBeenCalledTimes(2);
      const signal = vi.mocked(catalog[kind]).mock.calls[1]?.[0];
      expect(signal?.aborted).toBe(false);
      expect(screen.getByLabelText('Workspace name')).toBeDisabled();
      expect(golferControls()).toHaveLength(0);
      const waitIndex = scheduled.mock.calls.findIndex((call) => call[1] === 2000);
      expect(waitIndex).toBeGreaterThanOrEqual(0);
      const waitTimer = scheduled.mock.results[waitIndex];
      if (!waitTimer || waitTimer.type !== 'return') throw new Error('Missing catalog quota wait timer.');
      view.unmount();
      expect(signal?.aborted).toBe(true);
      expect(cancelled).toHaveBeenCalledWith(waitTimer.value);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(catalog[kind]).toHaveBeenCalledTimes(2);
    } finally { view.unmount(); scheduled.mockRestore(); cancelled.mockRestore(); vi.useRealTimers(); }
  });

  it('keeps ordinary page errors explicit instead of publishing accumulated partial catalogues or retrying them automatically', async () => {
    const catalog = fakeCatalog();
    vi.mocked(catalog.players).mockResolvedValueOnce({ players: fictionalPlayers.slice(0, 2), continuationToken: 'player-next' })
      .mockRejectedValueOnce(new PrivateRequestError(503, 'Later player page unavailable.', 3));
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={fakeSetup()} catalog={catalog} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Later player page unavailable.');
    expect(vi.mocked(catalog.players).mock.calls.map((call) => call[1])).toEqual([undefined, 'player-next']);
    expect(screen.getByLabelText('Workspace name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Retry catalog selections' })).toBeEnabled();
    expect(golferControls()).toHaveLength(0);
  });

  it('saves explicit personal-tee permission and all round selections across round switches and a conflict refresh', async () => {
    const first = fictionalWorkspace.rounds[0];
    if (!first) throw new Error('Missing fictional round.');
    const second = { ...first, id: fictionalId(71), name: 'Fictional later round' };
    const workspace: EventWorkspace = { ...fictionalWorkspace, rounds: [first, second] };
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(workspace);
    vi.mocked(setup.save).mockRejectedValueOnce(new EventChangedError('Refresh and review personal tees.'))
      .mockImplementation((_id, _etag, input) => Promise.resolve(savedInput(input)));
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    await openSetupSections(user);
    await waitFor(() => { expect(screen.getByLabelText('Allow organizer-assigned personal tees')).toBeEnabled(); });
    expect(screen.queryByLabelText('Fictional Player 1 — round 1 tee')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Allow organizer-assigned personal tees'));
    await user.selectOptions(screen.getByLabelText('Fictional Player 1 — round 1 tee'), '905');
    await user.selectOptions(screen.getByLabelText('Selected round'), second.id);
    await user.selectOptions(screen.getByLabelText('Fictional Player 2 — round 2 tee'), '905');
    await user.selectOptions(screen.getByLabelText('Selected round'), first.id);
    expect(screen.getByLabelText('Fictional Player 1 — round 1 tee')).toHaveValue('905');
    await user.click(screen.getByRole('button', { name: 'Save event workspace' }));
    await screen.findByText('Refresh and review personal tees.');
    await user.click(screen.getByRole('button', { name: 'Refresh workspace' }));
    await screen.findByText(/Workspace refreshed/);
    expect(screen.getByLabelText('Allow organizer-assigned personal tees')).toBeChecked();
    expect(screen.getByLabelText('Fictional Player 1 — round 1 tee')).toHaveValue('905');
    await user.click(screen.getByRole('button', { name: 'Save event workspace' }));
    await screen.findByText(/Event workspace saved/);
    const input = vi.mocked(setup.save).mock.calls[1]?.[2];
    expect(input?.allowPerGolferTees).toBe(true);
    expect(input?.rounds[0]?.playerTeeSelections).toEqual([{ playerId: fictionalId(1), teeProfileId: 905 }]);
    expect(input?.rounds[1]?.playerTeeSelections).toEqual([{ playerId: fictionalId(2), teeProfileId: 905 }]);
    expect(screen.getByRole('list', { name: `${first.name} assigned tees` })).toHaveTextContent('Fictional Player 1: Fictional Teal / Fictional B · personal tee');
    await user.click(screen.getByLabelText('Allow organizer-assigned personal tees'));
    await user.click(screen.getByRole('button', { name: 'Save event workspace' }));
    await waitFor(() => { expect(setup.save).toHaveBeenCalledTimes(3); });
    expect(vi.mocked(setup.save).mock.calls[2]?.[2]).toMatchObject({
      allowPerGolferTees: false, rounds: [{ playerTeeSelections: [] }, { playerTeeSelections: [] }],
    });
  });

  it('prevents disabling captured personal tees after scoring, while unscored round choices remain editable', async () => {
    const first = fictionalWorkspace.rounds[0];
    if (!first) throw new Error('Missing fictional round.');
    const workspace: EventWorkspace = { ...fictionalWorkspace, allowPerGolferTees: true, rounds: [
      { ...first, scoringStarted: true, playerTees: [{ playerId: fictionalId(1), profile: fictionalVersion.data.teeProfiles[1] ?? fictionalProfile }] },
      { ...first, id: fictionalId(71), name: 'Fictional unscored round' },
    ] };
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(workspace);
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    const user = setupUser();
    await openSetupSections(user);
    const flag = screen.getByLabelText('Allow organizer-assigned personal tees');
    expect(flag).toBeChecked();
    expect(flag).toBeDisabled();
    expect(screen.getByText(/Personal tees cannot be disabled/)).toBeVisible();
    expect(screen.getByLabelText('Fictional Player 1 — round 1 tee')).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Selected round'), fictionalId(71));
    expect(screen.getByLabelText('Fictional Player 1 — round 2 tee')).toBeEnabled();
    await user.selectOptions(screen.getByLabelText('Fictional Player 1 — round 2 tee'), '905');
    expect(screen.getByLabelText('Fictional Player 1 — round 2 tee')).toHaveValue('905');
  });

  it.each([401, 403, 404])('clears private setup after a course-version option read denies access with %i', async (status) => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const catalog = fakeCatalog();
    vi.mocked(catalog.version).mockRejectedValue(new PrivateRequestError(status, 'Protected course version unavailable'));
    const expired = vi.fn();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} onSessionExpired={expired} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Protected course version unavailable');
    expect(screen.queryByLabelText('Round 1 name')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Workspace name')).not.toBeInTheDocument();
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  });
  it.each([401, 403, 404])('clears private setup after the player catalog denies access with %i', async (status) => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const catalog = fakeCatalog();
    vi.mocked(catalog.players).mockRejectedValue(new PrivateRequestError(status, 'Protected golfers unavailable'));
    const expired = vi.fn();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} onSessionExpired={expired} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Protected golfers unavailable');
    expect(screen.queryByLabelText('Workspace name')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Round 1 name')).not.toBeInTheDocument();
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  });
  it('hides the entire previous setup and aborts option reads on source changes, including A→B→A', async () => {
    const setup = fakeSetup();
    const workspace: EventWorkspace = { ...fictionalWorkspace,
      overallCompetition: { kind: 'stableford', credit: 'team', roundGames: [] } };
    let finish: ((value: EventWorkspace) => void) | undefined;
    const pending = new Promise<EventWorkspace>((resolve) => { finish = resolve; });
    vi.mocked(setup.load).mockResolvedValueOnce(workspace).mockReturnValueOnce(pending).mockReturnValueOnce(pending);
    const scores = fakeScores();
    vi.mocked(scores.load).mockImplementation(() => new Promise(() => undefined));
    const props = { eventId: fictionalEvent.id, canManageCatalog: true, setup, catalog: fakeCatalog(), scores };
    const view = render(<EventWorkspaceView {...props} />);
    await screen.findByRole('checkbox', { name: 'Enable overall leaderboard' });
    await waitFor(() => { expect(scores.load).toHaveBeenCalledWith(fictionalEvent.id, fictionalId(70), expect.any(AbortSignal)); });
    const signal = vi.mocked(scores.load).mock.calls[0]?.[2];
    if (!signal) throw new Error('The fictional game-options request did not start.');
    view.rerender(<EventWorkspaceView {...props} eventId={fictionalId(51)} />);
    expect(screen.queryByRole('checkbox', { name: 'Enable overall leaderboard' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Round 1 name')).not.toBeInTheDocument();
    expect(signal.aborted).toBe(true);
    view.rerender(<EventWorkspaceView {...props} />);
    expect(screen.queryByRole('checkbox', { name: 'Enable overall leaderboard' })).not.toBeInTheDocument();
    await act(async () => { finish?.(workspace); await pending; });
    expect(screen.getByRole('checkbox', { name: 'Enable overall leaderboard' })).toBeVisible();
    expect(scores.load).toHaveBeenCalledTimes(2);
  });
  it('saves enabled competition and explicit disable independently of scored roster/round locks', async () => {
    const setup = fakeSetup();
    const scored: EventWorkspace = { ...fictionalWorkspace, rounds: fictionalWorkspace.rounds.map((round) => ({ ...round, scoringStarted: true })) };
    vi.mocked(setup.load).mockResolvedValue(scored);
    vi.mocked(setup.save).mockImplementation((_id, _etag, input) => Promise.resolve({ ...savedInput(input), rounds: scored.rounds }));
    const scores = fakeScores();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} scores={scores} />);
    const user = setupUser();
    const enable = await screen.findByRole('checkbox', { name: 'Enable overall leaderboard' });
    await user.click(enable);
    await user.selectOptions(screen.getByLabelText('Competition'), 'stroke-play');
    await user.selectOptions(screen.getByLabelText('Stroke basis'), 'net');
    const save = screen.getByRole('button', { name: 'Save event workspace' });
    await waitFor(() => { expect(save).toBeEnabled(); });
    await user.click(save);
    await screen.findByText(/Event workspace saved/);
    expect(setup.save).toHaveBeenLastCalledWith(fictionalEvent.id, scored.etag, {
      ...fictionalSetup, allowPerGolferTees: false,
      rounds: fictionalSetup.rounds.map((round) => ({ ...round, playerTeeSelections: [] })),
      overallCompetition: { kind: 'stroke-play', basis: 'net', handicapAllowancePercent: 95 },
    }, expect.any(AbortSignal));
    expect(screen.getByLabelText('Round 1 name')).toBeDisabled();
    await user.click(enable);
    await user.click(save);
    await waitFor(() => { expect(setup.save).toHaveBeenCalledTimes(2); });
    expect(vi.mocked(setup.save).mock.calls[1]?.[2].overallCompetition).toBeNull();
    expect(screen.getByLabelText('Round 1 name')).toBeDisabled();
  });
  it('retains the saved configuration and a changed allowance across conflict review/refresh without unlocking scored inputs', async () => {
    const setup = fakeSetup();
    const workspace: EventWorkspace = { ...fictionalWorkspace,
      overallCompetition: { kind: 'stroke-play', basis: 'net', handicapAllowancePercent: 90 },
      rounds: fictionalWorkspace.rounds.map((round) => ({ ...round, scoringStarted: true })),
    };
    vi.mocked(setup.load).mockResolvedValue(workspace);
    vi.mocked(setup.save).mockRejectedValueOnce(new EventChangedError('Refresh and review the current event.'));
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} scores={fakeScores()} />);
    const user = setupUser();
    const allowance = await screen.findByLabelText('Net handicap allowance (%)');
    expect(allowance).toHaveValue(90);
    await user.clear(allowance);
    await user.type(allowance, '85');
    const save = screen.getByRole('button', { name: 'Save event workspace' });
    await waitFor(() => { expect(save).toBeEnabled(); });
    await user.click(save);
    await screen.findByText('Refresh and review the current event.');
    expect(save).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Refresh workspace' }));
    await screen.findByText(/Workspace refreshed\./);
    expect(allowance).toHaveValue(85);
    expect(screen.getByLabelText('Round 1 name')).toBeDisabled();
    expect(save).toBeEnabled();
  });
  it.each([401, 403, 404])('clears and locks private setup when saved-game options return %s', async (status) => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue({ ...fictionalWorkspace,
      overallCompetition: { kind: 'stableford', credit: 'individual', roundGames: [] },
    });
    const scores = fakeScores();
    vi.mocked(scores.load).mockRejectedValue(new PrivateRequestError(status, 'Protected game selections unavailable'));
    const expired = vi.fn();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} scores={scores} onSessionExpired={expired} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Protected game selections unavailable');
    expect(screen.queryByRole('checkbox', { name: 'Enable overall leaderboard' })).not.toBeInTheDocument();
    expect(screen.queryByText(fictionalWorkspace.event.name)).not.toBeInTheDocument();
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    expect(setup.save).not.toHaveBeenCalled();
  });
  it('focuses one round, distinguishes unsaved changes and retains drafts when switching or adding rounds', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    const first = await screen.findByLabelText('Round 1 name');
    await waitFor(() => { expect(first).toBeEnabled(); });
    expect(first).toBeVisible();
    // Event details and the selected round share the Event step.
    expect(screen.getByLabelText('Workspace name')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Fictional Player 1', level: 4 })).not.toBeVisible();
    expect(screen.getByText(/^Matches saved setup\./)).toBeVisible();
    expect(screen.getByRole('link', { name: 'View event overview' })).toHaveAttribute('href', `#overview?event=${fictionalEvent.id}`);
    await user.clear(first);
    await user.type(first, 'Fictional changed first round');
    expect(screen.getByText(/^Unsaved changes\./)).toBeVisible();
    expect(screen.getByRole('option', { selected: true, name: /Fictional changed first round — Unsaved changes/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add Round' }));
    const second = screen.getByLabelText('Round 2 name');
    expect(second).toBeVisible();
    expect(first).not.toBeVisible();
    await user.type(second, 'Fictional second round draft');
    const picker = screen.getByLabelText('Selected round');
    if (!(picker instanceof HTMLSelectElement)) throw new Error('Missing round selector.');
    const secondId = picker.value;
    await user.selectOptions(picker, fictionalId(70));
    expect(first).toBeVisible();
    expect(first).toHaveValue('Fictional changed first round');
    expect(second).not.toBeVisible();
    expect(screen.getByRole('complementary', { name: 'Setup needs attention' })).toHaveTextContent('Round 2: choose a saved course.');
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    await user.selectOptions(picker, secondId);
    expect(second).toHaveValue('Fictional second round draft');
    expect(second).toBeVisible();
    expect(setup.save).not.toHaveBeenCalled();
  });

  it.each(['first', 'second'] as const)('keeps hidden-round version requests alive and saves all drafts (%s finishes first)', async (earlier) => {
    const setup = fakeSetup();
    const workspace: EventWorkspace = { ...fictionalWorkspace, rounds: [
      ...fictionalWorkspace.rounds,
      ...fictionalWorkspace.rounds.map((round) => ({ ...round, id: fictionalId(71), name: 'Fictional second round' })),
    ] };
    vi.mocked(setup.load).mockResolvedValue(workspace);
    vi.mocked(setup.save).mockImplementation((_id, _etag, input) => Promise.resolve(savedInput(input)));
    const catalog = fakeCatalog();
    let finishFirst: ((version: CourseVersion) => void) | undefined;
    let finishSecond: ((version: CourseVersion) => void) | undefined;
    const first = new Promise<CourseVersion>((resolve) => { finishFirst = resolve; });
    const second = new Promise<CourseVersion>((resolve) => { finishSecond = resolve; });
    vi.mocked(catalog.version).mockReturnValueOnce(first).mockReturnValueOnce(second);
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    const picker = await screen.findByLabelText('Selected round');
    await waitFor(() => { expect(catalog.version).toHaveBeenCalledTimes(2); });
    await user.selectOptions(picker, fictionalId(71));
    expect(screen.getByLabelText('Round 2 name')).toBeDisabled();
    expect(vi.mocked(catalog.version).mock.calls.every((call) => !call[2].aborted)).toBe(true);
    await act(async () => {
      if (earlier === 'first') { finishFirst?.(fictionalVersion); await first; }
      else { finishSecond?.(fictionalVersion); await second; }
    });
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    await act(async () => {
      if (earlier === 'first') { finishSecond?.(fictionalVersion); await second; }
      else { finishFirst?.(fictionalVersion); await first; }
    });
    await waitFor(() => { expect(screen.getByLabelText('Round 2 name')).toBeEnabled(); });
    await user.type(screen.getByLabelText('Round 2 name'), ' updated');
    await user.selectOptions(picker, fictionalId(70));
    await user.type(screen.getByLabelText('Round 1 name'), ' updated');
    await user.selectOptions(picker, fictionalId(71));
    expect(screen.getByLabelText('Round 2 name')).toHaveValue('Fictional second round updated');
    expect(catalog.version).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole('button', { name: 'Save event workspace' }));
    await screen.findByText(/Event workspace saved/);
    expect(screen.getByText(/^Matches saved setup\./)).toBeVisible();
    expect(vi.mocked(setup.save).mock.calls[0]?.[2].rounds.map((round) => round.name)).toEqual([
      'Fictional opening round updated', 'Fictional second round updated',
    ]);
    await user.type(screen.getByLabelText('Round 2 name'), ' new draft');
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes across this event');
    expect(screen.queryByText('Event workspace saved.')).not.toBeInTheDocument();
  });

  it('offers owner-only score links without catalog grants and keeps members out of scoring discovery', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const catalog = fakeCatalog();
    const view = render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog={false} setup={setup} catalog={catalog} />);
    expect(await screen.findByRole('link', { name: /Open owner scorecards/ })).toHaveAttribute('href',
      `#organizer?event=${fictionalEvent.id}&round=${fictionalId(70)}`);
    expect(catalog.players).not.toHaveBeenCalled();
    view.unmount();
    vi.mocked(setup.load).mockResolvedValue({ ...fictionalWorkspace, event: { ...fictionalEvent, role: 'member' } });
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog={false} setup={setup} catalog={catalog} />);
    await screen.findByText('Fictional Meadows', { exact: false });
    expect(screen.queryByRole('link', { name: /Open owner scorecards/ })).not.toBeInTheDocument();
  });
  it('locks scored-round setup, roster and captured-index refresh, but allows event metadata and new rounds', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue({ ...fictionalWorkspace, rounds: fictionalWorkspace.rounds.map((round) => ({ ...round, scoringStarted: true })) });
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    await openSetupSections(user);
    await screen.findByLabelText('Round 1 name');
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Add Round' })).toBeEnabled(); });
    expect(screen.getByLabelText('Workspace name')).toBeEnabled();
    expect(screen.getByLabelText('General location')).toBeEnabled();
    expect(screen.getByLabelText('Round 1 name')).toBeDisabled();
    expect(screen.getByLabelText('Round 1 course')).toBeDisabled();
    expect(screen.getByLabelText('Round 1 tee profile')).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /I confirm replacing captured setup HI/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Refresh captured setup HI for/ })).toBeDisabled();
    await user.click(stepButton('Players'));
    expect(screen.getByRole('group', { name: /Saved player roster/ })).toBeDisabled();
    await user.click(stepButton('Event'));
    await user.click(screen.getByRole('button', { name: 'Add Round' }));
    expect(screen.getByLabelText('Round 2 name')).toBeEnabled();
    expect(screen.getByText('This new round has no saved inputs yet.')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Selected round'), fictionalId(70));
    expect(screen.getByText(/Clearing scores cannot unlock setup/)).toBeVisible();
    expect(setup.refreshIndices).not.toHaveBeenCalled();
  });
  it('retains superseded dirty setup for read-only review when scoring starts in another tab, without blocking metadata saves', async () => {
    const setup = fakeSetup();
    const scored: EventWorkspace = {
      ...fictionalWorkspace, etag: 'workspace-v2',
      rounds: fictionalWorkspace.rounds.map((round) => ({ ...round, scoringStarted: true })),
    };
    vi.mocked(setup.load).mockResolvedValueOnce(fictionalWorkspace).mockResolvedValue(scored);
    vi.mocked(setup.save).mockImplementation((_eventId, _etag, input) => Promise.resolve({
      ...scored, event: { ...scored.event, name: input.name }, location: input.location, etag: 'workspace-v3',
    }));
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={fakeCatalog()} />);
    await openSetupSections(user);
    await screen.findByLabelText('Round 1 name');
    await waitFor(() => { expect(screen.getByLabelText('Workspace name')).toBeEnabled(); });
    await user.clear(screen.getByLabelText('Workspace name'));
    await user.type(screen.getByLabelText('Workspace name'), 'Fictional updated event name');
    await user.clear(screen.getByLabelText('General location'));
    await user.type(screen.getByLabelText('General location'), 'Fictional changed location');
    await user.clear(screen.getByLabelText('Round 1 name'));
    await user.type(screen.getByLabelText('Round 1 name'), 'Unsaved fictional round name');
    await user.selectOptions(screen.getByLabelText('Round 1 tee profile'), '905');
    await user.click(stepButton('Groups'));
    await placeOnBoard(user, 'Fictional Player 1', 'new');
    await user.click(stepButton('Players'));
    const roster = within(screen.getByRole('group', { name: /Saved player roster/ }));
    await user.click(roster.getByRole('button', { name: /^(Add|Remove) Fictional Player 4/ }));
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Refresh workspace' }));
    const review = await screen.findByRole('region', { name: 'Superseded locked setup edits' });
    expect(review).toHaveTextContent('Scoring locked saved setup inputs while you were editing');
    expect(review).toHaveTextContent('Prior local round draft: Unsaved fictional round name');
    expect(review).toHaveTextContent('personal tee assignments: 0');
    expect(review).toHaveTextContent('Prior group 2: Fictional Player 1');
    expect(within(review).getByRole('heading', { name: 'Prior local roster selection' })).toBeVisible();
    expect(within(review).queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Round 1 name')).toHaveValue('Fictional opening round');
    expect(screen.getByLabelText('Round 1 name')).toBeDisabled();
    expect(screen.getByLabelText('Round 1 tee profile')).toHaveValue('901');
    expect(screen.getByRole('group', { name: 'Saved player roster (4 selected)' })).toBeDisabled();
    expect(screen.getByLabelText('Workspace name')).toHaveValue('Fictional updated event name');
    expect(screen.getByLabelText('General location')).toHaveValue('Fictional changed location');
    const save = screen.getByRole('button', { name: 'Save event workspace' });
    await waitFor(() => { expect(save).toBeEnabled(); });
    expect(screen.getByRole('status')).toHaveTextContent('superseded local roster/round edits are retained below');
    await user.click(save);
    await screen.findByText(/Event workspace saved/);
    expect(setup.save).toHaveBeenCalledWith(fictionalEvent.id, scored.etag, {
      ...fictionalSetup, allowPerGolferTees: false,
      rounds: fictionalSetup.rounds.map((round) => ({ ...round, playerTeeSelections: [] })),
      overallCompetition: null, name: 'Fictional updated event name', location: 'Fictional changed location',
    }, expect.any(AbortSignal));
    expect(screen.getByRole('region', { name: 'Superseded locked setup edits' })).toHaveTextContent('Unsaved fictional round name');
  });
  it('marks current values unavailable after catalog failure and blocks capture replacement until catalog recovery', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(capturedWorkspace);
    const catalog = fakeCatalog();
    vi.mocked(catalog.players).mockRejectedValueOnce(new Error('Current player catalog failed.'));
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections();
    expect(await screen.findAllByText('Unavailable — catalog loading failed.')).toHaveLength(4);
    expect(indexRow('Fictional Player 1').getByText('10.2 — effective 2026-01-01; Fictional manual report')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /I confirm replacing captured setup HI/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Refresh captured setup HI for/ })).toBeDisabled();
    expect(setup.refreshIndices).not.toHaveBeenCalled();
  });

  it('aborts an in-flight setup-input refresh on unmount without applying a late success', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(capturedWorkspace);
    let finish: ((workspace: EventWorkspace) => void) | undefined;
    const response = new Promise<EventWorkspace>((resolve) => { finish = resolve; });
    vi.mocked(setup.refreshIndices).mockReturnValueOnce(response);
    const catalog = fakeCatalog();
    vi.mocked(catalog.players).mockResolvedValue({ players: currentPlayers });
    const user = setupUser();
    const { unmount } = render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections(user);
    const confirmation = await screen.findByRole('checkbox', { name: /I confirm replacing captured setup HI/ });
    await waitFor(() => { expect(confirmation).toBeEnabled(); });
    await user.click(confirmation);
    await user.click(screen.getByRole('button', { name: /Refresh captured setup HI for/ }));
    expect(setup.refreshIndices).toHaveBeenCalledTimes(1);
    unmount();
    expect(vi.mocked(setup.refreshIndices).mock.calls[0]?.[4].aborted).toBe(true);
    await act(async () => { finish?.(refreshedWorkspace); await response; });
    expect(setup.save).not.toHaveBeenCalled();
    expect(setup.load).toHaveBeenCalledTimes(1);
  });
  it('distinguishes captured, current, loading, unknown and unavailable indices without silently changing captures', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(capturedWorkspace);
    const catalog = fakeCatalog();
    let finish: ((page: PlayerCatalogPage) => void) | undefined;
    const load = new Promise<PlayerCatalogPage>((resolve) => { finish = resolve; });
    vi.mocked(catalog.players).mockReturnValueOnce(load);
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections(setupUser(), 'loading');
    await screen.findByText('10.2 — effective 2026-01-01; Fictional manual report');
    expect(screen.getAllByText('Loading current catalog HI...')).toHaveLength(4);
    expect(screen.getByRole('button', { name: /Refresh captured setup HI for/ })).toBeDisabled();
    await act(async () => { finish?.({ players: currentPlayers.slice(0, 3) }); await load; });
    const first = indexRow('Fictional Player 1');
    expect(first.getByText('10.2 — effective 2026-01-01; Fictional manual report')).toBeVisible();
    expect(first.getByText('+1.2 — effective 2026-02-01; Fictional manual report')).toBeVisible();
    expect(first.getByText(/Catalog changed since this view loaded/)).toBeVisible();
    expect(first.getByText('Current round HI')).toBeVisible();
    expect(screen.getByText(/Unstarted rounds use current catalog HI automatically/)).toBeVisible();
    expect(indexRow('Fictional Player 2').getAllByText('Unknown — no handicap observation')).toHaveLength(2);
    expect(indexRow('Fictional Player 4').getByText(/Unavailable — player not found/)).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /I confirm replacing captured setup HI/ })).toBeDisabled();
    expect(setup.refreshIndices).not.toHaveBeenCalled();
  });

  it('reloads catalog values with scoped workspace refresh while preserving local name, course, tee and group drafts', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(capturedWorkspace);
    const catalog = fakeCatalog();
    vi.mocked(catalog.players).mockResolvedValueOnce({ players: fictionalPlayers.map((player, index) => ({ ...player, currentIndex: index === 0 ? oldIndex : null })) });
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections(user);
    const name = await screen.findByLabelText('Workspace name');
    await waitFor(() => { expect(name).toBeEnabled(); });
    await user.clear(name);
    await user.type(name, 'Fictional unsaved workspace title');
    await user.selectOptions(screen.getByLabelText('Round 1 tee profile'), '905');
    await user.click(stepButton('Groups'));
    await placeOnBoard(user, 'Fictional Player 1', 'new');
    await user.click(stepButton('Event'));
    let finish: ((page: PlayerCatalogPage) => void) | undefined;
    const load = new Promise<PlayerCatalogPage>((resolve) => { finish = resolve; });
    vi.mocked(catalog.players).mockReturnValueOnce(load);
    await user.dblClick(screen.getByRole('button', { name: 'Refresh workspace' }));
    await waitFor(() => { expect(catalog.players).toHaveBeenCalledTimes(2); });
    expect(name).toBeDisabled();
    expect(screen.getByRole('button', { name: /Refresh captured setup HI for/ })).toBeDisabled();
    expect(setup.load).toHaveBeenCalledTimes(2);
    await act(async () => { finish?.({ players: currentPlayers }); await load; });
    await screen.findByText(/Workspace refreshed. Your local draft is preserved/);
    expect(name).toHaveValue('Fictional unsaved workspace title');
    expect(screen.getByLabelText('Round 1 course')).toHaveValue(fictionalVersion.courseId);
    expect(screen.getByLabelText('Round 1 course version')).toHaveValue(fictionalVersion.id);
    expect(screen.getByLabelText('Round 1 tee profile')).toHaveValue('905');
    expect(boardGroupOf('Fictional Player 1', true)).toBe('Group 2');
    expect(indexRow('Fictional Player 1').getByText('10.2 — effective 2026-01-01; Fictional manual report')).toBeVisible();
    expect(indexRow('Fictional Player 1').getByText('+1.2 — effective 2026-02-01; Fictional manual report')).toBeVisible();
    expect(setup.save).not.toHaveBeenCalled();
    expect(setup.refreshIndices).not.toHaveBeenCalled();
  });

  it('requires explicit capture replacement, retries an uncertain refresh with the original ID/revision, and preserves unsaved drafts', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(capturedWorkspace);
    let finish: ((workspace: EventWorkspace) => void) | undefined;
    const refresh = new Promise<EventWorkspace>((resolve) => { finish = resolve; });
    vi.mocked(setup.refreshIndices).mockRejectedValueOnce(new Error('Setup refresh response lost.')).mockReturnValueOnce(refresh);
    const catalog = fakeCatalog();
    vi.mocked(catalog.players).mockResolvedValue({ players: currentPlayers });
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections(user);
    const name = await screen.findByLabelText('Workspace name');
    await waitFor(() => { expect(name).toBeEnabled(); });
    await user.clear(name);
    await user.type(name, 'Fictional draft title');
    await user.selectOptions(screen.getByLabelText('Round 1 tee profile'), '905');
    await user.click(stepButton('Groups'));
    await placeOnBoard(user, 'Fictional Player 1', 'new');
    await user.click(stepButton('Event'));
    const button = screen.getByRole('button', { name: 'Refresh captured setup HI for Fictional opening round' });
    const confirmation = screen.getByRole('checkbox', { name: /I confirm replacing captured setup HI/ });
    expect(button).toBeDisabled();
    await user.click(confirmation);
    await user.click(button);
    await screen.findByText('Setup refresh response lost.');
    expect(confirmation).toBeChecked();
    expect(name).toHaveValue('Fictional draft title');
    await user.dblClick(button);
    expect(setup.refreshIndices).toHaveBeenCalledTimes(2);
    expect(name).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh workspace' })).toBeDisabled();
    const calls = vi.mocked(setup.refreshIndices).mock.calls;
    expect(calls[0]?.slice(0, 4)).toEqual(calls[1]?.slice(0, 4));
    expect(calls[0]?.[2]).toBe(capturedWorkspace.etag);
    await act(async () => { finish?.(refreshedWorkspace); await refresh; });
    await screen.findByText('Captured setup HI refreshed for Fictional opening round. Saved course, tee and groups were preserved. No scores were recalculated.');
    expect(confirmation).not.toBeChecked();
    expect(button).toBeDisabled();
    expect(name).toHaveValue('Fictional draft title');
    expect(screen.getByLabelText('Round 1 tee profile')).toHaveValue('905');
    expect(boardGroupOf('Fictional Player 1', true)).toBe('Group 2');
    expect(indexRow('Fictional Player 1').getAllByText('+1.2 — effective 2026-02-01; Fictional manual report')).toHaveLength(2);
    expect(screen.getByText('Group 1: Fictional Player 1, Fictional Player 2, Fictional Player 3, Fictional Player 4')).toBeVisible();
    expect(screen.getByText('Tee: Fictional Teal / Fictional A / 9 holes')).toBeVisible();
    expect(setup.save).not.toHaveBeenCalled();
  });

  it('requires scoped refresh and renewed review after a capture-refresh conflict', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(capturedWorkspace);
    vi.mocked(setup.refreshIndices).mockRejectedValueOnce(new EventChangedError('Workspace changed. Refresh and review captured inputs.'))
      .mockResolvedValueOnce(refreshedWorkspace);
    const catalog = fakeCatalog();
    vi.mocked(catalog.players).mockResolvedValue({ players: currentPlayers });
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections(user);
    const name = await screen.findByLabelText('Workspace name');
    await waitFor(() => { expect(name).toBeEnabled(); });
    await user.clear(name);
    await user.type(name, 'Fictional conflict draft');
    await user.click(screen.getByRole('checkbox', { name: /I confirm replacing captured setup HI/ }));
    await user.click(screen.getByRole('button', { name: /Refresh captured setup HI for/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Workspace changed');
    expect(screen.getByRole('checkbox', { name: /I confirm replacing captured setup HI/ })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /I confirm replacing captured setup HI/ })).toBeDisabled();
    vi.mocked(setup.load).mockResolvedValue({ ...capturedWorkspace, event: { ...fictionalEvent, etag: 'workspace-v2' }, etag: 'workspace-v2' });
    await user.click(screen.getByRole('button', { name: 'Refresh workspace' }));
    await screen.findByText(/Workspace refreshed. Your local draft is preserved/);
    expect(name).toHaveValue('Fictional conflict draft');
    const confirmation = screen.getByRole('checkbox', { name: /I confirm replacing captured setup HI/ });
    expect(confirmation).not.toBeChecked();
    await user.click(confirmation);
    await user.click(screen.getByRole('button', { name: /Refresh captured setup HI for/ }));
    await screen.findByText(/Captured setup HI refreshed for/);
    const calls = vi.mocked(setup.refreshIndices).mock.calls;
    expect(calls[1]?.[2]).toBe('workspace-v2');
    expect(calls[1]?.[3]).not.toBe(calls[0]?.[3]);
    expect(name).toHaveValue('Fictional conflict draft');
  });
  it('prevents refresh while the initial workspace is pending and never lets it overwrite a newer refresh', async () => {
    const catalog = fakeCatalog();
    const setup = fakeSetup();
    let finish: ((workspace: EventWorkspace) => void) | undefined;
    const initial = new Promise<EventWorkspace>((resolve) => { finish = resolve; });
    vi.mocked(setup.load).mockReturnValueOnce(initial)
      .mockResolvedValue({ ...fictionalWorkspace, event: { ...fictionalEvent, name: 'Fictional refreshed title', etag: 'workspace-v2' }, etag: 'workspace-v2' });
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    const refresh = screen.getByRole('button', { name: 'Refresh workspace' });
    expect(refresh).toBeDisabled();
    await user.click(refresh);
    expect(setup.load).toHaveBeenCalledTimes(1);
    expect(setup.save).not.toHaveBeenCalled();
    await act(async () => { finish?.(fictionalWorkspace); await initial; });
    await waitFor(() => { expect(refresh).toBeEnabled(); });
    await user.click(refresh);
    expect(await screen.findByRole('heading', { name: 'Fictional refreshed title' })).toBeVisible();
    expect(setup.load).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('Workspace name')).toHaveValue(fictionalEvent.name);
  });

  it('allows workspace refresh after an initial load failure settles', async () => {
    const catalog = fakeCatalog();
    const setup = fakeSetup();
    let reject: ((reason: Error) => void) | undefined;
    const initial = new Promise<EventWorkspace>((_resolve, fail) => { reject = fail; });
    vi.mocked(setup.load).mockReturnValueOnce(initial);
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await act(async () => { reject?.(new Error('Initial workspace unavailable.')); await initial.catch(() => undefined); });
    expect(await screen.findByRole('alert')).toHaveTextContent('Initial workspace unavailable');
    expect(screen.getByRole('button', { name: 'Refresh workspace' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Refresh workspace' }));
    await openSetupSections(user);
    expect(await screen.findByLabelText('Workspace name')).toBeVisible();
    expect(setup.load).toHaveBeenCalledTimes(2);
  });

  it('retries failed catalog selections once per explicit request while preserving the local workspace draft', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const original = fakeCatalog();
    const replacement = fakeCatalog();
    let finish: ((page: CourseCatalogPage) => void) | undefined;
    const retry = new Promise<CourseCatalogPage>((resolve) => { finish = resolve; });
    vi.mocked(replacement.courses).mockRejectedValueOnce(new Error('Catalog selections unavailable.')).mockReturnValueOnce(retry);
    const user = setupUser();
    const { rerender } = render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={original} />);
    await openSetupSections(user);
    const name = await screen.findByLabelText('Workspace name');
    await waitFor(() => { expect(name).toBeEnabled(); });
    await user.clear(name);
    await user.type(name, 'Fictional preserved local title');
    const savedRoundName = screen.getByLabelText('Round 1 name');
    await user.clear(savedRoundName);
    await user.type(savedRoundName, 'Fictional preserved local round');
    rerender(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={replacement} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Catalog selections unavailable');
    expect(name).toHaveValue('Fictional preserved local title');
    expect(savedRoundName).toHaveValue('Fictional preserved local round');
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    expect(replacement.courses).toHaveBeenCalledTimes(1);
    await user.dblClick(screen.getByRole('button', { name: 'Retry catalog selections' }));
    await screen.findByText('Loading saved catalog selections...');
    expect(replacement.courses).toHaveBeenCalledTimes(2);
    expect(name).toBeDisabled();
    await act(async () => { finish?.({ courses: [fictionalEntry] }); await retry; });
    await waitFor(() => { expect(name).toBeEnabled(); });
    expect(name).toHaveValue('Fictional preserved local title');
    expect(savedRoundName).toHaveValue('Fictional preserved local round');
    expect(setup.load).toHaveBeenCalledTimes(1);
    expect(setup.save).not.toHaveBeenCalled();
  });
  it('leaves roster additions unassigned, permits more than eight, and prevents adding a fifth player to a group', async () => {
    const catalog = fakeCatalog();
    const setup = fakeSetup();
    const players = Array.from({ length: 9 }, (_, i) => ({
      id: fictionalId(i + 1), displayName: `Fictional Player ${String(i + 1)}`,
      currentIndex: null, etag: 'player-v1', createdAt: '2026-01-01',
    }));
    vi.mocked(catalog.players).mockResolvedValue({ players });
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    for (const player of players.slice(0, 8)) await user.click(await golferToggle(player.displayName));
    expect(await golferToggle('Fictional Player 9')).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Add Round' }));
    await user.type(screen.getByLabelText('Round 1 name'), 'Fictional round');
    await user.selectOptions(screen.getByLabelText('Round 1 course'), fictionalVersion.courseId);
    await user.selectOptions(screen.getByLabelText('Round 1 course version'), fictionalVersion.id);
    await waitFor(() => { expect(screen.getByLabelText('Round 1 tee profile')).toBeEnabled(); });
    await user.selectOptions(screen.getByLabelText('Round 1 tee profile'), '901');
    await user.click(stepButton('Groups'));
    // Four golfers fill Group 1; a fifth finds no place there and starts Group 2 instead.
    for (const player of players.slice(0, 8)) expect(boardGroupOf(player.displayName)).toBe('none');
    await placeOnBoard(user, 'Fictional Player 1', 'new');
    for (const player of players.slice(1, 4)) await placeOnBoard(user, player.displayName, 1);
    await user.click(golferOnBoard('Fictional Player 5'));
    expect(screen.queryByRole('button', { name: 'Place Fictional Player 5 in Group 1' })).not.toBeInTheDocument();
    await user.click(golferOnBoard('Fictional Player 5'));
    await placeOnBoard(user, 'Fictional Player 6', 'new');
    await placeOnBoard(user, 'Fictional Player 7', 2);
    await placeOnBoard(user, 'Fictional Player 8', 2);
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    await placeOnBoard(user, 'Fictional Player 5', 2);
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeEnabled();
    await user.click(await golferToggle('Fictional Player 8'));
    await user.click(await golferToggle('Fictional Player 8'));
    await user.click(stepButton('Groups'));
    expect(boardGroupOf('Fictional Player 8')).toBe('none');
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
  });

  it('surfaces a version-load failure without selecting a tee and allows an explicit retry', async () => {
    const catalog = fakeCatalog();
    vi.mocked(catalog.version).mockRejectedValueOnce(new Error('Selected course version unavailable.'));
    const setup = fakeSetup();
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Add Round' })).toBeEnabled(); });
    await user.click(screen.getByRole('button', { name: 'Add Round' }));
    await user.selectOptions(screen.getByLabelText('Round 1 course'), fictionalVersion.courseId);
    await user.selectOptions(screen.getByLabelText('Round 1 course version'), fictionalVersion.id);
    expect(await screen.findByRole('alert')).toHaveTextContent('Selected course version unavailable');
    expect(screen.getByLabelText('Round 1 tee profile')).toHaveValue('');
    expect(screen.getByLabelText('Round 1 tee profile')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Retry round 1 version' }));
    await waitFor(() => { expect(screen.getByLabelText('Round 1 tee profile')).toBeEnabled(); });
    expect(screen.getByLabelText('Round 1 tee profile')).toHaveValue('');
    expect(catalog.version).toHaveBeenCalledTimes(2);
  });
  it('requires saved-player roster, explicit version and category, manual groups, and supports multiple rounds', async () => {
    const catalog = fakeCatalog();
    const setup = fakeSetup();
    vi.mocked(setup.save).mockImplementation((_id, _etag, input) => Promise.resolve(savedInput(input)));
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await screen.findByText('No saved rounds.');
    const save = screen.getByRole('button', { name: 'Save event workspace' });
    expect(save).toBeDisabled();
    for (const player of fictionalPlayers) await user.click(await golferToggle(player.displayName));
    await user.type(screen.getByLabelText('General location'), 'Fictional County');
    await user.click(screen.getByRole('button', { name: 'Add Round' }));
    await configureRound(user, 1);
    expect(save).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Add Round' }));
    expect(save).toBeDisabled();
    await configureRound(user, 2);
    await user.click(save);
    await screen.findByText(/Event workspace saved/);
    const input = vi.mocked(setup.save).mock.calls[0]?.[2];
    expect(input?.rounds).toHaveLength(2);
    expect(input?.playerIds).toEqual(fictionalPlayers.map((player) => player.id));
    expect(input?.rounds[0]).toMatchObject({
      courseId: fictionalVersion.courseId, courseVersionId: fictionalVersion.id, teeProfileId: 905,
      groups: fictionalPlayers.map((player, index) => ({ number: index + 1, playerIds: [player.id] })),
    });
    expect(screen.getAllByText(/Immutable saved course version/)).toHaveLength(2);
    expect(screen.getAllByText(/Tee: Fictional Teal \/ Fictional B/)).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /delete|remove round/i })).not.toBeInTheDocument();
  });

  it.each([
    ['member', 'active', true], ['owner', 'active', false], ['owner', 'archived', true],
  ] as const)('uses only event-local read-only projections for %s/%s with manager=%s', async (role, status, manager) => {
    const catalog = fakeCatalog();
    const setup = fakeSetup();
    const workspace: EventWorkspace = {
      ...fictionalWorkspace, event: { ...fictionalEvent, role, status },
      rounds: fictionalWorkspace.rounds.map((round) => ({ ...round,
        players: round.players.map((player) => ({ playerId: player.playerId, displayName: player.displayName })),
      })),
    };
    vi.mocked(setup.load).mockResolvedValue(workspace);
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog={manager} setup={setup} catalog={catalog} />);
    await screen.findByText(/Tee: Fictional Teal/);
    expect(screen.queryByLabelText('Workspace name')).not.toBeInTheDocument();
    expect(catalog.courses).not.toHaveBeenCalled();
    expect(catalog.players).not.toHaveBeenCalled();
    expect(catalog.version).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save event workspace' })).not.toBeInTheDocument();
    expect(screen.queryByText('Current catalog HI')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Refresh captured setup HI for/ })).not.toBeInTheDocument();
    if (role === 'member') expect(screen.queryByText(/captured HI/)).not.toBeInTheDocument();
  });

  it('preserves local input and saved rounds across conflicts, requires refresh, and uses the refreshed revision', async () => {
    const catalog = fakeCatalog();
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    vi.mocked(setup.save).mockRejectedValueOnce(new EventChangedError('Workspace changed. Refresh first.'));
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections(user);
    const name = await screen.findByLabelText('Workspace name');
    await waitFor(() => { expect(name).toBeEnabled(); });
    await user.clear(name);
    await user.type(name, 'Fictional revised title');
    await user.click(screen.getByRole('button', { name: 'Save event workspace' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Refresh first');
    expect(name).toHaveValue('Fictional revised title');
    await user.type(screen.getByLabelText('General location'), ' updated');
    expect(screen.getByRole('alert')).toHaveTextContent('Refresh first');
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    vi.mocked(setup.load).mockResolvedValue({ ...fictionalWorkspace, event: { ...fictionalEvent, etag: 'workspace-v2' }, etag: 'workspace-v2' });
    await user.click(screen.getByRole('button', { name: 'Refresh workspace' }));
    await screen.findByText(/Workspace refreshed/);
    expect(name).toHaveValue('Fictional revised title');
    await user.click(screen.getByRole('button', { name: 'Save event workspace' }));
    await waitFor(() => { expect(setup.save).toHaveBeenCalledTimes(2); });
    expect(vi.mocked(setup.save).mock.calls[1]?.[1]).toBe('workspace-v2');
    expect(vi.mocked(setup.save).mock.calls[1]?.[2].rounds[0]?.id).toBe(fictionalWorkspace.rounds[0]?.id);
  });

  it('blocks overlapping saves and retains draft through a failed write', async () => {
    const catalog = fakeCatalog();
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    let reject: ((reason: Error) => void) | undefined;
    const response = new Promise<EventWorkspace>((_resolve, fail) => { reject = fail; });
    vi.mocked(setup.save).mockReturnValueOnce(response);
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections(user);
    const name = await screen.findByLabelText('Workspace name');
    await waitFor(() => { expect(name).toBeEnabled(); });
    await user.dblClick(screen.getByRole('button', { name: 'Save event workspace' }));
    expect(setup.save).toHaveBeenCalledTimes(1);
    expect(name).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh workspace' })).toBeDisabled();
    await act(async () => { reject?.(new Error('Write failed; nothing was confirmed saved.')); await response.catch(() => undefined); });
    expect(await screen.findByText('Write failed; nothing was confirmed saved.')).toBeVisible();
    expect(name).toHaveValue(fictionalEvent.name);
    expect(name).toBeEnabled();
  });

  it('does not save while a selected version is pending and aborts late version loads on unmount', async () => {
    const catalog = fakeCatalog();
    const setup = fakeSetup();
    let finish: ((version: CourseVersion) => void) | undefined;
    const response = new Promise<CourseVersion>((resolve) => { finish = resolve; });
    vi.mocked(catalog.version).mockReturnValue(response);
    const user = setupUser();
    const { unmount } = render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections(user);
    await screen.findByLabelText('Workspace name');
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Add Round' })).toBeEnabled(); });
    await user.click(screen.getByRole('button', { name: 'Add Round' }));
    await user.selectOptions(screen.getByLabelText('Round 1 course'), fictionalVersion.courseId);
    await user.selectOptions(screen.getByLabelText('Round 1 course version'), fictionalVersion.id);
    expect(screen.getByRole('button', { name: 'Save event workspace' })).toBeDisabled();
    expect(screen.getByLabelText('Workspace name')).toBeDisabled();
    unmount();
    expect(vi.mocked(catalog.version).mock.calls[0]?.[2].aborted).toBe(true);
    await act(async () => { finish?.(fictionalVersion); await response; });
    expect(setup.save).not.toHaveBeenCalled();
    expect(emptyWorkspace.rounds).toHaveLength(0);
  });

  it('hides archived players from selection but keeps one the saved event lists, even after unchecking it', async () => {
    const setup = fakeSetup();
    vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
    const catalog = fakeCatalog();
    const [first, ...others] = fictionalPlayers;
    if (!first) throw new Error('Missing fictional player.');
    const archivedOnRoster = { ...first, archivedAt: '2026-01-02T00:00:00Z' };
    const archivedElsewhere = { ...first, id: fictionalId(9), displayName: 'Fictional Archived Stranger',
      archivedAt: '2026-01-02T00:00:00Z' };
    vi.mocked(catalog.players).mockResolvedValue({ players: [archivedOnRoster, ...others, archivedElsewhere] });
    const user = setupUser();
    render(<EventWorkspaceView eventId={fictionalEvent.id} canManageCatalog setup={setup} catalog={catalog} />);
    await openSetupSections(user);
    await user.click(stepButton('Players'));
    const roster = within(await screen.findByRole('group', { name: /Saved player roster/ }));
    expect(roster.queryByRole('button', { name: /Fictional Archived Stranger/ })).not.toBeInTheDocument();
    const saved = await roster.findByRole('button', { name: `Remove ${first.displayName}` });
    await waitFor(() => { expect(saved).toBeEnabled(); });
    await user.click(saved);
    // The saved event still lists the archived golfer, so the removal can be undone.
    expect(roster.getByRole('button', { name: new RegExp(`^Add ${first.displayName},`) })).toBeEnabled();
  });
});

