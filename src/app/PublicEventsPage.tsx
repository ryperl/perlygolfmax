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
}

export function PublicEventsPage({ services: override, restoreWarningShown }: PublicEventsPageProps) {
  const services = override ?? configured.services;
  const current = useSyncExternalStore(subscribe, route);
  const [unavailable, setUnavailable] = useState<{ readonly route: string; readonly message: string }>();
  const ended = useCallback((message: string) => {
    const saved = loadScoreLocation();
    const [, eventId, roundId] = current.split(':');
    const warning = saved.location && saved.location.eventId === eventId && (!roundId || saved.location.roundId === roundId)
      ? clearScoreLocation() : saved.error;
    setUnavailable({ route: current, message: warning ? `${message} ${warning}` : message });
  }, [current]);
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
  if (!services) return <section><h1>Events</h1><h2>Event services are temporarily unavailable</h2>
    <p>Public scoring is not available in this build. Please try again later. The fictional Preview remains separate.</p></section>;
  if (unavailable?.route === current) return <section><p role="alert">{unavailable.message}</p><a href="#events?choose=1">Choose an active event</a></section>;
  const [kind, eventId, roundId] = current.split(':');
  if (kind === 'quick') return services.quickRounds
    ? <QuickRoundView key={current} client={services.quickRounds} scores={services.scores} eventId={eventId}
      presetStore={browserDotPresets} openGames={eventId !== undefined && readQuickGamesStep(window.location.hash)}
      recentRounds={recentRounds} sharedTemplates={sharedTemplates} />
    : <section><h1>Quick rounds unavailable</h1><p>This service does not support public Quick round setup.</p><a href="#events?choose=1">Choose an event</a></section>;
  if (kind === 'score' && eventId && roundId) return <PublicRoundPage key={`${eventId}:${roundId}`}
    services={services} eventId={eventId} roundId={roundId} onUnavailable={ended} />;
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
  if (kind?.startsWith('invalid')) return <section><p role="alert">This event or round link is invalid.</p><a href="#events?choose=1">Choose an event</a></section>;
  return <PublicEventDirectory key={current} services={services} restoreWarningShown={restoreWarningShown}
    selection={kind === 'select' && isEventTab(eventId) ? eventId : undefined} />;
}

function PublicRoundPage({ services, eventId, roundId, onUnavailable }: {
  readonly services: PublicServices; readonly eventId: string; readonly roundId: string;
  readonly onUnavailable: (message: string) => void;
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
        onUnavailable('This round is no longer available. Choose an active round.'); return;
      }
      setWorkspace(value);
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (failure instanceof SessionExpiredError) onUnavailable(failure.message);
      else setError(failure instanceof Error ? failure.message : 'Could not load this round. Try again when connected.');
    });
    return () => { controller.abort(); };
  }, [services, eventId, roundId, onUnavailable]);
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
    {error && <p role="alert">{error}</p>}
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
