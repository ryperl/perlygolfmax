import { lazy, Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { PublicServices } from '../client/public-events';
import { createPublicServices } from '../client/public-events';
import { prefetchingSend } from '../client/first-events-page';
import { SessionExpiredError } from '../client/events';
import { readPublicApiUrl } from '../client/config';
import { sortRoundsByStartDate } from '../domain/event-schedule';
import type { EventWorkspace } from '../domain/setup';
import type { ScoreLocation } from '../domain/score-location';
import { groupStartingHole } from '../domain/round-navigation';
import { OwnerScoresView } from '../features/scoring';
import { roundToneFor } from '../features/round-theme';
import { QuickRoundView } from '../features/quick-round';
import { isEventTab, quickGamesHref, readEventRoute, readQuickGamesStep } from './navigation';
import { SavedEventPage } from './SavedEventPage';
import { PublicLeaderboardPage } from './PublicLeaderboardPage';
import { PublicEventDirectory } from './PublicEventDirectory';
import {
  clearScoreLocation, isResumeLink, loadScoreLocation, readScoreLocation, saveScoreLocation, scoreLocationHref,
} from './score-resume';
import { browserDotPresets } from './dot-presets';
import { LoadingGolfer } from '../features/loading';
import { rainDelayTitle, StatusPanel } from './StatusPanel';
import { recentQuickRoundSource } from './recent-quick-round-source';
import { createSharedTemplateCache } from './game-template-library';
const PublicPursePage = lazy(async () => ({ default: (await import('./PublicPursePage')).PublicPursePage }));
const PublicGroupPage = lazy(async () => ({ default: (await import('./PublicGroupPage')).PublicGroupPage }));

function configuration(): { readonly services?: PublicServices; readonly error?: string } {
  try {
    const url = readPublicApiUrl(import.meta.env);
    // The directory's first read may already be in flight from app launch; see first-events-page.
    return url ? { services: createPublicServices(url, prefetchingSend()) } : {};
  } catch {
    return { error: 'Public event service configuration is invalid. No saved data was loaded.' };
  }
}
const configured = configuration();
function subscribe(change: () => void) {
  window.addEventListener('hashchange', change);
  return () => { window.removeEventListener('hashchange', change); };
}
function route() { return readEventRoute(window.location.hash); }

interface PublicEventsPageProps {
  readonly services?: PublicServices | undefined;
  /** The app already shows the launch warning that the remembered place could not be read. */
  readonly restoreWarningShown?: boolean | undefined;
  /** The public service no longer serves this event, so the app stops linking its tabs to it. */
  readonly onEventGone?: ((eventId: string) => void) | undefined;
  /** True while the page shows the round that launch reopened on its own, before the golfer went anywhere else. */
  readonly launchRestoring?: boolean | undefined;
}

const directoryHash = '#events?choose=1';
const directoryRoute = readEventRoute(directoryHash);
const roundGoneMessage = 'This round is no longer available.';
const lastRoundGoneNotice = 'Your last round is no longer available.';

/** A message shown for one route, so navigating anywhere else drops it. */
interface RouteMessage {
  readonly route: string;
  readonly message: string;
}

/** A gone-round note for the Events list, remembering the route it was raised from. */
interface RedirectNotice extends RouteMessage {
  readonly from: string;
}

/**
 * Forgets the remembered scoring place when it sits in the gone event or round. Returns a warning when storage
 * could not be read or cleared; a newer place in another event is left alone.
 */
function forgetGonePlace(route: string): string | undefined {
  const saved = loadScoreLocation();
  const [, eventId, roundId] = route.split(':');
  if (!saved.location || saved.location.eventId !== eventId) return saved.error;
  if (roundId && saved.location.roundId !== roundId) return saved.error;
  return clearScoreLocation() ?? undefined;
}

function withWarning(message: string, warning: string | undefined): string {
  if (!warning) return message;
  return `${message} ${warning}`;
}

/** Replaces the address with the Events list, so Back does not return to the gone round. */
function replaceWithDirectory() {
  window.history.replaceState(null, '', `${window.location.pathname}${directoryHash}`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function PublicEventsPage({
  services: override, restoreWarningShown, onEventGone, launchRestoring = false,
}: PublicEventsPageProps) {
  const services = override ?? configured.services;
  const current = useSyncExternalStore(subscribe, route);
  const [unavailable, setUnavailable] = useState<RouteMessage>();
  const [redirectNotice, setRedirectNotice] = useState<RedirectNotice>();
  const showGone = useCallback((message: string, eventGone: boolean) => {
    const warning = forgetGonePlace(current);
    const [, eventId] = current.split(':');
    if (eventGone && eventId) onEventGone?.(eventId);
    // Launch reopened the last round on its own and it is still opening (the resume marker goes once the place is
    // recorded). The golfer did not ask for that round, so skip the dead end and show Events. A link they chose,
    // including the Score hole card, keeps the message.
    if (launchRestoring && isResumeLink(window.location.hash)) {
      setRedirectNotice({ route: directoryRoute, from: current, message: withWarning(lastRoundGoneNotice, warning) });
      replaceWithDirectory();
      return;
    }
    setUnavailable({ route: current, message: withWarning(message, warning) });
  }, [current, onEventGone, launchRestoring]);
  const ended = useCallback((message: string) => { showGone(message, true); }, [showGone]);
  const roundGone = useCallback(() => { showGone(roundGoneMessage, false); }, [showGone]);
  // The render that sets the note may still read the gone round's route; any other route means the golfer moved on.
  // Clearing during render (not in an effect) keeps the stale note from ever painting.
  const movedOn = redirectNotice !== undefined && current !== redirectNotice.route && current !== redirectNotice.from;
  if (movedOn) setRedirectNotice(undefined);
  // One source per services, so a directory read that stopped part way resumes from its checkpoint.
  const recentRounds = useMemo(() => {
    if (!services?.quickRounds) return undefined;
    return recentQuickRoundSource(services.events, services.quickRounds);
  }, [services]);
  // Read only when a Quick round's Games step asks, and once per page view.
  const sharedTemplates = useMemo(() => {
    const read = services?.quickRounds?.sharedTemplates;
    if (read === undefined) return undefined;
    return createSharedTemplateCache(read);
  }, [services]);
  if (!services) return <section><h1>Events</h1>
    <StatusPanel art="rain-delay" title={rainDelayTitle} message={'Event services are temporarily unavailable. '
      + 'Public scoring is not available in this build. Please try again later. The fictional Preview remains separate.'} />
  </section>;
  if (unavailable?.route === current) return <GoneScreen message={unavailable.message} />;
  const [kind, eventId, roundId] = current.split(':');
  if (kind === 'quick') return services.quickRounds
    ? <QuickRoundView key={current} client={services.quickRounds} scores={services.scores} eventId={eventId}
      presetStore={browserDotPresets} openGames={eventId !== undefined && readQuickGamesStep(window.location.hash)}
      recentRounds={recentRounds} sharedTemplates={sharedTemplates} />
    : <section><h1>Quick rounds unavailable</h1><p>This service does not support public Quick round setup.</p><a href="#events?choose=1">Choose an event</a></section>;
  if (kind === 'score' && eventId && roundId) return <PublicRoundPage key={`${eventId}:${roundId}`}
    services={services} eventId={eventId} roundId={roundId} onUnavailable={ended} onRoundGone={roundGone} />;
  if ((kind === 'leaderboard' || kind === 'event-skins') && eventId) return <PublicLeaderboardPage eventSkins={kind === 'event-skins'} client={services.leaderboard} eventId={eventId} onSessionExpired={ended} />;
  if (kind === 'purse' && eventId) return <Suspense fallback={<LoadingGolfer label="Loading winnings…" />}>
    <PublicPursePage client={services.purse} eventId={eventId} onSessionExpired={ended} />
  </Suspense>;
  if (kind === 'group' && eventId) return <Suspense fallback={<LoadingGolfer label="Loading group…" />}>
    <PublicGroupPage services={services} eventId={eventId} onUnavailable={ended} />
  </Suspense>;
  if (isEventTab(kind) && eventId) return <SavedEventPage client={services.setup} scores={services.scores}
    eventId={eventId} view={kind} onSessionExpired={ended} />;
  if (kind === 'event' && eventId) return <SavedEventPage client={services.setup} scores={services.scores}
    eventId={eventId} view="overview" onSessionExpired={ended} />;
  if (kind?.startsWith('invalid')) return <GoneScreen message="This event or round link is invalid." />;
  const notice = redirectNotice?.route === current ? redirectNotice.message : undefined;
  return <PublicEventDirectory key={current} services={services} restoreWarningShown={restoreWarningShown} notice={notice}
    selection={kind === 'select' && isEventTab(eventId) ? eventId : undefined} />;
}

/** A dead end with one way out: the event or round the address names is gone, or the link is broken. */
function GoneScreen({ message }: { readonly message: string }) {
  return <StatusPanel art="lost-ball" title="Lost ball" message={message}>
    <a className="button-link" href={directoryHash}>Go to Events</a>
  </StatusPanel>;
}

function PublicRoundPage({ services, eventId, roundId, onUnavailable, onRoundGone }: {
  readonly services: PublicServices; readonly eventId: string; readonly roundId: string;
  /** The event itself is gone. */
  readonly onUnavailable: (message: string) => void;
  /** The event is still there, but this round is not. */
  readonly onRoundGone: () => void;
}) {
  const [workspace, setWorkspace] = useState<EventWorkspace>();
  const [error, setError] = useState('');
  const [storageNotice, setStorageNotice] = useState('');
  const [blocked, setBlocked] = useState(false);
  const initial = useMemo(() => {
    const explicit = readScoreLocation(window.location.hash);
    const saved = loadScoreLocation();
    const remembered = saved.location?.eventId === eventId && saved.location.roundId === roundId ? saved.location : null;
    if (explicit?.eventId === eventId && explicit.roundId === roundId) {
      // Only a link marked as a resume may swap its tab for Score; any other link opens the tab it names.
      return { location: explicit, resumed: isResumeLink(window.location.hash) };
    }
    return { location: remembered, resumed: remembered !== null, error: saved.error };
  }, [eventId, roundId]);
  useEffect(() => {
    const controller = new AbortController();
    void services.setup.load(eventId, controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      if (!value.rounds.some((round) => round.id === roundId)) {
        onRoundGone();
        return;
      }
      setWorkspace(value);
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (failure instanceof SessionExpiredError) onUnavailable(failure.message);
      else setError(failure instanceof Error ? failure.message : 'Could not load this round. Try again when connected.');
    });
    return () => { controller.abort(); };
  }, [services, eventId, roundId, onUnavailable, onRoundGone]);
  const remember = useCallback((location: ScoreLocation) => {
    const saved = { version: 1 as const, eventId, roundId, ...location };
    const notice = saveScoreLocation(saved);
    setStorageNotice(notice ?? '');
    window.history.replaceState(null, '', `${window.location.pathname}${scoreLocationHref(saved)}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }, [eventId, roundId]);
  const selected = workspace?.rounds.find((round) => round.id === roundId);
  const defaultLocation: ScoreLocation | undefined = selected?.groups[0] && selected.teeProfile.holes[0]
    ? { groupNumber: selected.groups[0].number, holeNumber: groupStartingHole(selected.groups[0], selected.teeProfile.holes) ?? selected.teeProfile.holes[0].number, view: 'entry' } : undefined;
  return <section>
    {(storageNotice || initial.error) && <p role="status">{storageNotice || initial.error}</p>}
    {error && <StatusPanel art="rain-delay" title={rainDelayTitle} message={error} />}
    {!workspace && !error && <LoadingGolfer label="Loading saved round…" />}
    {workspace && <>
      {workspace.quickRound && services.quickRounds && <a aria-disabled={blocked} href={blocked ? undefined : `#events?event=${eventId}&quick=1`}
        onClick={(event) => { if (blocked) event.preventDefault(); }}>Edit Quick round setup & games</a>}
      <OwnerScoresView client={services.scores} eventId={eventId} roundId={roundId} presetStore={browserDotPresets}
        roundTone={roundToneFor(roundId, workspace.rounds)}
        gamesEditHref={(round) => round.quickRound === true && services.quickRounds ? quickGamesHref(eventId) : undefined}
        onNavigationBlockedChange={setBlocked}
        roundPicker={
          <label>Round<select aria-label="Round" value={roundId} disabled={blocked} onChange={(event) => {
            if (blocked) return;
            window.location.hash = `#events?event=${eventId}&round=${event.target.value}`;
          }}>{sortRoundsByStartDate(workspace.rounds).map((round) => <option key={round.id} value={round.id}>{round.name}</option>)}</select></label>}
        initialLocation={initial.location ?? defaultLocation} openScoreOnResume={initial.resumed}
        loadingIndicator={<LoadingGolfer label="Loading scorecards…" />}
        onLocationChange={remember} onSessionExpired={onUnavailable} />
    </>}
  </section>;
}
