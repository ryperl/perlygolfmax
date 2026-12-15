import { describe, expect, it } from 'vitest';
import { eventTabHref, isOrganizerRoute, opensPublicDirectory, quickGamesHref, readEventRoute, readPage, readPreviewTab, readQuickGamesStep,
  readSelectedEvent, readSetupFocus, setupGamesHref } from './navigation';

describe('readPage', () => {
  it('routes public Quick setup ahead of event details and rejects ambiguous or invalid scope', () => {
    const event = '00000000-0000-4000-8000-000000000050';
    expect(readEventRoute('#events?quick=1')).toBe('quick');
    expect(readEventRoute(`#events?event=${event}&quick=1`)).toBe(`quick:${event}`);
    expect(isOrganizerRoute(`#events?event=${event}&quick=1`)).toBe(false);
    for (const hash of ['#events?quick=2', '#events?quick=1&quick=1', '#events?quick=1&event=bad',
      `#events?quick=1&event=${event}&event=${event}`, `#events?quick=1&event=${event}&round=${event}`]) {
      expect(readEventRoute(hash)).toBe('invalid-quick');
    }
    expect(readEventRoute(`#events?event=${event}`)).toBe(`event:${event}`);
  });
  it('keeps event skins on an explicit event route, separate from round cursors and organizer authority', () => {
    const event = '00000000-0000-4000-8000-000000000050';
    const publicRoute = `#event-skins?event=${event}`;
    expect(readPage(publicRoute)).toBe('event-skins');
    expect(readSelectedEvent(publicRoute)).toBe(event);
    expect(readEventRoute(publicRoute)).toBe(`event-skins:${event}`);
    expect(isOrganizerRoute(publicRoute)).toBe(false);
    expect(readEventRoute(`#organizer?event=${event}&view=event-skins`)).toBe(`event-skins:${event}`);
    expect(isOrganizerRoute(`#organizer?event=${event}&view=event-skins`)).toBe(true);
    for (const route of ['#event-skins', '#event-skins?event=invalid', `${publicRoute}&event=${event}`]) {
      expect(readEventRoute(route)).toBe('invalid-event');
    }
    expect(readEventRoute(`${publicRoute}&round=${event}`)).toBe('invalid-score');
  });
  it('keeps ordinary scoring and old player links public and requires explicit organizer management context', () => {
    const event = '00000000-0000-4000-8000-000000000050';
    for (const hash of ['', '#events', `#events?event=${event}`, `#events?event=${event}&round=${event}`,
      `#overview?event=${event}`, `#purse?event=${event}`, '#tester', '#join', '#preview']) {
      expect(isOrganizerRoute(hash)).toBe(false);
    }
    for (const hash of ['#organizer', `#organizer?event=${event}`, '#events?catalog=courses', `#access?event=${event}`]) {
      expect(isOrganizerRoute(hash)).toBe(true);
    }
    expect(isOrganizerRoute('#code=returned', '?event-auth=1')).toBe(true);
    expect(readEventRoute(`#organizer?event=${event}&view=purse`)).toBe(`purse:${event}`);
  });
  it('keeps bearer tester links out of ordinary selected-event context and rejects duplicate or malformed authority', () => {
    const event = '00000000-0000-4000-8000-000000000050';
    const link = '00000000-0000-4000-8000-000000000910';
    const token = 'A'.repeat(43);
    const hash = `#tester?event=${event}&link=${link}&token=${token}`;
    expect(readPage(hash)).toBe('tester');
    expect(readEventRoute(hash)).toBe(`tester:${event}:${link}:${token}`);
    expect(readSelectedEvent(hash)).toBeNull();
    for (const invalid of ['#tester', `${hash}&event=${event}`, `${hash}&scope=owner`,
      `#tester?event=${event}&link=invalid&token=${token}`, `#tester?event=${event}&link=${link}&token=invalid`]) {
      expect(readPage(invalid)).toBe('tester');
      expect(readEventRoute(invalid)).toBe('invalid-tester');
      expect(readSelectedEvent(invalid)).toBeNull();
    }
  });
  it('keeps purse routes event-scoped and rejects missing, repeated and malformed context', () => {
    const event = '00000000-0000-4000-8000-000000000050';
    const hash = `#purse?event=${event}`;
    expect(readPage(hash)).toBe('purse');
    expect(readSelectedEvent(hash)).toBe(event);
    expect(readEventRoute(hash)).toBe(`purse:${event}`);
    for (const invalid of ['#purse', '#purse?event=bad', `${hash}&event=${event}`]) {
      expect(readEventRoute(invalid)).toBe('invalid-event');
    }
    expect(readEventRoute(`${hash}&round=${event}`)).toBe('invalid-score');
    expect(readEventRoute(`#preview?event=${event}&view=purse`)).toBe('');
  });
  it('keeps overall standings event-scoped with refresh-safe links, never an anonymous or Preview board', () => {
    const event = '00000000-0000-4000-8000-000000000050';
    const hash = `#leaderboard?event=${event}`;
    expect(readPage(hash)).toBe('leaderboard');
    expect(readSelectedEvent(hash)).toBe(event);
    expect(readEventRoute(hash)).toBe(`leaderboard:${event}`);
    for (const invalid of ['#leaderboard', '#leaderboard?event=bad', `${hash}&event=${event}`]) {
      expect(readEventRoute(invalid)).toBe('invalid-event');
    }
    expect(readEventRoute(`${hash}&round=${event}`)).toBe('invalid-score');
    expect(readEventRoute(`#preview?event=${event}&view=leaderboard`)).toBe('');
  });
  it('validates both identifiers for refresh-safe score routes before issuing requests', () => {
    const event = '00000000-0000-4000-8000-000000000050';
    const round = '00000000-0000-4000-8000-000000000070';
    expect(readEventRoute(`#events?event=${event}&round=${round}`)).toBe(`score:${event}:${round}`);
    expect(readPage(`#events?event=${event}&round=${round}`)).toBe('events');
    for (const hash of [`#events?event=bad&round=${round}`, `#events?event=${event}&round=bad`, `#events?round=${round}`, `#events?event=${event}&round=`]) {
      expect(readEventRoute(hash)).toBe('invalid-score');
    }
  });
  it('preserves setup/catalog routes and rejects malformed selected-event routes', () => {
    expect(readPage('#events?catalog=courses')).toBe('events');
    expect(readPage('#events?event=fictional')).toBe('events');
    expect(readEventRoute('#events?catalog=courses')).toBe('courses');
    expect(readEventRoute('#events?catalog=players')).toBe('players');
    expect(readEventRoute('#events?event=fictional')).toBe('invalid-event');
    expect(readEventRoute('#events?catalog=unknown')).toBe('');
    expect(readEventRoute('#rounds?event=fictional')).toBe('invalid-event');
  });
  it.each(['events', 'overview', 'rounds', 'group', 'preview'] as const)('recognizes #%s', (page) => {
    expect(readPage(`#${page}`)).toBe(page);
  });

  it('routes identity callbacks to Events before MSAL consumes the authorization response', () => {
    expect(readPage('#code=fictional&state=fictional', '?event-auth=1')).toBe('organizer');
    expect(readPage('#error=access_denied', '?event-auth=1')).toBe('organizer');
    expect(readPage('', '?event-auth=1')).toBe('organizer');
    expect(readPage('#group', '?event-auth=1')).toBe('group');
    expect(readPage('#code=fictional')).toBe('events');
  });

  it.each(['', '#', '#unknown', '#Rounds', '#rounds/1', '#%67roup'])('falls back safely for %j', (hash) => {
    expect(readPage(hash)).toBe('events');
  });
  it('keeps explicit live event context in each tab and never treats Preview as a selected event', () => {
    const event = '00000000-0000-4000-8000-000000000050';
    for (const tab of ['overview', 'rounds', 'group'] as const) {
      expect(readEventRoute(eventTabHref(tab, event))).toBe(`${tab}:${event}`);
      expect(readSelectedEvent(eventTabHref(tab, event))).toBe(event);
      expect(readEventRoute(eventTabHref(tab, null))).toBe(`select:${tab}`);
    }
    expect(readEventRoute(`#events?event=${event}`)).toBe(`event:${event}`);
    expect(readSelectedEvent(`#events?event=${event}&event=${event}`)).toBeNull();
    expect(readEventRoute(`#overview?event=${event}&event=${event}`)).toBe('invalid-event');
    expect(readSelectedEvent(`#preview?event=${event}`)).toBeNull();
    expect(readEventRoute(`#preview?event=${event}`)).toBe('');
    expect(readEventRoute('#group?event=')).toBe('invalid-event');
  });
  it('names demo destinations only inside the explicit Preview route', () => {
    expect(readPreviewTab('#preview')).toBe('overview');
    expect(readPreviewTab('#preview?view=rounds')).toBe('rounds');
    expect(readPreviewTab('#preview?view=group')).toBe('group');
    expect(readPreviewTab('#preview?view=tilt')).toBe('tilt');
    expect(readPreviewTab('#preview?view=unsupported')).toBe('overview');
  });
});

describe('Edit games links', () => {
  const event = '00000000-0000-4000-8000-000000000050';
  const round = '00000000-0000-4000-8000-000000000070';

  it('opens event setup on the round\'s Games step without becoming a scoring route', () => {
    const href = setupGamesHref(event, round);
    expect(readEventRoute(href)).toBe(`event:${event}`);
    expect(isOrganizerRoute(href)).toBe(true);
    expect(readSetupFocus(href)).toEqual({ step: 'games', roundId: round });
  });

  it('ignores a setup step it does not know and a malformed round', () => {
    expect(readSetupFocus(`#organizer?event=${event}`)).toEqual({});
    expect(readSetupFocus(`#organizer?event=${event}&step=players`)).toEqual({});
    expect(readSetupFocus(`#organizer?event=${event}&step=games&setupRound=bad`)).toEqual({ step: 'games' });
  });

  it('opens a Quick round on its Games step', () => {
    const href = quickGamesHref(event);
    expect(readEventRoute(href)).toBe(`quick:${event}`);
    expect(readQuickGamesStep(href)).toBe(true);
    expect(readQuickGamesStep(`#events?event=${event}&quick=1`)).toBe(false);
  });
});

describe('opensPublicDirectory', () => {
  const event = '00000000-0000-4000-8000-000000000050';

  it('is true for the public start page and its choose-an-event views', () => {
    expect(opensPublicDirectory('')).toBe(true);
    expect(opensPublicDirectory('#events')).toBe(true);
    expect(opensPublicDirectory('#events?choose=1')).toBe(true);
    expect(opensPublicDirectory('#rounds')).toBe(true);
  });

  it('is false for organizer, Preview, Quick round and event or round addresses', () => {
    expect(opensPublicDirectory('#organizer')).toBe(false);
    expect(opensPublicDirectory('', '?event-auth=1')).toBe(false);
    expect(opensPublicDirectory('#preview')).toBe(false);
    expect(opensPublicDirectory('#events?quick=1')).toBe(false);
    expect(opensPublicDirectory(`#events?event=${event}`)).toBe(false);
    expect(opensPublicDirectory(`#events?event=${event}&round=${event}`)).toBe(false);
  });
});
