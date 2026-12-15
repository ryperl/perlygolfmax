import type { EventCapabilities, EventPage, EventStatus, EventSummary } from '../../domain/events';
import { eventStartDateLabel } from '../../domain/event-schedule';
import type { ReactNode } from 'react';

export type EventsState =
  | { readonly kind: 'unconfigured'; readonly message: string }
  | { readonly kind: 'signed-out'; readonly message?: string }
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly page: EventPage; readonly capabilities: EventCapabilities };

interface EventsViewProps {
  readonly state: EventsState;
  readonly busy: boolean;
  readonly notice: string;
  readonly view: EventStatus;
  readonly onReload: () => void;
  readonly onRestart?: () => void;
  readonly onCreate: (name: string) => Promise<boolean>;
  readonly onViewChange: (status: EventStatus) => void;
  readonly onStatusChange: (event: EventSummary, status: EventStatus) => void;
  readonly eventHref?: (event: EventSummary) => string;
  readonly renderArchivedDeletion?: (event: EventSummary) => ReactNode;
  /** Shown while every directory page loads. The app supplies its shared loader; plain status text otherwise. */
  readonly loadingIndicator?: ReactNode;
}

const loadingText = 'Loading your events... All pages must load before date order is available.';

export function EventsView({ state, busy, notice, view, onReload, onRestart, onCreate, onViewChange, onStatusChange, eventHref, renderArchivedDeletion,
  loadingIndicator }: EventsViewProps) {
  return <section>
    <p className="eyebrow">Organizer workspace</p>
    <h1>Events</h1>
    <p className="page-description">Sign in here for course, player and event management. Golfers use the public scoreboard without an account. Organizer settings stay protected.</p>
    {state.kind === 'unconfigured' && <div className="panel"><h2>Organizer services are unavailable</h2><p>{state.message}</p><p>No sign-in or saved-event connection is active. Fictional content is available separately under Preview.</p></div>}
    {state.kind === 'signed-out' && <div className="panel"><h2>Sign in with an email code</h2><p>Use Sign in above. No Microsoft account is needed. Signing in does not grant event access.</p>{state.message && <p role="status">{state.message}</p>}</div>}
    {state.kind === 'loading' && (loadingIndicator ?? <p role="status">{loadingText}</p>)}
    {state.kind === 'error' && <div className="panel"><p role="alert">{state.message}</p><button disabled={busy} onClick={onReload}>Try again</button>
      {onRestart && <button disabled={busy} onClick={onRestart}>Refresh events</button>}</div>}
    {state.kind === 'ready' && <>
      <div className="event-actions"><button className="button-tonal" disabled={busy} onClick={onReload}>Refresh events</button></div>
      <p>All dated events, earliest to latest, then undated events.</p>
      {state.capabilities.canManageCatalog && <nav className="event-actions" aria-label="Catalog navigation">
        <a className="pill-link" href="#events?catalog=courses">Course catalog</a>
        <a className="pill-link" href="#events?catalog=players">Player catalog</a>
      </nav>}
      <div className="segmented event-list-toggle" role="group" aria-label="Event lists">
        <button disabled={busy} aria-pressed={view === 'active'} onClick={() => { onViewChange('active'); }}>Active events</button>
        <button disabled={busy} aria-pressed={view === 'archived'} onClick={() => { onViewChange('archived'); }}>Archived events</button>
      </div>
      {view === 'archived' && <p>Archived events are visible only to their owners. Their data is preserved and can be restored.</p>}
      {state.page.events.length === 0 ? <p>{view === 'archived' ? 'No archived events you own.' : 'No events are available. Signing in alone does not add you to an event.'}</p>
        : <ul className="round-list event-list" aria-label="Your events">{state.page.events.map((event) => <li className="panel" key={event.id}>
          <h2>{event.name}</h2><p>{event.role === 'owner' ? 'Event owner' : event.role === 'viewer' ? 'Read-only viewer' : 'Event member'} / Private</p>
          {event.startDate && <p>Start date: <time dateTime={event.startDate}>{eventStartDateLabel(event.startDate)}</time></p>}
          <div className="event-card-actions" role="group" aria-label={`Actions for ${event.name}`}>
            <a className="pill-link" href={eventHref?.(event) ?? `#overview?event=${encodeURIComponent(event.id)}`}>
              Open {event.name}
            </a>
            {event.role === 'owner' && <button className="button-tonal" disabled={busy} onClick={() => {
              onStatusChange(event, event.status === 'active' ? 'archived' : 'active');
            }} aria-label={`${event.status === 'active' ? 'Archive' : 'Restore'} ${event.name}`}>{event.status === 'active' ? 'Archive event' : 'Restore event'}</button>}
          </div>
          {event.status === 'archived' && event.role === 'owner' && state.capabilities.canManageCatalog
            && state.capabilities.eventAdministrationSupported === true && renderArchivedDeletion?.(event)}
        </li>)}</ul>}
      {view === 'active' && state.capabilities.canCreateEvents && <form className="panel event-form" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const value = new FormData(form).get('name');
        if (typeof value === 'string') {
          void onCreate(value).then((saved) => { if (saved) form.reset(); });
        }
      }}>
        <h2>Create an event</h2>
        <label htmlFor="event-name">Event name</label>
        <input id="event-name" name="name" required maxLength={100} disabled={busy} />
        <button className="button-primary" disabled={busy} type="submit">Create event</button>
      </form>}
      <p className="boundary-note">Setup and management require ownership; signing in alone does not grant catalog permissions. Public scoring, standings and winnings do not require accounts.</p>
    </>}
    <p role="status">{busy ? 'Working...' : notice}</p>
  </section>;
}
