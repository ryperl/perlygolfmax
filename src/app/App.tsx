import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { demoTrip } from '../demo/trip';
import { GroupView, RoundsView, TripOverview } from '../features/trip';
import {
  eventTabHref, isOrganizerRoute, navigation, opensPublicDirectory, readEventRoute, readPage, readPreviewTab, readSelectedEvent,
} from './navigation';
import type { PublicServices } from '../client/public-events';
import { isUuid } from '../contracts/events';
import { loadScoreLocation, readScoreLocation, sameScoreLocation, scoreLocationHref } from './score-resume';
import type { SavedScoreLocation } from '../domain/score-location';
import { AppErrorBoundary } from './AppErrorBoundary';
import { BuildVersion } from './BuildVersion';
import { LoadingGolfer } from '../features/loading';
import { readPublicApiUrl } from '../client/config';
import { prefetchFirstEventsPage } from '../client/first-events-page';
// Shared scoring styles must load before either lazy public or organizer route.
import '../features/scoring/scoring.css';
const EventsPage = lazy(async () => {
  const module = await import('./EventsPage');
  return { default: module.ConfiguredEventsPage };
});
const PublicEventsPage = lazy(async () => ({ default: (await import('./PublicEventsPage')).PublicEventsPage }));
const TiltPreviewPage = lazy(async () => ({ default: (await import('./TiltPreviewPage')).TiltPreviewPage }));

function subscribeToNavigation(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => { window.removeEventListener('hashchange', onChange); };
}

function getHash() { return window.location.hash; }

function legacyPublicRoute(hash: string): string | null {
  const page = hash.slice(1).split('?')[0];
  if (page !== 'tester' && page !== 'join') return null;
  const values = new URLSearchParams(hash.split('?')[1] ?? '').getAll('event');
  return values.length === 1 && isUuid(values[0]) ? `#overview?event=${values[0]}` : '#events?choose=1';
}

/**
 * A reload, or the browser restoring a tab, reopens the address the golfer was on. A fresh navigation to the same
 * address (such as a tab shortcut opened in a new tab) is an explicit choice of tab and is not a resume.
 */
function isReloadOrRestore(): boolean {
  const entry: unknown = performance.getEntriesByType('navigation')[0];
  if (typeof entry !== 'object' || entry === null || !('type' in entry)) return false;
  return entry.type === 'reload' || entry.type === 'back_forward';
}

function isLaunchAtRememberedPlace(location: SavedScoreLocation | null): location is SavedScoreLocation {
  if (!location) return false;
  if (!isReloadOrRestore()) return false;
  const opened = readScoreLocation(getHash());
  return opened !== null && sameScoreLocation(opened, location);
}

function initialNavigation() {
  const saved = loadScoreLocation();
  const legacy = legacyPublicRoute(getHash());
  let restored = false;
  if (legacy) {
    const eventId = readSelectedEvent(legacy);
    restored = saved.location?.eventId === eventId;
    const destination = saved.location && restored ? scoreLocationHref(saved.location, { resume: true }) : legacy;
    window.history.replaceState(null, '', `${window.location.pathname}${destination}`);
  } else if ((!getHash() || getHash() === '#' || getHash() === '#events')
    && !isOrganizerRoute(getHash(), window.location.search) && saved.location) {
    restored = true;
    window.history.replaceState(null, '', `${window.location.pathname}${scoreLocationHref(saved.location, { resume: true })}`);
  } else if (isLaunchAtRememberedPlace(saved.location)) {
    // A reload or a restored tab at the golfer's own place is a return to scoring, like opening the app.
    restored = true;
    window.history.replaceState(null, '', `${window.location.pathname}${scoreLocationHref(saved.location, { resume: true })}`);
  }
  // The route launch reopened on its own, as opposed to one the golfer chose (such as the Score hole card).
  const restoredRoute = restored ? readEventRoute(getHash()) : null;
  return { eventId: readSelectedEvent(getHash()), error: saved.error, restoredRoute };
}

/**
 * Starts the directory's first events request while the page code downloads. Only the configured public
 * service is prefetched; injected test services and other launch routes make no extra request.
 */
function prefetchDirectoryAtLaunch(publicServices: PublicServices | undefined) {
  if (publicServices || !opensPublicDirectory(getHash(), window.location.search)) return;
  try {
    const apiUrl = readPublicApiUrl(import.meta.env);
    if (apiUrl) prefetchFirstEventsPage(apiUrl);
  } catch {
    // An invalid configuration is reported by the public page itself; launch stays quiet.
  }
}

export function App({ publicServices }: { readonly publicServices?: PublicServices | undefined } = {}) {
  const [initial] = useState(() => {
    const launch = initialNavigation();
    prefetchDirectoryAtLaunch(publicServices);
    return launch;
  });
  const [selectedEvent, setSelectedEvent] = useState(initial.eventId);
  const subscribe = useCallback((onChange: () => void) => subscribeToNavigation(() => {
    const eventId = readSelectedEvent(getHash());
    if (eventId) setSelectedEvent(eventId);
    onChange();
  }), []);
  const hash = useSyncExternalStore(subscribe, getHash);
  // An event the public service no longer serves, and the route where that was found. Its Overview, Rounds and Group
  // tabs would only lead back to the same dead end, so they are hidden on that route. Any other route forgets it, so
  // an event an organizer restores gets its tabs back; a page that finds it still gone marks it again.
  const [goneEvent, setGoneEvent] = useState<{ readonly eventId: string; readonly route: string } | null>(null);
  const forgetGoneEvent = useCallback((eventId: string) => {
    setGoneEvent({ eventId, route: readEventRoute(getHash()) });
    setSelectedEvent((current) => {
      if (current === eventId) return null;
      return current;
    });
  }, []);
  // Launch restoration lasts only until the golfer goes anywhere else.
  const [launchRoute, setLaunchRoute] = useState(initial.restoredRoute);
  const eventRoute = readEventRoute(hash);
  if (launchRoute !== null && eventRoute !== launchRoute) setLaunchRoute(null);
  const page = readPage(hash, window.location.search);
  const organizer = isOrganizerRoute(hash, window.location.search);
  const activePage = readEventRoute(hash).startsWith('score:') ? 'rounds' : page === 'organizer' ? 'events' : page;
  const routeIdentity = `${page}:${readEventRoute(hash)}`;
  const eventInRoute = readSelectedEvent(hash);
  const activeEvent = eventInRoute ?? selectedEvent;
  const previewTab = readPreviewTab(hash);
  const eventTabsHidden = goneEvent !== null && goneEvent.route === eventRoute && activeEvent === goneEvent.eventId;
  const visibleNavigation = eventTabsHidden ? navigation.filter((item) => item.id === 'events') : navigation;
  const mainRef = useRef<HTMLElement>(null);
  const previousPage = useRef(routeIdentity);
  const [accountHost, setAccountHost] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const destination = legacyPublicRoute(hash);
    if (!destination) return;
    window.history.replaceState(null, '', `${window.location.pathname}${destination}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }, [hash]);
  useEffect(() => {
    const label = page === 'organizer' ? 'Organizer tools' : activePage === 'event-skins' ? 'Event-wide skins' : activePage === 'preview' ? 'Preview' : activePage === 'leaderboard' ? 'Overall leaderboard'
      : activePage === 'purse' ? 'Purse and winnings' : activePage === 'access' ? 'Player access'
        : activePage === 'join' ? 'Join event' : activePage === 'tester' ? 'Tester score entry'
          : navigation.find((item) => item.id === activePage)?.label ?? 'Events';
    document.title = `${label} | Perly Golf Max`;
    if (previousPage.current !== routeIdentity) {
      mainRef.current?.focus();
      previousPage.current = routeIdentity;
    }
  }, [hash, activePage, page, routeIdentity]);
  const clearSelection = useCallback(() => {
    setSelectedEvent(null);
    window.location.hash = '#events?choose=1';
  }, []);

  return (
    <div className="app">
      <a className="skip-link" href="#main-content" onClick={(event) => {
        event.preventDefault();
        mainRef.current?.focus();
      }}>Skip to content</a>
      <header className="site-header" aria-label="Site header">
        <a className="brand" href="#events?choose=1" aria-label="Perly Golf Max home">
          <span className="brand-mark" aria-hidden="true">P<span>↗</span></span>
          <span>PERLY <span className="brand-secondary">GOLF MAX</span></span>
        </a>
        <div className="header-account" ref={setAccountHost}>
          <span className="edition">The trip companion</span>
          <a href={organizer ? '#events?choose=1' : '#organizer'}>{organizer ? 'Public scoreboard' : 'Organizer tools'}</a>
        </div>
      </header>
      {page === 'preview' && <div className="demo-banner"><span className="demo-dot" aria-hidden="true" /><strong>Demo clubhouse</strong><span>Fictional data. Nothing here is saved or synced.</span></div>}
      {page !== 'tester' && <nav className="navigation" aria-label="Main navigation">
        {visibleNavigation.map((item) => (
          <a href={item.id === 'events' ? '#events?choose=1' : eventTabHref(item.id, activeEvent)} key={item.id} aria-current={activePage === item.id ? 'page' : undefined}>{item.label}</a>
        ))}
      </nav>}
      <main id="main-content" ref={mainRef} tabIndex={-1}>
        {initial.error && <p role="status">{initial.error}</p>}
        <AppErrorBoundary resetKey={hash}>
          <Suspense fallback={page === 'preview' ? null : <LoadingGolfer label="Loading event screen…" />}>
            {organizer ? <EventsPage onSignedOut={clearSelection} accountHost={accountHost} />
              : page !== 'preview' ? <PublicEventsPage services={publicServices} restoreWarningShown={Boolean(initial.error)}
                onEventGone={forgetGoneEvent} launchRestoring={launchRoute !== null && eventRoute === launchRoute} />
                : null}
          </Suspense>
          {page === 'preview' && <>
            {/* Short visible labels fit the segmented control at 320px; the names keep "Demo" for context. */}
            <nav className="segmented preview-tabs" aria-label="Fictional preview">
              <a href="#preview" aria-label="Demo overview"
                aria-current={previewTab === 'overview' ? 'page' : undefined}>Overview</a>
              <a href="#preview?view=rounds" aria-label="Demo rounds"
                aria-current={previewTab === 'rounds' ? 'page' : undefined}>Rounds</a>
              <a href="#preview?view=group" aria-label="Demo group"
                aria-current={previewTab === 'group' ? 'page' : undefined}>Group</a>
              <a href="#preview?view=tilt" aria-label="Demo Tilt"
                aria-current={previewTab === 'tilt' ? 'page' : undefined}>Tilt</a>
            </nav>
            {previewTab === 'overview' && <TripOverview trip={demoTrip} />}
            {previewTab === 'rounds' && <RoundsView rounds={demoTrip.rounds} />}
            {previewTab === 'group' && <GroupView golfers={demoTrip.golfers} />}
            {previewTab === 'tilt' && <Suspense fallback={<LoadingGolfer label="Loading Tilt demo…" />}>
              <TiltPreviewPage />
            </Suspense>}
          </>}
        </AppErrorBoundary>
      </main>
      <footer className="site-footer">
        <div className="site-footer-brand">
          <span>PERLY GOLF MAX</span>
          <span className="site-footer-tagline">We deliver happy!</span>
        </div>
        <p>Built for the trip. Still finding its swing. <BuildVersion /></p>
      </footer>
    </div>
  );
}
