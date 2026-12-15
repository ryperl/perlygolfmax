import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupUser } from '../test/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { EventServices } from './EventsPage';
import type * as EventsPageModule from './EventsPage';
import { fakeCatalog, fakeSetup, fictionalEvent, fictionalWorkspace, fictionalId } from '../client/catalog.test-support';
import { fakeScores } from '../client/scoring.test-support';
import { fakePublicServices } from '../client/public-events.test-support';
import { SessionExpiredError } from '../client/events';
import { PrivateRequestError } from '../client/private-request';
import { loadScoreLocation, saveScoreLocation, scoreLocationHref } from './score-resume';
import type { SavedScoreLocation } from '../domain/score-location';
import { isRecord } from '../contracts/events';
import { fictionalEventPurse } from '../client/purse.test-support';
import { eventSkinsFixture, publicEventSkinsFixture } from '../domain/event-skins.test-support';
import { calculateEventSkins } from '../domain/event-skins';
import { publicLeaderboardSummary } from '../domain/public-leaderboard';
import { calculateEventStandings } from '../domain/event-leaderboard';

let testServices: EventServices | undefined;
vi.mock('./EventsPage', async (importOriginal) => {
  const actual = await importOriginal<typeof EventsPageModule>();
  return { ...actual, ConfiguredEventsPage: (props: Omit<Parameters<typeof actual.EventsPage>[0], 'services'>) =>
    <actual.EventsPage services={testServices} {...props} /> };
});

function service(): EventServices {
  const setup = fakeSetup();
  vi.mocked(setup.load).mockResolvedValue(fictionalWorkspace);
  return {
    catalog: fakeCatalog(), setup, scores: fakeScores(),
    session: { initialize: vi.fn().mockResolvedValue(true), signIn: vi.fn().mockResolvedValue(undefined),
      signOut: vi.fn().mockResolvedValue(undefined), token: vi.fn().mockResolvedValue('fictional') },
    events: {
      capabilities: vi.fn().mockResolvedValue({ canCreateEvents: true, canManageCatalog: false }),
      list: vi.fn().mockResolvedValue({ events: [fictionalEvent] }),
      create: vi.fn().mockResolvedValue(fictionalEvent), setStatus: vi.fn().mockResolvedValue(fictionalEvent),
    },
  };
}
function navigate(hash: string) {
  act(() => {
    window.history.replaceState(null, '', hash || '/');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
function mainNavigation() { return within(screen.getByRole('navigation', { name: 'Main navigation' })); }
const position: SavedScoreLocation = {
  version: 1, eventId: fictionalEvent.id, roundId: fictionalId(70), groupNumber: 2, holeNumber: 2, view: 'entry',
};

beforeAll(async () => {
  await Promise.all([import('./PublicEventsPage'), import('./EventsPage'), import('./PursePage')]);
});
beforeEach(() => {
  testServices = service();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('public app and organizer boundary', () => {
  it('navigates a configured selected event to public event skins without identity/catalog or a speculative aggregate request for the link', async () => {
    const f = publicEventSkinsFixture();
    const services = fakePublicServices();
    vi.mocked(services.setup.load).mockResolvedValue(f.workspace);
    vi.mocked(services.leaderboard.load).mockResolvedValue(publicLeaderboardSummary({ workspace: f.workspace, roundScores: f.rounds,
      standings: calculateEventStandings(f.workspace, f.rounds), eventSkins: calculateEventSkins(f.workspace, f.rounds) }, 'event-skins'));
    navigate(`#overview?event=${f.workspace.event.id}`);
    render(<App publicServices={services} />);
    const link = await screen.findByRole('link', { name: 'Event-wide skins' });
    expect(link).toHaveAttribute('href', `#event-skins?event=${f.workspace.event.id}`);
    expect(services.leaderboard.load).not.toHaveBeenCalled();
    await userEvent.click(link);
    expect(await screen.findByRole('heading', { name: 'Fictional Open · Event-wide skins' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Refresh event skins' })).toBeVisible();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(testServices?.session.initialize).not.toHaveBeenCalled();
    expect(testServices?.catalog.players).not.toHaveBeenCalled();
    expect(document.title).toBe('Event-wide skins | Perly Golf Max');
  });
  it('opens independent owner skins management only in the explicit organizer route, even without catalog authority', async () => {
    const f = eventSkinsFixture();
    const configured = service();
    testServices = { ...configured, leaderboard: { load: vi.fn().mockResolvedValue({
      workspace: f.workspace, roundScores: f.rounds, standings: calculateEventStandings(f.workspace, f.rounds),
      eventSkins: calculateEventSkins(f.workspace, f.rounds),
    }), configureEventSkins: vi.fn() } };
    navigate(`#organizer?event=${f.workspace.event.id}&view=event-skins`);
    render(<App publicServices={fakePublicServices()} />);
    expect(await screen.findByRole('checkbox', { name: 'Enable event-wide net skins' })).toBeChecked();
    expect(configured.session.initialize).toHaveBeenCalledOnce();
    expect(configured.catalog.players).not.toHaveBeenCalled();
    expect(configured.catalog.courses).not.toHaveBeenCalled();
  });
  it('starts on public Events with no account initialization or management controls', async () => {
    const services = fakePublicServices();
    render(<App publicServices={services} />);
    expect(await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` })).toBeVisible();
    expect(testServices?.session.initialize).not.toHaveBeenCalled();
    expect(testServices?.events.list).not.toHaveBeenCalled();
    expect(testServices?.catalog.players).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Sign (in|out)$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create event|Archive|Restore/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Course catalog' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Organizer tools' })).toHaveAttribute('href', '#organizer');
    expect(screen.queryByText('The Coastal Classic')).not.toBeInTheDocument();
  });
  it('shows the brand tagline in the footer without a Preview link', async () => {
    render(<App publicServices={fakePublicServices()} />);
    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByText('PERLY GOLF MAX')).toBeVisible();
    expect(footer.getByText('We deliver happy!')).toBeVisible();
    expect(footer.queryByRole('link', { name: 'Preview' })).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` })).toBeVisible();
  });

  it('treats a shared event URL as public rather than an organizer sign-in link', async () => {
    const services = fakePublicServices();
    navigate(`#events?event=${fictionalEvent.id}`);
    render(<App publicServices={services} />);
    expect(await screen.findByRole('heading', { name: fictionalEvent.name })).toBeVisible();
    expect(testServices?.session.initialize).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  it('keeps event tabs, rounds, groups and score entry on the explicit public event without catalog reads', async () => {
    const services = fakePublicServices();
    // Default user-event delays: the assertions below read state that settles a tick after the awaited request.
    const user = userEvent.setup();
    render(<App publicServices={services} />);
    await user.click(await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` }));
    expect(await screen.findByRole('heading', { name: fictionalEvent.name })).toBeVisible();
    await user.click(mainNavigation().getByRole('link', { name: 'Rounds' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Rounds' })).toBeVisible();
    expect(document.title).toBe('Rounds | Perly Golf Max');
    await user.click(mainNavigation().getByRole('link', { name: 'The group' }));
    expect(await screen.findByRole('heading', { name: 'The Group' })).toBeVisible();
    const round = fictionalWorkspace.rounds[0];
    if (!round) throw new Error('Missing fictional round.');
    await user.click(screen.getByRole('link', { name: `Open scorecard for ${round.name}` }));
    expect(await screen.findByRole('form', { name: 'Group 1 hole 1 entry' })).toBeVisible();
    expect(services.scores.load).toHaveBeenCalledWith(fictionalEvent.id, round.id, expect.any(AbortSignal));
    expect(testServices?.session.initialize).not.toHaveBeenCalled();
    expect(testServices?.catalog.courses).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Player invitations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Configure event' })).not.toBeInTheDocument();
  });

  it('confirms Save & Next, preserves the group and resumes the next hole after a cold home-screen launch', async () => {
    const services = fakePublicServices();
    const user = setupUser();
    navigate(`#events?event=${fictionalEvent.id}&round=${position.roundId}`);
    const first = render(<App publicServices={services} />);
    await screen.findByRole('form', { name: 'Group 1 hole 1 entry' });
    await user.selectOptions(screen.getByLabelText('View group'), '2');
    await user.type(screen.getByLabelText('Fictional Player 3 score'), '4');
    await user.type(screen.getByLabelText('Fictional Player 4 score'), '5');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByRole('form', { name: 'Group 2 hole 2 entry' })).toBeVisible();
    expect(screen.getByRole('status', { name: 'Scores saved' })).toBeVisible();
    expect(loadScoreLocation().location).toEqual(position);
    expect(window.location.hash).toBe(scoreLocationHref(position));
    expect(screen.getByRole('main')).not.toHaveFocus();
    expect(screen.queryByRole('heading', { name: 'Round scorecard' })).not.toBeInTheDocument();
    const stored: unknown = JSON.parse(window.localStorage.getItem('perly-golf-max:last-score-location:v1') ?? '{}');
    if (!isRecord(stored)) throw new Error('Missing saved navigation.');
    const keys = Object.keys(stored).sort();
    expect(keys).toEqual(['eventId', 'groupNumber', 'holeNumber', 'roundId', 'version', 'view']);
    const reads = vi.mocked(services.scores.load).mock.calls.length;
    first.unmount();
    window.history.replaceState(null, '', '/');
    render(<App publicServices={services} />);
    expect(await screen.findByRole('form', { name: 'Group 2 hole 2 entry' })).toBeVisible();
    await waitFor(() => { expect(services.scores.load).toHaveBeenCalledTimes(reads + 1); });
    expect(services.events.list).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Fictional Player 3 score')).toHaveValue('');
    expect(testServices?.session.initialize).not.toHaveBeenCalled();
  });

  it('does not advance or mark Saved when a score write fails', async () => {
    const services = fakePublicServices();
    vi.mocked(services.scores.save).mockRejectedValueOnce(new PrivateRequestError(503, 'Connection failed.'));
    navigate(`#events?event=${position.eventId}&round=${position.roundId}`);
    render(<App publicServices={services} />);
    const user = setupUser();
    await user.type(await screen.findByLabelText('Fictional Player 1 score'), '7');
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection failed.');
    expect(screen.getByRole('form', { name: 'Group 1 hole 1 entry' })).toBeVisible();
    expect(loadScoreLocation().location?.holeNumber).toBe(1);
    expect(screen.getByLabelText('Fictional Player 1 score')).toHaveValue('7');
    expect(screen.queryByRole('status', { name: 'Scores saved' })).not.toBeInTheDocument();
  });

  it('keeps the explicit event chooser available instead of immediately reopening the remembered round', async () => {
    saveScoreLocation(position);
    const services = fakePublicServices();
    render(<App publicServices={services} />);
    await screen.findByRole('form', { name: 'Group 2 hole 2 entry' });
    await setupUser().click(mainNavigation().getByRole('link', { name: 'Events' }));
    expect(await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` })).toBeVisible();
    expect(window.location.hash).toBe('#events?choose=1');
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(loadScoreLocation().location).toEqual(position);
  });

  it('opens Events with a one-line note when launch reopens a remembered round whose event is gone', async () => {
    saveScoreLocation(position);
    const services = fakePublicServices();
    vi.mocked(services.setup.load).mockRejectedValueOnce(new SessionExpiredError('This event is no longer available.'));
    render(<App publicServices={services} />);
    expect(await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Your last round is no longer available.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#events?choose=1');
    expect(loadScoreLocation().location).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  it('opens Events when launch reopens a remembered round that its event no longer has', async () => {
    const goneRound = { ...position, roundId: fictionalId(999) };
    saveScoreLocation(goneRound);
    render(<App publicServices={fakePublicServices()} />);
    expect(await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Your last round is no longer available.');
    expect(loadScoreLocation().location).toBeNull();
  });

  it('drops the gone-round note once the golfer leaves Events', async () => {
    saveScoreLocation(position);
    const services = fakePublicServices();
    vi.mocked(services.setup.load).mockRejectedValueOnce(new SessionExpiredError('This event is no longer available.'));
    render(<App publicServices={services} />);
    await screen.findByText('Your last round is no longer available.');
    navigate(`#overview?event=${fictionalEvent.id}`);
    navigate('#events?choose=1');
    expect(await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` })).toBeVisible();
    expect(screen.queryByText('Your last round is no longer available.')).not.toBeInTheDocument();
  });

  it('keeps one message, a Go to Events button and only the Events tab for an opened link to a gone event', async () => {
    saveScoreLocation(position);
    const services = fakePublicServices();
    vi.mocked(services.setup.load).mockRejectedValueOnce(new SessionExpiredError('This event is no longer available.'));
    navigate(`#events?event=${position.eventId}&round=${position.roundId}`);
    render(<App publicServices={services} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^This event is no longer available\.$/);
    expect(screen.getByRole('link', { name: 'Go to Events' })).toHaveAttribute('href', '#events?choose=1');
    expect(mainNavigation().getAllByRole('link').map((link) => link.textContent)).toEqual(['Events']);
    expect(loadScoreLocation().location).toBeNull();
  });

  it('keeps the event tabs for an opened link to a gone round in an event that is still there', async () => {
    navigate(`#events?event=${position.eventId}&round=${fictionalId(999)}`);
    render(<App publicServices={fakePublicServices()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^This round is no longer available\.$/);
    expect(screen.getByRole('link', { name: 'Go to Events' })).toBeVisible();
    expect(mainNavigation().getByRole('link', { name: 'Rounds' })).toHaveAttribute('href', `#rounds?event=${position.eventId}`);
  });

  it('keeps the lost-ball screen when the golfer taps Score hole for a round its event no longer has', async () => {
    saveScoreLocation({ ...position, roundId: fictionalId(999) });
    // The golfer opened Events themselves, so launch restored nothing; the Score hole tap is their own choice.
    navigate('#events?choose=1');
    render(<App publicServices={fakePublicServices()} />);
    await setupUser().click(await screen.findByRole('link', { name: /Score hole 2/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^This round is no longer available\.$/);
    expect(screen.getByRole('link', { name: 'Go to Events' })).toBeVisible();
    expect(window.location.hash).toContain(`round=${fictionalId(999)}`);
  });

  it('gives a restored event its tabs back after the golfer leaves the unavailable screen', async () => {
    const services = fakePublicServices();
    vi.mocked(services.setup.load).mockRejectedValueOnce(new SessionExpiredError('This event is no longer available.'));
    navigate(`#events?event=${position.eventId}&round=${position.roundId}`);
    render(<App publicServices={services} />);
    await screen.findByRole('alert');
    expect(mainNavigation().queryByRole('link', { name: 'Rounds' })).not.toBeInTheDocument();
    // The organizer restores the event; its next read succeeds.
    navigate('#events?choose=1');
    navigate(`#overview?event=${position.eventId}`);
    expect(await mainNavigation().findByRole('link', { name: 'Rounds' })).toHaveAttribute('href', `#rounds?event=${position.eventId}`);
    expect(mainNavigation().getByRole('link', { name: 'The group' })).toBeVisible();
  });

  it('does not erase a newer different-event scoring place when an old tab loses access', async () => {
    const newer = { ...position, eventId: fictionalId(1000), roundId: fictionalId(1001) };
    saveScoreLocation(newer);
    const services = fakePublicServices();
    vi.mocked(services.setup.load).mockRejectedValueOnce(new SessionExpiredError('Old event archived.'));
    navigate(`#events?event=${position.eventId}&round=${position.roundId}`);
    render(<App publicServices={services} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Old event archived.');
    expect(loadScoreLocation().location).toEqual(newer);
  });

  it('shows explicit recovery warnings when navigation storage is blocked while keeping scoring usable', async () => {
    const services = fakePublicServices();
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage blocked'); });
    navigate(`#events?event=${position.eventId}&round=${position.roundId}`);
    render(<App publicServices={services} />);
    try {
      await screen.findByRole('form', { name: 'Group 1 hole 1 entry' });
      expect(await screen.findByText(/scoring place could not be stored/)).toBeVisible();
      expect(screen.getByLabelText('Fictional Player 1 score')).toBeEnabled();
      expect(testServices?.session.initialize).not.toHaveBeenCalled();
    } finally { storage.mockRestore(); }
  });

  it.each(['tester', 'join'])('opens a legacy #%s link publicly and removes its secret without account work', async (page) => {
    const services = fakePublicServices();
    const secret = 'A'.repeat(43);
    window.history.replaceState(null, '', `#${page}?event=${fictionalEvent.id}&link=${fictionalId(801)}&token=${secret}`);
    render(<App publicServices={services} />);
    expect(await screen.findByRole('heading', { name: fictionalEvent.name })).toBeVisible();
    expect(window.location.hash).toBe(`#overview?event=${fictionalEvent.id}`);
    expect(window.location.href).not.toContain(secret);
    expect(document.body).not.toHaveTextContent(secret);
    expect(testServices?.session.initialize).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
  });

  it('publicly reads overall standings and winnings without exposing their configuration controls', async () => {
    const services = fakePublicServices();
    navigate(`#leaderboard?event=${fictionalEvent.id}`);
    render(<App publicServices={services} />);
    expect(await screen.findByRole('heading', { name: /not enabled/ })).toBeVisible();
    navigate(`#purse?event=${fictionalEvent.id}`);
    expect(await screen.findByRole('heading', { name: 'Event purse' })).toBeVisible();
    expect(services.purse.load).toHaveBeenCalledWith(fictionalEvent.id, expect.any(AbortSignal));
    expect(services.purse.save).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Save prize|Add prize|Save purse/ })).not.toBeInTheDocument();
    expect(testServices?.session.initialize).not.toHaveBeenCalled();
  });

  it('keeps Preview fictional and private/public service-free, with skip navigation and explicit event selection', async () => {
    const services = fakePublicServices();
    navigate('#preview?view=group');
    render(<App publicServices={services} />);
    expect(screen.getByRole('heading', { name: 'Meet the group.' })).toBeVisible();
    expect(services.events.list).not.toHaveBeenCalled();
    expect(testServices?.session.initialize).not.toHaveBeenCalled();
    const user = setupUser();
    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();
    await user.click(mainNavigation().getByRole('link', { name: 'Rounds' }));
    expect(await screen.findByRole('heading', { name: 'Choose an event' })).toBeVisible();
    expect(screen.queryByText('The Coastal Classic')).not.toBeInTheDocument();
  });

  it('shows the demo views as a segmented control with short labels and "Demo" names', () => {
    navigate('#preview?view=group');
    render(<App publicServices={fakePublicServices()} />);
    const tabs = within(screen.getByRole('navigation', { name: 'Fictional preview' })).getAllByRole('link');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Overview', 'Rounds', 'Group', 'Tilt']);
    expect(tabs.map((tab) => tab.getAttribute('aria-label'))).toEqual(['Demo overview', 'Demo rounds', 'Demo group', 'Demo Tilt']);
    expect(tabs.filter((tab) => tab.getAttribute('aria-current') === 'page').map((tab) => tab.textContent)).toEqual(['Group']);
    expect(screen.getByRole('navigation', { name: 'Fictional preview' })).toHaveClass('segmented');
  });

  it('rejects invalid score routes without requesting cards', async () => {
    const services = fakePublicServices();
    navigate('#events?event=bad&round=bad');
    render(<App publicServices={services} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid');
    expect(services.scores.load).not.toHaveBeenCalled();
    expect(services.setup.load).not.toHaveBeenCalled();
  });

  it('requires explicit organizer navigation before initializing identity and opens protected setup', async () => {
    const services = fakePublicServices();
    if (!testServices) throw new Error('Missing organizer fixture.');
    vi.mocked(testServices.events.capabilities).mockResolvedValue({ canCreateEvents: true, canManageCatalog: true });
    // Default user-event delays: the assertions below read state that settles a tick after the awaited request.
    const user = userEvent.setup();
    render(<App publicServices={services} />);
    await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` });
    await user.click(screen.getByRole('link', { name: 'Organizer tools' }));
    const open = await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` });
    expect(testServices.session.initialize).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(open).toHaveAttribute('href', `#organizer?event=${fictionalEvent.id}`);
    await user.click(open);
    expect(await screen.findByRole('heading', { name: 'Configure event setup' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open public scoreboard' })).toBeVisible();
  });

  it('keeps organizer catalogs restricted and signs out to the public chooser', async () => {
    const services = fakePublicServices();
    navigate('#events?catalog=courses');
    render(<App publicServices={services} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Catalog access is restricted');
    expect(testServices?.catalog.courses).not.toHaveBeenCalled();
    await setupUser().click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('link', { name: `Open ${fictionalEvent.name}` })).toBeVisible();
    expect(window.location.hash).toBe('#events?choose=1');
    expect(testServices?.session.signOut).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: /^Sign (in|out)$/ })).not.toBeInTheDocument();
  });

  it('keeps purse management in the organizer route rather than the unsigned public read adapter', async () => {
    const services = fakePublicServices();
    const purse = { load: vi.fn().mockResolvedValue(fictionalEventPurse()), save: vi.fn() };
    testServices = { ...service(), purse };
    navigate(`#organizer?event=${fictionalEvent.id}&view=purse`);
    render(<App publicServices={services} />);
    expect(await screen.findByRole('heading', { name: 'Event purse' })).toBeVisible();
    expect(purse.load).toHaveBeenCalledWith(fictionalEvent.id, expect.any(AbortSignal));
    expect(services.purse.load).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  it('processes the organizer identity callback instead of restoring public scoring over it', async () => {
    saveScoreLocation(position);
    window.history.replaceState(null, '', '/?event-auth=1#code=fictional&state=fictional');
    render(<App publicServices={fakePublicServices()} />);
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(testServices?.session.initialize).toHaveBeenCalledOnce();
    expect(window.location.hash).not.toContain('round=');
    expect(screen.queryByRole('form', { name: 'Group 2 hole 2 entry' })).not.toBeInTheDocument();
  });
});

describe('returning to the remembered place', () => {
  const onCards: SavedScoreLocation = { ...position, view: 'cards' };

  /** Makes the page look as if the browser reloaded it, or navigated to it fresh. */
  function launchedBy(type: NavigationTimingType) {
    const entry = { type, name: '', entryType: 'navigation', startTime: 0, duration: 0, toJSON: () => ({}) };
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([entry]);
  }
  afterEach(() => { vi.restoreAllMocks(); });

  it('treats a reload at the remembered place as a resume and opens Score for an unfinished group', async () => {
    launchedBy('reload');
    saveScoreLocation(onCards);
    // The address a reload or restored tab opens with: the remembered place, without the resume marker.
    window.history.replaceState(null, '', `/${scoreLocationHref(onCards)}`);
    render(<App publicServices={fakePublicServices()} />);
    expect(await screen.findByRole('form', { name: 'Group 2 hole 2 entry' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enter scores' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.location.hash).toBe(scoreLocationHref({ ...onCards, view: 'entry' }));
  });

  it('opens the remembered tab as named when it is a fresh navigation, such as a shortcut in a new tab', async () => {
    launchedBy('navigate');
    saveScoreLocation(onCards);
    window.history.replaceState(null, '', `/${scoreLocationHref(onCards)}`);
    render(<App publicServices={fakePublicServices()} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    expect(screen.getByRole('button', { name: 'Scorecards' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens a different tab than the remembered one as named', async () => {
    launchedBy('reload');
    saveScoreLocation(onCards);
    window.history.replaceState(null, '', `/${scoreLocationHref({ ...onCards, view: 'games' })}`);
    render(<App publicServices={fakePublicServices()} />);
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Games' })).toHaveAttribute('aria-pressed', 'true'); });
    expect(screen.getByRole('button', { name: 'Enter scores' })).toHaveAttribute('aria-pressed', 'false');
  });
});
