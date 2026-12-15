import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { EventsView } from '../features/events';
import type { EventsState } from '../features/events';
import type { EventsClient } from '../client/events';
import { EventChangedError, SessionExpiredError } from '../client/events';
import { eventDirectoryFailure, loadEventDirectory } from '../client/event-directory';
import type { EventDirectoryProgress } from '../client/event-directory';
import { sortEventsByStartDate } from '../domain/event-schedule';
import { earlierEventSource, type DirectoryCheckpoint } from './earlier-event-source';
import type { EventStatus } from '../domain/events';
import type { EventSession } from '../client/identity';
import { configuredEventServices } from './event-services';
import type { CatalogClient } from '../client/catalog';
import type { SetupClient } from '../client/setup';
import type { ScoresClient } from '../client/scoring';
import type { EventLeaderboardClient } from '../client/event-leaderboard';
import { CoursesCatalog, PlayersCatalog } from '../features/catalog';
import { EventWorkspaceView } from '../features/setup';
import { OwnerRoundScoresPage } from './OwnerRoundScoresPage';
import { eventTabHref, isEventTab, readEventRoute, readSetupFocus } from './navigation';
import { LoadingGolfer } from '../features/loading';
import { browserDotPresets } from './dot-presets';
import { SavedEventPage } from './SavedEventPage';
import { EventLeaderboardPage } from './EventLeaderboardPage';
import type { PurseClient } from '../client/purse';
import type { AdmissionsClient } from '../client/admission';
import { clearInvitationReturn } from '../client/invitation-return';
import type { TesterAccessClient } from '../client/test-access';
import type { RoundCorrectionsClient } from '../client/round-corrections';
import type { EventAdministrationClient } from '../client/event-administration';
import type { GameTemplateClient } from '../client/game-templates';
import { createGameTemplateCache } from './game-template-library';
import { ArchivedEventDeletion, QuickRoundAdministration } from '../features/event-administration';
const PursePage = lazy(async () => ({ default: (await import('./PursePage')).PursePage }));
const JoinEventPage = lazy(async () => ({ default: (await import('./JoinEventPage')).JoinEventPage }));
const PlayerAccessPage = lazy(async () => ({ default: (await import('./PlayerAccessPage')).PlayerAccessPage }));
const TesterEntry = lazy(async () => ({ default: (await import('../features/test-access')).TesterEntry }));

interface AccountPlacement {
  readonly onSignedOut?: (() => void) | undefined;
  readonly accountHost?: HTMLElement | null;
  readonly preview?: boolean;
}

export function ConfiguredEventsPage(props: AccountPlacement) {
  return <EventsPage {...configuredEventServices} {...props} />;
}

export interface EventServices {
  readonly administration?: EventAdministrationClient;
  readonly corrections?: RoundCorrectionsClient;
  readonly session: EventSession;
  readonly events: EventsClient;
  readonly catalog: CatalogClient;
  readonly setup: SetupClient;
  readonly scores: ScoresClient;
  readonly leaderboard?: EventLeaderboardClient;
  readonly purse?: PurseClient;
  readonly admissions?: AdmissionsClient;
  readonly testerAccess?: TesterAccessClient;
  readonly gameTemplates?: GameTemplateClient;
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => { window.removeEventListener('hashchange', onChange); };
}
function getRoute() { return readEventRoute(window.location.hash); }

export function EventsPage({ services, configurationError, onSignedOut, accountHost, preview = false }: {
  readonly services: EventServices | undefined;
  readonly configurationError?: string;
} & AccountPlacement) {
  const route = useSyncExternalStore(subscribe, getRoute);
  const testerMode = route.startsWith('tester:') || route === 'invalid-tester';
  const testerCredential = useMemo(() => {
    const [kind, eventId, linkId, token] = route.split(':');
    return kind === 'tester' && eventId && linkId && token ? { eventId, linkId, token } : undefined;
  }, [route]);
  const privateScope = useMemo(() => ({ services, preview, testerMode }), [services, preview, testerMode]);
  const [loadedScope, setLoadedScope] = useState<object>();
  const [admissionRevision, setAdmissionRevision] = useState(0);
  const [state, setState] = useState<EventsState>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [administrationBusy, setAdministrationBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<EventStatus>('active');
  const [identity, setIdentity] = useState<{ readonly services: EventServices; readonly signedIn: boolean }>();
  const [identityFailure, setIdentityFailure] = useState<EventServices>();
  const [accountNotice, setAccountNotice] = useState('');
  const request = useRef<AbortController | null>(null);
  const directoryProgress = useRef<EventDirectoryProgress | undefined>(undefined);
  // Directory pages read by "Copy from an earlier event", kept so a failed read resumes instead of starting
  // over. Reset with the main directory progress, so pages and cursors never carry over to another session or scope.
  const previousDirectory = useRef<DirectoryCheckpoint>({});
  const pendingCreate = useRef<{ readonly name: string; readonly id: string } | null>(null);
  const mounted = useRef(false);
  const running = useRef(false);
  const signedOutHandler = useRef(onSignedOut);
  useEffect(() => { signedOutHandler.current = onSignedOut; }, [onSignedOut]);

  useEffect(() => {
    mounted.current = true;
    setIdentityFailure(undefined);
    setAccountNotice('');
    const controller = new AbortController();
    request.current = controller;
    running.current = false;
    pendingCreate.current = null;
    directoryProgress.current = undefined;
    previousDirectory.current = {};
    if (testerMode) {
      setIdentity(undefined);
      setBusy(false);
      setState({ kind: 'loading' });
    } else if (services) {
      void services.session.initialize().then((signedIn) => {
        if (!controller.signal.aborted) {
          setIdentity({ services, signedIn });
          setBusy(false);
          setNotice('');
          setAccountNotice('');
          setView('active');
          setState(signedIn ? { kind: 'loading' } : { kind: 'signed-out' });
        }
      })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            setBusy(false);
            setState(error instanceof SessionExpiredError
              ? { kind: 'signed-out', message: error.message }
              : { kind: 'error', message: 'Could not connect to your event services. No saved data was loaded.' });
            if (error instanceof SessionExpiredError) {
              setIdentity({ services, signedIn: false });
              setAccountNotice(error.message);
              signedOutHandler.current?.();
            } else {
              setIdentityFailure(services);
              setAccountNotice('Could not check your account. Try again.');
            }
          }
        });
    }
    return () => { mounted.current = false; controller.abort(); request.current?.abort(); };
  }, [services, testerMode]);

  useEffect(() => {
    if (!services || identity?.services !== services || !identity.signedIn || preview || testerMode) return;
    setView('active');
    setState({ kind: 'loading' });
    directoryProgress.current = undefined;
    previousDirectory.current = {};
    const controller = new AbortController();
    request.current = controller;
    void services.events.capabilities(controller.signal).then(async (capabilities) => {
      controller.signal.throwIfAborted();
      const page = await loadEventDirectory(services.events, controller.signal, 'active',
        (progress) => { directoryProgress.current = progress; });
      if (!controller.signal.aborted) {
        setLoadedScope(privateScope);
        setState({ kind: 'ready', capabilities, page });
      }
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (error instanceof SessionExpiredError) {
        setIdentity({ services, signedIn: false });
        setState({ kind: 'signed-out', message: error.message });
        setAccountNotice(error.message);
        signedOutHandler.current?.();
      } else setState({ kind: 'error', message: eventDirectoryFailure(error) });
    });
    return () => { controller.abort(); };
  }, [services, identity, preview, privateScope, admissionRevision, testerMode]);

  function expire(message: string) {
    if (services) setIdentity({ services, signedIn: false });
    setState({ kind: 'signed-out', message });
    setAccountNotice(message);
    signedOutHandler.current?.();
  }

  async function run(operation: (service: EventServices, signal: AbortSignal) => Promise<void>) {
    if (!services || running.current) return false;
    running.current = true;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setNotice('');
    setAccountNotice('');
    try {
      await operation(services, controller.signal);
      return mounted.current && !controller.signal.aborted;
    }
    catch (error) {
      if (mounted.current && !controller.signal.aborted) {
        if (error instanceof SessionExpiredError) expire(error.message);
        else if (error instanceof EventChangedError) setNotice(error.message);
        else setNotice('The operation failed and saving was not confirmed. Your draft is kept. Refresh before retrying.');
      }
      return false;
    } finally {
      if (mounted.current && !controller.signal.aborted) {
        running.current = false;
        setBusy(false);
      }
    }
  }

  function signOut() {
    void run(async ({ session }, signal) => {
      if (services) setIdentity({ services, signedIn: false });
      setState({ kind: 'signed-out' });
      signedOutHandler.current?.();
      try { await session.signOut(); }
      catch {
        if (!signal.aborted) setAccountNotice('Sign-out did not complete. The identity-provider session may still be active.');
      }
    });
  }

  const signedIn = services && identity?.services === services && identity.signedIn;
  // One template cache per signed-in session: signing out (or in as someone else) starts a fresh one, and
  // nothing is read until a game form asks.
  const templateCache = useMemo(() => {
    if (!signedIn || !services.gameTemplates) return undefined;
    return createGameTemplateCache(services.gameTemplates);
  }, [services, signedIn]);
  const checkingAccount = services && identity?.services !== services;
  const retryAccount = services && identityFailure === services;
  const account = <div className="account-control">
    <button disabled={!services || busy || (checkingAccount && !retryAccount)}
      onClick={signedIn ? signOut : () => {
        void run(async (service, signal) => {
          try {
            if (checkingAccount) {
              const signedIn = await service.session.initialize();
              if (!signal.aborted) {
                setIdentity({ services: service, signedIn });
                setState(signedIn ? { kind: 'loading' } : { kind: 'signed-out' });
              }
            } else await service.session.signIn();
          }
          catch (error) {
            if (error instanceof SessionExpiredError) throw error;
            if (!signal.aborted) {
              if (checkingAccount) setIdentityFailure(service);
              setAccountNotice(checkingAccount ? 'Could not check your account. Try again.' : 'Sign-in did not complete. Please try again.');
            }
          }
        });
      }}>{signedIn ? 'Sign out' : checkingAccount ? retryAccount ? 'Retry account' : 'Checking account…' : 'Sign in'}</button>
    {!services && <span className="account-hint">Sign-in unavailable</span>}
    {accountNotice && <p role="status">{accountNotice}</p>}
  </div>;
  const accountControl = accountHost ? createPortal(account, accountHost) : account;

  if (testerMode) {
    if (!testerCredential) return <p role="alert">This tester link is invalid. Ask the organizer for a new private link.</p>;
    if (!services?.testerAccess) return <p role="alert">Tester score entry is not configured in this connection.</p>;
    return <Suspense fallback={<LoadingGolfer label="Loading tester score entry…" />}>
      <TesterEntry key={`${testerCredential.eventId}:${testerCredential.linkId}:${testerCredential.token}`}
        client={services.testerAccess} credential={testerCredential} onExit={() => {
          window.history.replaceState(null, '', `${window.location.pathname}#events`);
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        }} />
    </Suspense>;
  }
  if (preview) return accountControl;

  if (services && (route.startsWith('join:') || route === 'invalid-invitation')) {
    const [, eventId, inviteId, token] = route.split(':');
    return <>{accountControl}
      {route === 'invalid-invitation' || !eventId || !inviteId
        ? <p role="alert">This invitation link is invalid. Ask the organizer for a new private link.</p>
        : services.admissions ? <Suspense fallback={<LoadingGolfer label="Loading invitation…" />}>
          <JoinEventPage key={`${eventId}:${inviteId}`} client={services.admissions} eventId={eventId}
            inviteId={inviteId} token={token} signedIn={Boolean(signedIn)} onSessionExpired={expire}
            onClaimed={(claimed) => {
              if (claimed !== inviteId) throw new Error('The invitation response did not confirm this link.');
              window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#join?${new URLSearchParams({ event: eventId, claim: inviteId }).toString()}`);
              clearInvitationReturn();
              window.dispatchEvent(new HashChangeEvent('hashchange'));
            }} onApproved={() => { setState({ kind: 'loading' }); setAdmissionRevision((value) => value + 1); }} />
        </Suspense> : <p role="alert">Player invitations are unavailable in this connection.</p>}
    </>;
  }

  if (services && identity?.services !== services && !retryAccount) {
    return <>{accountControl}<LoadingGolfer label="Loading your events…" /></>;
  }
  if (services && state.kind === 'ready' && loadedScope !== privateScope) {
    return <>{accountControl}<LoadingGolfer label="Loading your events…" /></>;
  }
  if (services && state.kind === 'ready' && route) {
    const [kind, eventId] = route.split(':');
    // Setup reads its first step once, when it opens; an Edit games link asks for the Games step.
    const setupFocus = readSetupFocus(window.location.hash);
    return <>{accountControl}<section>
      {(kind === 'courses' || kind === 'players') && <nav className="event-actions" aria-label="Saved event navigation">
        <a className="pill-link" href="#organizer">Organizer events</a>
        {state.capabilities.canManageCatalog && <>
          <a className="pill-link" href="#events?catalog=courses">Course catalog</a>
          <a className="pill-link" href="#events?catalog=players">Player catalog</a>
        </>}
      </nav>}
      {route === 'invalid-score' ? <p role="alert">Invalid event or round identifier. No score request was made.</p>
        : route === 'invalid-event' ? <p role="alert">Invalid event identifier. Choose an event from Events.</p>
        : kind === 'select' && isEventTab(eventId) ? <section>
          <h1>Choose an event</h1>
          <p>Open a saved event to view its {eventId === 'group' ? 'group' : eventId}. No event is selected automatically.</p>
          <ul className="round-list">{state.page.events.map((event) => <li className="panel" key={event.id}>
            <a href={eventTabHref(eventId, event.id)}>{event.name}</a>
          </li>)}</ul>
          {state.page.events.length === 0 && <p>No events are available.</p>}
          <a href="#events">Browse your events</a>
        </section>
        : kind === 'access' && eventId ? services.admissions
          ? <Suspense fallback={<LoadingGolfer label="Loading player access…" />}>
            <PlayerAccessPage key={eventId} eventId={eventId} client={services.admissions}
              testerAccess={services.testerAccess} onSessionExpired={expire} />
          </Suspense> : <p role="alert">Player invitations are unavailable in this connection.</p>
        : kind === 'purse' && eventId ? services.purse
          ? <Suspense fallback={<LoadingGolfer label="Loading prize view…" />}>
            <PursePage key={eventId} eventId={eventId} client={services.purse} onSessionExpired={expire} />
          </Suspense>
          : <p role="alert">Prize plans are unavailable in this connection. No prize data was loaded.</p>
        : (kind === 'leaderboard' || kind === 'event-skins') && eventId ? services.leaderboard
          ? <EventLeaderboardPage eventSkins={kind === 'event-skins'} key={eventId} eventId={eventId} client={services.leaderboard} onSessionExpired={expire} />
          : <p role="alert">Overall results are unavailable in this connection. No scores were loaded.</p>
        : isEventTab(kind) && eventId ? <SavedEventPage key={eventId} eventId={eventId} view={kind}
          client={services.setup} scores={services.scores} onSessionExpired={expire}
          catalog={state.capabilities.canManageCatalog && state.capabilities.playerHandicapUpdatesSupported === true ? services.catalog : undefined} />
        : route.startsWith('score:') ? <OwnerRoundScoresPage key={eventId} eventId={route.split(':')[1] ?? ''} roundId={route.split(':')[2] ?? ''}
          setup={services.setup} scores={services.scores} corrections={services.corrections} onSessionExpired={expire}
          canEditSetup={state.capabilities.canManageCatalog} />
        : route.startsWith('event:') ? <EventWorkspaceView key={route} eventId={route.slice(6)}
        canManageCatalog={state.capabilities.canManageCatalog} setup={services.setup} catalog={services.catalog}
        scores={services.scores} onSessionExpired={expire} presetStore={browserDotPresets}
        templateLibrary={state.capabilities.gameTemplatesSupported === true
          ? templateCache?.(route.slice(6)) : undefined}
        initialStep={setupFocus.step} initialRoundId={setupFocus.roundId}
        earlierEvents={earlierEventSource(services.events, services.setup, state.page.events, view,
          previousDirectory.current)} />
        : state.capabilities.canManageCatalog
          ? route === 'courses' ? <CoursesCatalog client={services.catalog} /> : <PlayersCatalog client={services.catalog} />
          : <p role="alert">Catalog access is restricted to the bootstrapped organizer. Event ownership does not grant catalog access.</p>}
      <p role="status">{notice}</p>
    </section></>;
  }

  function reloadDirectory(restart = false) {
    void run(async (service, signal) => {
      const signedIn = await service.session.initialize();
      signal.throwIfAborted();
      if (!signedIn) {
        setIdentity({ services: service, signedIn: false });
        setState({ kind: 'signed-out' });
        signedOutHandler.current?.();
        return;
      }
      if (identity?.services !== service || !identity.signedIn) {
        setIdentity({ services: service, signedIn: true });
        setState({ kind: 'loading' });
        return;
      }
      const capabilities = await service.events.capabilities(signal);
      const resume = !restart && state.kind === 'error' ? directoryProgress.current : undefined;
      if (!resume) directoryProgress.current = undefined;
      setState({ kind: 'loading' });
      try {
        const page = await loadEventDirectory(service.events, signal, view,
          (progress) => { directoryProgress.current = progress; }, resume);
        if (!signal.aborted) {
          setLoadedScope(privateScope);
          setState({ kind: 'ready', capabilities, page });
        }
      } catch (error) {
        if (error instanceof SessionExpiredError) throw error;
        if (!signal.aborted) setState({ kind: 'error', message: eventDirectoryFailure(error) });
      }
    });
  }

  const administration = state.kind === 'ready' && state.capabilities.canManageCatalog
    && state.capabilities.eventAdministrationSupported === true ? services?.administration : undefined;
  return <>{accountControl}<EventsView
    eventHref={(event) => `#organizer?event=${event.id}`}
    loadingIndicator={<LoadingGolfer label="Loading your events… All pages must load before date order is available." />}
    state={services ? state : { kind: 'unconfigured', message: configurationError
      ? 'The organizer workspace is temporarily unavailable. Please try again later.'
      : 'Organizer sign-in is not available in this build.' }}
    busy={busy || administrationBusy} notice={notice} view={view}
    renderArchivedDeletion={(event) => administration ? <ArchivedEventDeletion client={administration} event={event}
      disabled={busy} onBusyChange={setAdministrationBusy} onDeleted={() => {
        setState((previous) => previous.kind === 'ready' ? { ...previous, page: { ...previous.page,
          events: previous.page.events.filter((entry) => entry.id !== event.id) } } : previous);
        setNotice('Event permanently deleted.');
      }} /> : null}
    onReload={() => { reloadDirectory(); }}
    onRestart={() => { reloadDirectory(true); }}
    onCreate={(name) => {
      if (state.kind !== 'ready') return Promise.resolve(false);
      return run(async (service, signal) => {
        if (pendingCreate.current?.name !== name) pendingCreate.current = { name, id: crypto.randomUUID() };
        const saved = await service.events.create(name, pendingCreate.current.id, signal);
        if (!signal.aborted) {
          pendingCreate.current = null;
          setState({ ...state, page: { events: sortEventsByStartDate([
            ...(saved.status === view ? [saved] : []),
            ...state.page.events.filter((event) => event.id !== saved.id),
          ]) } });
          setNotice(saved.status === 'archived' ? 'The previously saved event is now archived. Find it in Archived events.' : 'Event saved.');
        }
      });
    }}
    onViewChange={(status) => { void run(async (service, signal) => {
      if (state.kind !== 'ready') return;
      setView(status);
      setState({ kind: 'loading' });
      directoryProgress.current = undefined;
    previousDirectory.current = {};
      try {
        const page = await loadEventDirectory(service.events, signal, status,
          (progress) => { directoryProgress.current = progress; });
        if (!signal.aborted) setState({ ...state, page });
      } catch (error) {
        if (error instanceof SessionExpiredError) throw error;
        if (!signal.aborted) setState({ kind: 'error', message: eventDirectoryFailure(error) });
      }
    }); }}
    onStatusChange={(event, status) => { void run(async (service, signal) => {
      if (state.kind !== 'ready') return;
      await service.events.setStatus(event, status, signal);
      if (!signal.aborted) {
        setState({ ...state, page: {
          ...state.page, events: state.page.events.filter((item) => item.id !== event.id),
        } });
        setNotice(status === 'archived' ? 'Event archived. Its data was preserved.' : 'Event restored to Active events.');
      }
    }); }}
  />
    {administration && <QuickRoundAdministration client={administration} />}
  </>;
}
