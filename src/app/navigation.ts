import { isUuid } from '../contracts/events';
import { validInvitationRoute } from '../client/invitation-return';
import { readTesterFragment } from '../client/test-access';

export const navigation = [
  { id: 'events', label: 'Events' },
  { id: 'overview', label: 'Overview' },
  { id: 'rounds', label: 'Rounds' },
  { id: 'group', label: 'The group' },
] as const;

export type EventTab = 'overview' | 'rounds' | 'group';
export type Page = (typeof navigation)[number]['id'] | 'preview' | 'leaderboard' | 'event-skins' | 'purse' | 'access' | 'join' | 'tester' | 'organizer';

export function isOrganizerRoute(hash: string, search = ''): boolean {
  const page = hash.slice(1).split('?')[0];
  if (new URLSearchParams(search).get('event-auth') === '1' && (!hash || /^#(?:code|error)=/.test(hash))) return true;
  if (page === 'organizer' || page === 'access') return true;
  const query = new URLSearchParams(hash.split('?')[1] ?? '');
  return page === 'events' && query.has('catalog');
}

export function isEventTab(value: string | undefined): value is EventTab {
  return value === 'overview' || value === 'rounds' || value === 'group';
}

export function readPage(hash: string, search = ''): Page {
  if (new URLSearchParams(search).get('event-auth') === '1' && (!hash || /^#(?:code|error)=/.test(hash))) return 'organizer';
  const id = hash.replace(/^#/, '').split('?')[0];
  return id === 'preview' || id === 'leaderboard' || id === 'event-skins' || id === 'purse' || id === 'access' || id === 'join' || id === 'tester' || id === 'organizer'
    ? id : navigation.find((page) => page.id === id)?.id ?? 'events';
}

/** Demo clubhouse views: the event tabs plus the fictional Tilt game. */
export type PreviewTab = EventTab | 'tilt';

export function readPreviewTab(hash: string): PreviewTab {
  const view = new URLSearchParams(hash.split('?')[1] ?? '').get('view') ?? undefined;
  if (view === 'tilt') return 'tilt';
  if (isEventTab(view)) return view;
  return 'overview';
}

export function readSelectedEvent(hash: string): string | null {
  const page = hash.slice(1).split('?')[0];
  if (page !== 'events' && page !== 'organizer' && page !== 'leaderboard' && page !== 'event-skins' && page !== 'purse' && page !== 'access' && !isEventTab(page)) return null;
  const values = new URLSearchParams(hash.split('?')[1] ?? '').getAll('event');
  return values.length === 1 && isUuid(values[0]) ? values[0] : null;
}

export function eventTabHref(tab: EventTab, eventId: string | null): string {
  return `#${tab}${eventId ? `?event=${encodeURIComponent(eventId)}` : ''}`;
}

export function readEventRoute(hash: string): string {
  const page = hash.slice(1).split('?')[0];
  if (page === 'tester') {
    const credential = readTesterFragment(hash);
    return credential ? `tester:${credential.eventId}:${credential.linkId}:${credential.token}` : 'invalid-tester';
  }
  if (page === 'join') {
    if (!validInvitationRoute(hash)) return 'invalid-invitation';
    const query = new URLSearchParams(hash.split('?')[1] ?? '');
    const eventId = query.get('event');
    const inviteId = query.get('claim') ?? query.get('invite');
    if (!eventId || !inviteId) return 'invalid-invitation';
    const token = query.get('token');
    return `join:${eventId}:${inviteId}${token ? `:${token}` : ''}`;
  }
  if (page !== 'events' && page !== 'organizer' && page !== 'leaderboard' && page !== 'event-skins' && page !== 'purse' && page !== 'access' && !isEventTab(page)) return '';
  const query = new URLSearchParams(hash.split('?')[1] ?? '');
  const event = query.get('event');
  const round = query.get('round');
  if (page === 'events' && query.has('quick')) {
    if (query.getAll('quick').length !== 1 || query.get('quick') !== '1' || round !== null
      || query.getAll('event').length > 1 || event !== null && !isUuid(event)) return 'invalid-quick';
    return event ? `quick:${event}` : 'quick';
  }
  if (round !== null) return (page === 'events' || page === 'organizer') && query.getAll('event').length === 1 && query.getAll('round').length === 1
    && event && isUuid(event) && isUuid(round) ? `score:${event}:${round}` : 'invalid-score';
  if (event !== null) {
    if (query.getAll('event').length !== 1 || !isUuid(event)) return 'invalid-event';
    if (page === 'organizer' && query.get('view') === 'purse') return `purse:${event}`;
    if (page === 'organizer' && query.get('view') === 'event-skins') return `event-skins:${event}`;
    return `${page === 'events' || page === 'organizer' ? 'event' : page}:${event}`;
  }
  if (isEventTab(page)) return `select:${page}`;
  if (page === 'leaderboard' || page === 'event-skins' || page === 'purse' || page === 'access') return 'invalid-event';
  const catalog = query.get('catalog');
  return catalog === 'courses' || catalog === 'players' ? catalog : '';
}

/** True when the public event directory renders for this address, after any launch resume redirect. */
export function opensPublicDirectory(hash: string, search = ''): boolean {
  if (isOrganizerRoute(hash, search)) return false;
  if (readPage(hash, search) === 'preview') return false;
  const route = readEventRoute(hash);
  return route === '' || route.startsWith('select:');
}

/** The scoring page's Edit games link for an organizer: the round's Games step in event setup. */
export function setupGamesHref(eventId: string, roundId: string): string {
  return `#organizer?${new URLSearchParams({ event: eventId, step: 'games', setupRound: roundId }).toString()}`;
}

/** The scoring page's Edit games link in a Quick round: its setup, opened on the Games step. */
export function quickGamesHref(eventId: string): string {
  return `#events?${new URLSearchParams({ event: eventId, quick: '1', step: 'games' }).toString()}`;
}

/** The setup step and round an event setup link asks for, such as Edit games from the scoring page. */
export function readSetupFocus(hash: string): { readonly step?: 'games'; readonly roundId?: string } {
  const query = new URLSearchParams(hash.split('?')[1] ?? '');
  if (query.get('step') !== 'games') return {};
  const roundId = query.get('setupRound');
  if (roundId !== null && isUuid(roundId)) return { step: 'games', roundId };
  return { step: 'games' };
}

/** Whether a Quick round link asks to open on its Games step. */
export function readQuickGamesStep(hash: string): boolean {
  return new URLSearchParams(hash.split('?')[1] ?? '').get('step') === 'games';
}
