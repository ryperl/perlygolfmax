import { useEffect, useMemo, useRef, useState } from 'react';
import type { PublicServices } from '../client/public-events';
import { eventDirectoryFailure, loadEventDirectory } from '../client/event-directory';
import type { EventDirectoryProgress } from '../client/event-directory';
import type { EventPage, EventSummary } from '../domain/events';
import { eventStartDateLabel } from '../domain/event-schedule';
import type { SavedScoreLocation } from '../domain/score-location';
import { QuickRoundArchive } from '../features/quick-round';
import { eventTabHref } from './navigation';
import { LoadingGolfer } from '../features/loading';
import { rainDelayTitle, StatusPanel } from './StatusPanel';
import type { EventTab } from './navigation';
import { loadScoreLocation, scoreLocationHref } from './score-resume';
import { splitYourEvents } from './your-events';

interface PublicEventDirectoryProps {
  readonly services: PublicServices;
  readonly selection?: EventTab | undefined;
  readonly restoreWarningShown?: boolean | undefined;
  /** A one-line note, such as why launch opened Events instead of the last round. */
  readonly notice?: string | undefined;
}

/**
 * The public start page. Quick round creation sits beside the title so it stays one tap away however long the lists
 * grow; the golfer's own event follows with a one-tap return to scoring, and Refresh closes the page.
 */
export function PublicEventDirectory({ services, selection, restoreWarningShown, notice }: PublicEventDirectoryProps) {
  const [attempt, setAttempt] = useState(0);
  const progress = useRef<EventDirectoryProgress | undefined>(undefined);
  const scope = useRef(services);
  const generation = useMemo(() => ({ services, attempt }), [services, attempt]);
  const [result, setResult] = useState<{ readonly generation: object; readonly page?: EventPage; readonly error?: string }>();
  // Reading the remembered place is local storage only; it adds no request.
  const [saved] = useState(loadScoreLocation);
  const remembered = saved.location;
  const page = result?.generation === generation ? result.page : undefined;
  const error = result?.generation === generation ? result.error : undefined;
  useEffect(() => {
    const controller = new AbortController();
    if (scope.current !== services) {
      scope.current = services;
      progress.current = undefined;
    }
    const keepProgress = (value: EventDirectoryProgress) => { progress.current = value; };
    void loadEventDirectory(services.events, controller.signal, 'active', keepProgress, progress.current).then((value) => {
      if (!controller.signal.aborted) setResult({ generation, page: value });
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setResult({ generation, error: eventDirectoryFailure(failure) });
    });
    return () => { controller.abort(); };
  }, [services, generation]);
  function retry() { setAttempt((value) => value + 1); }
  function restart() {
    progress.current = undefined;
    retry();
  }
  const split = page ? splitYourEvents(page.events, remembered?.eventId) : undefined;
  const resumeEvent = split?.yours[0];
  const rowProps = { services, selection, onChanged: restart };
  return <section className="event-directory">
    <header className="event-directory-header">
      <h1>{selection ? 'Choose an event' : 'Events'}</h1>
      {services.quickRounds && <NewQuickRoundLink />}
    </header>
    {notice && <p role="status">{notice}</p>}
    {/* Storage can fail after launch too; say so rather than silently dropping the resume card. */}
    {saved.error && !restoreWarningShown && <p role="status">{saved.error}</p>}
    {!page && !error && <LoadingGolfer label="Loading events…" />}
    {error && <StatusPanel art="rain-delay" title={rainDelayTitle} message={error}>
      <button type="button" onClick={retry}>Try again</button>
    </StatusPanel>}
    {resumeEvent && remembered && !selection && <ResumeCard event={resumeEvent} place={remembered} />}
    {split && split.yours.length > 0 && <EventList title="Your events" events={split.yours} {...rowProps} />}
    {split && split.others.length > 0 && <EventList title={split.yours.length > 0 ? 'Other events' : 'Active events'}
      events={split.others} {...rowProps} />}
    {page?.events.length === 0 && <p>No active events.</p>}
    <div className="event-directory-actions">
      <button type="button" className="button-ghost" disabled={!page && !error} onClick={restart}>Refresh events</button>
    </div>
  </section>;
}

/** Opens Quick round setup. Shown before the events load, so a new group can start without waiting on the list. */
function NewQuickRoundLink() {
  return <a className="button-link event-directory-new" href="#events?quick=1">
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"
      aria-hidden="true" focusable="false">
      <path d="M12 5v14M5 12h14" />
    </svg>
    New Quick round
  </a>;
}

/** "Pick up where you left off": the remembered round and hole, one tap from Score and the other round tabs. */
function ResumeCard({ event, place }: { readonly event: EventSummary; readonly place: SavedScoreLocation }) {
  const hole = String(place.holeNumber);
  const group = String(place.groupNumber);
  return <section className="resume-card" aria-labelledby="resume-card-title">
    <p className="resume-card-eyebrow">Pick up where you left off</p>
    <h2 id="resume-card-title">{event.name}</h2>
    <p className="resume-card-place">Group {group} · hole {hole}</p>
    {/* Marked as a resume, so the round page opens Score while the group is unfinished. */}
    <a className="resume-card-primary" href={scoreLocationHref(place, { resume: true })}>
      Score hole {hole} <span aria-hidden="true">→</span></a>
    <nav className="resume-card-links" aria-label={`More from ${event.name}`}>
      <a href={scoreLocationHref({ ...place, view: 'leaderboard' })}>Leaderboard</a>
      <a href={scoreLocationHref({ ...place, view: 'games' })}>Games</a>
      <a href={scoreLocationHref({ ...place, view: 'cards' })}>Cards</a>
    </nav>
  </section>;
}

interface EventListProps {
  readonly title: string;
  readonly events: readonly EventSummary[];
  readonly services: PublicServices;
  readonly selection?: EventTab | undefined;
  readonly onChanged: () => void;
}

function EventList({ title, events, services, selection, onChanged }: EventListProps) {
  const id = `event-list-${title.toLowerCase().replaceAll(' ', '-')}`;
  return <section className="event-directory-group">
    <h2 id={id} className="event-directory-heading">{title}</h2>
    <ul className="event-rows" aria-label={title}>
      {events.map((event) => <EventRow key={event.id} event={event} services={services} selection={selection}
        onChanged={onChanged} />)}
    </ul>
  </section>;
}

function eventMeta(event: EventSummary) {
  const kind = event.quickRound === true ? 'Quick round' : undefined;
  if (!event.startDate) return kind;
  const date = <time dateTime={event.startDate}>{eventStartDateLabel(event.startDate)}</time>;
  if (!kind) return date;
  return <>{kind} · {date}</>;
}

interface EventRowProps {
  readonly event: EventSummary;
  readonly services: PublicServices;
  readonly selection?: EventTab | undefined;
  readonly onChanged: () => void;
}

function EventRow({ event, services, selection, onChanged }: EventRowProps) {
  const meta = eventMeta(event);
  const quickClient = event.quickRound === true ? services.quickRounds : undefined;
  return <li className="event-row">
    <div className="event-row-main">
      <span className="event-row-mark" aria-hidden="true">{event.name.trim().charAt(0).toUpperCase()}</span>
      <div className="event-row-text">
        <h3>{event.name}</h3>
        {meta && <p className="event-row-meta">{meta}</p>}
      </div>
      <svg className="event-row-chevron" aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 18 18">
        <path d="M7 3.5 12.5 9 7 14.5" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round"
          strokeLinejoin="round" />
      </svg>
      {/* Stretched over the row so the whole row is one touch target. */}
      <a className="event-row-link" href={eventTabHref(selection ?? 'overview', event.id)}>
        <span className="event-row-link-label">Open {event.name}</span>
      </a>
    </div>
    {quickClient && <div className="event-row-tools">
      <a href={`#events?event=${event.id}&quick=1`}>Edit Quick round · {event.name}</a>
      <QuickRoundArchive client={quickClient} event={event} onArchived={onChanged} onRefresh={onChanged} />
    </div>}
  </li>;
}
