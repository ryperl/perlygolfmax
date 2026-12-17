import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { setupUser } from '../test/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicEventsPage } from './PublicEventsPage';
import { fakePublicServices, fictionalPublicScores, fictionalPublicWorkspace } from '../client/public-events.test-support';
import { fictionalId } from '../client/catalog.test-support';
import type { RoundScores } from '../domain/scoring';
import { PrivateRequestError } from '../client/private-request';
import type { EventPage } from '../domain/events';
import { quickSource } from '../features/quick-round/quick-round.test-support';
import type { QuickRoundClient } from '../client/quick-round';

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '#events?choose=1');
});
describe('public directory date order', () => {
  it('archives a Quick round only after confirmation and refreshes the directory without changing ordinary events', async () => {
    const base = fakePublicServices(), source = quickSource();
    const archive = vi.fn<NonNullable<QuickRoundClient['archive']>>().mockResolvedValue(undefined);
    const quick = { ...fictionalPublicWorkspace.event, quickRound: true as const };
    const normal = { ...fictionalPublicWorkspace.event, id: fictionalId(55), name: 'Fictional ordinary event' };
    vi.mocked(base.events.list).mockResolvedValueOnce({ events: [quick, normal] }).mockResolvedValueOnce({ events: [normal] });
    render(<PublicEventsPage services={{ ...base, quickRounds: { ...source.client, archive } }} />);
    const user = setupUser();
    await user.click(await screen.findByRole('button', { name: `Archive Quick round: ${quick.name}` }));
    expect(archive).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Archive Quick round: Fictional ordinary event' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Archive round' }));
    await waitFor(() => { expect(screen.queryByRole('heading', { name: quick.name })).not.toBeInTheDocument(); });
    expect(await screen.findByRole('heading', { name: normal.name })).toBeVisible();
    expect(archive).toHaveBeenCalledWith(quick.id, quick.etag, expect.any(String), expect.any(AbortSignal));
    expect(base.events.list).toHaveBeenCalledTimes(2);
  });
  it('offers creation and edit only for the authoritative Quick round directory marker without workspace scans', async () => {
    const base = fakePublicServices();
    const source = quickSource();
    const services = { ...base, quickRounds: source.client };
    vi.mocked(services.events.list).mockResolvedValue({ events: [
      { ...fictionalPublicWorkspace.event, quickRound: true },
      { ...fictionalPublicWorkspace.event, id: fictionalId(55), name: 'Fictional ordinary event' },
    ] });
    render(<PublicEventsPage services={services} />);
    const create = await screen.findByRole('link', { name: 'New Quick round' });
    expect(create).toHaveAttribute('href', '#events?quick=1');
    expect(await screen.findByRole('link', { name: `Edit Quick round · ${fictionalPublicWorkspace.event.name}` }))
      .toHaveAttribute('href', `#events?event=${fictionalPublicWorkspace.event.id}&quick=1`);
    expect(screen.queryByRole('link', { name: 'Edit Quick round · Fictional ordinary event' })).not.toBeInTheDocument();
    expect(source.client.load).not.toHaveBeenCalled();
    expect(services.setup.load).not.toHaveBeenCalled();
    // Creation sits beside the title, ahead of the list, so a long list never pushes it below the fold.
    const list = screen.getByRole('list', { name: 'Active events' });
    expect(create.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Events' }).parentElement).toContainElement(create);
  });
  it('opens Quick setup before ordinary event details and keeps older services explicit', async () => {
    window.history.replaceState(null, '', '#events?quick=1');
    const services = fakePublicServices();
    const view = render(<PublicEventsPage services={services} />);
    expect(screen.getByRole('heading', { name: 'Quick rounds unavailable' })).toBeVisible();
    const source = quickSource();
    view.rerender(<PublicEventsPage services={{ ...services, quickRounds: source.client }} />);
    expect(await screen.findByRole('heading', { name: 'Play a Quick round' })).toBeVisible();
    expect(services.setup.load).not.toHaveBeenCalled();
  });
  it('offers a new Quick round while the event list is still loading, and only when Quick rounds are available', () => {
    const base = fakePublicServices();
    // The list never answers, so only what renders before it arrives is on screen.
    vi.mocked(base.events.list).mockReturnValue(new Promise(() => undefined));
    const view = render(<PublicEventsPage services={base} />);
    expect(screen.queryByRole('link', { name: 'New Quick round' })).not.toBeInTheDocument();
    view.rerender(<PublicEventsPage services={{ ...base, quickRounds: quickSource().client }} />);
    expect(screen.getByRole('link', { name: 'New Quick round' })).toHaveAttribute('href', '#events?quick=1');
  });
  it('withholds partial cards until every page arrives, then shows saved calendar dates in global order', async () => {
    const services = fakePublicServices();
    const event = fictionalPublicWorkspace.event;
    let finish: ((page: EventPage) => void) | undefined;
    vi.mocked(services.events.list).mockResolvedValueOnce({ events: [{ ...event, id: 'b', name: 'Fictional Later', startDate: '2026-11-02' }], continuationToken: 'next' })
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    render(<PublicEventsPage services={services} />);
    await waitFor(() => { expect(finish).toBeDefined(); });
    expect(screen.queryByRole('heading', { name: 'Fictional Later' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Loading events');
    await act(async () => { finish?.({ events: [{ ...event, id: 'a', name: 'Fictional Earlier', startDate: '2024-02-29' }, { ...event, id: 'z', name: 'Fictional Undated' }] }); await Promise.resolve(); });
    const list = await screen.findByRole('list', { name: 'Active events' });
    expect(within(list).getAllByRole('heading').map((node) => node.textContent)).toEqual(['Fictional Earlier', 'Fictional Later', 'Fictional Undated']);
    expect(screen.getByText('February 29, 2024')).toHaveAttribute('datetime', '2024-02-29');
    expect(services.setup.load).not.toHaveBeenCalled();
  });

  describe('public round navigation', () => {
    it('shows the putt loader through both round waits, then removes it once the scorecards arrive', async () => {
      const services = fakePublicServices();
      const round = fictionalPublicWorkspace.rounds[0];
      if (!round) throw new Error('Missing fictional round.');
      let finishWorkspace: ((workspace: typeof fictionalPublicWorkspace) => void) | undefined;
      let finishScores: ((scores: RoundScores) => void) | undefined;
      vi.mocked(services.setup.load).mockImplementationOnce(() => new Promise((resolve) => { finishWorkspace = resolve; }));
      vi.mocked(services.scores.load).mockImplementationOnce(() => new Promise((resolve) => { finishScores = resolve; }));
      window.history.replaceState(null, '', `#events?event=${fictionalPublicWorkspace.event.id}&round=${round.id}`);
      const { container } = render(<PublicEventsPage services={services} />);
      const loader = () => container.querySelector('.loading-golfer');

      expect(loader()).toHaveTextContent('Loading saved round…');
      await act(async () => { finishWorkspace?.(fictionalPublicWorkspace); await Promise.resolve(); });
      await waitFor(() => { expect(finishScores).toBeDefined(); });
      expect(loader()).toHaveTextContent('Loading scorecards…');
      await act(async () => { finishScores?.(fictionalPublicScores); await Promise.resolve(); });
      await waitFor(() => { expect(loader()).toBeNull(); });
    });
    it('keeps the styled Round picker and tools visible and blocks switching during loads and drafts', async () => {
      const services = fakePublicServices();
      const first = fictionalPublicWorkspace.rounds[0];
      if (!first) throw new Error('Missing fictional round.');
      const second = { ...first, id: fictionalId(71), name: 'Fictional next round' };
      vi.mocked(services.setup.load).mockResolvedValue({ ...fictionalPublicWorkspace, rounds: [first, second] });
      let finish: ((scores: RoundScores) => void) | undefined;
      vi.mocked(services.scores.load).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
        .mockImplementation((_event, roundId) => Promise.resolve({ ...fictionalPublicScores, roundId,
          roundName: roundId === second.id ? second.name : first.name }));
      window.history.replaceState(null, '', `#events?event=${fictionalPublicWorkspace.event.id}&round=${first.id}`);
      render(<PublicEventsPage services={services} />);
      const picker = await screen.findByRole('combobox', { name: 'Round' });
      await waitFor(() => { expect(finish).toBeDefined(); });
      expect(picker).toBeDisabled();
      expect(picker.closest('details')).toBeNull();
      expect(picker.closest('.score-round-picker')).not.toBeNull();
      const firstTone = picker.closest('[data-round-tone]')?.getAttribute('data-round-tone');
      expect(firstTone).toBeTruthy();
      await act(async () => { finish?.(fictionalPublicScores); await Promise.resolve(); });
      await waitFor(() => { expect(picker).toBeEnabled(); });
      expect(screen.queryByText('Round details & tools')).not.toBeInTheDocument();
      for (const name of ['Scorecards', 'Enter scores', 'Games', 'Leaderboard']) {
        expect(screen.getByRole('button', { name })).toBeVisible();
      }
      expect(picker).toBeVisible();
      expect(screen.queryByText(/Online only|Finish setup first|Enter scores for any saved playing group|Reopening restores|Saved scores loaded|Auto-checks while visible|Ready for scores/))
        .not.toBeInTheDocument();
      const user = setupUser();
      await user.type(screen.getByRole('textbox', { name: 'Fictional Player 1 score' }), '6');
      expect(picker).toBeDisabled();
      const location = window.location.hash;
      fireEvent.change(picker, { target: { value: second.id } });
      expect(window.location.hash).toBe(location);
      await user.click(screen.getByRole('button', { name: 'Discard unsaved scores' }));
      expect(picker).toBeEnabled();
      await user.selectOptions(picker, second.id);
      await waitFor(() => { expect(services.scores.load).toHaveBeenLastCalledWith(fictionalPublicWorkspace.event.id, second.id, expect.any(AbortSignal)); });
      expect(await screen.findByRole('combobox', { name: 'Round' })).toHaveValue(second.id);
      expect(screen.getByRole('combobox', { name: 'Round' }).closest('[data-round-tone]')?.getAttribute('data-round-tone')).not.toBe(firstTone);
      expect(services.scores.save).not.toHaveBeenCalled();
      expect(services.scores.saveGames).not.toHaveBeenCalled();
    });
  });
  it('shows an incomplete quota failure, retains staged pages on retry, and offers explicit fresh reload', async () => {
    const services = fakePublicServices();
    vi.mocked(services.events.list).mockResolvedValueOnce({ events: [fictionalPublicWorkspace.event], continuationToken: 'next' })
      .mockRejectedValueOnce(new PrivateRequestError(429, 'Fictional quota', 1))
      .mockResolvedValueOnce({ events: [] });
    render(<PublicEventsPage services={services} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Events are busy right now. Wait 1 second, then try again.');
    expect(screen.queryByRole('list', { name: 'Active events' })).not.toBeInTheDocument();
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { level: 3, name: fictionalPublicWorkspace.event.name });
    expect(services.events.list).toHaveBeenLastCalledWith(expect.any(AbortSignal), 'next', 'active');
    await user.click(screen.getByRole('button', { name: 'Refresh events' }));
    await waitFor(() => { expect(services.events.list).toHaveBeenLastCalledWith(expect.any(AbortSignal), undefined, 'active'); });
  });
});

const rememberKey = 'perly-golf-max:last-score-location:v1';
function rememberPlace(view: 'cards' | 'entry' | 'games', holeNumber = 3) {
  const round = fictionalPublicWorkspace.rounds[0];
  if (!round) throw new Error('Missing fictional round.');
  const place = { version: 1, eventId: fictionalPublicWorkspace.event.id, roundId: round.id, groupNumber: 2, holeNumber, view };
  window.localStorage.setItem(rememberKey, JSON.stringify(place));
  return place;
}
function placeHash(place: ReturnType<typeof rememberPlace>, view = place.view, resume = false) {
  const query = new URLSearchParams({ event: place.eventId, round: place.roundId, group: String(place.groupNumber),
    hole: String(place.holeNumber), view });
  if (resume) query.set('resume', '1');
  return `#events?${query.toString()}`;
}
/** Every hole saved for both golfers in group 2, so that group has finished its round. */
function finishedGroupTwo(): RoundScores {
  return { ...fictionalPublicScores, cards: fictionalPublicScores.cards.map((card) => {
    if (card.playerId !== fictionalId(3) && card.playerId !== fictionalId(4)) return card;
    return { ...card, holes: fictionalPublicScores.layout.map((hole) => ({ number: hole.number, score: { kind: 'strokes', strokes: 4 } })) };
  }) };
}

describe('your events first', () => {
  it('leads with the remembered event and a one-tap return to its saved place, adding no requests', async () => {
    const place = rememberPlace('cards', 7);
    const services = fakePublicServices();
    const other = { ...fictionalPublicWorkspace.event, id: fictionalId(56), name: 'Fictional other event', startDate: '2020-01-01' };
    vi.mocked(services.events.list).mockResolvedValue({ events: [other, fictionalPublicWorkspace.event] });
    render(<PublicEventsPage services={services} />);
    const card = await screen.findByRole('region', { name: fictionalPublicWorkspace.event.name });
    expect(within(card).getByText('Group 2 · hole 7')).toBeVisible();
    expect(within(card).getByRole('link', { name: 'Score hole 7' })).toHaveAttribute('href', placeHash(place, 'cards', true));
    expect(within(card).getByRole('link', { name: 'Games' })).toHaveAttribute('href', placeHash(place, 'games'));
    // A shortcut to the remembered tab itself is not a resume: it opens Cards.
    expect(within(card).getByRole('link', { name: 'Cards' })).toHaveAttribute('href', placeHash(place, 'cards'));
    const yours = screen.getByRole('list', { name: 'Your events' });
    const others = screen.getByRole('list', { name: 'Other events' });
    expect(within(yours).getByRole('link', { name: `Open ${fictionalPublicWorkspace.event.name}` })).toBeVisible();
    expect(within(others).getByRole('heading', { name: other.name })).toBeVisible();
    expect(yours.compareDocumentPosition(others) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(services.events.list).toHaveBeenCalledTimes(1);
    expect(services.setup.load).not.toHaveBeenCalled();
    expect(services.scores.load).not.toHaveBeenCalled();
  });

  it('shows one plain list and no resume card when the remembered event is no longer active', async () => {
    rememberPlace('cards');
    const services = fakePublicServices();
    const other = { ...fictionalPublicWorkspace.event, id: fictionalId(56), name: 'Fictional other event' };
    vi.mocked(services.events.list).mockResolvedValue({ events: [other] });
    render(<PublicEventsPage services={services} />);
    expect(await screen.findByRole('list', { name: 'Active events' })).toBeVisible();
    expect(screen.queryByText('Pick up where you left off')).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Your events' })).not.toBeInTheDocument();
  });

  it('says when the remembered place cannot be read instead of silently dropping the resume card', async () => {
    window.localStorage.setItem(rememberKey, '{not json');
    render(<PublicEventsPage services={fakePublicServices()} />);
    expect(await screen.findByText(/previous scoring place could not be restored/)).toBeVisible();
    expect(screen.queryByText('Pick up where you left off')).not.toBeInTheDocument();
  });

  it('leaves the warning to the app when it already showed it at launch', async () => {
    window.localStorage.setItem(rememberKey, '{not json');
    render(<PublicEventsPage services={fakePublicServices()} restoreWarningShown />);
    await screen.findByRole('list', { name: 'Active events' });
    expect(screen.queryByText(/previous scoring place could not be restored/)).not.toBeInTheDocument();
  });

  it('says plainly when the directory could not load', async () => {
    const services = fakePublicServices();
    vi.mocked(services.events.list).mockRejectedValue(new Error('Fictional outage'));
    render(<PublicEventsPage services={services} />);
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load events right now. Check your connection and try again.");
    expect(screen.queryByText(/date order/)).not.toBeInTheDocument();
  });
});

describe('resuming a round', () => {
  it('opens Score for an unfinished group even when the golfer last looked at the cards', async () => {
    const place = rememberPlace('cards');
    window.history.replaceState(null, '', placeHash(place, 'cards', true));
    render(<PublicEventsPage services={fakePublicServices()} />);
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Enter scores' })).toHaveAttribute('aria-pressed', 'true'); });
    expect(screen.getByRole('button', { name: 'Scorecards' })).toHaveAttribute('aria-pressed', 'false');
    expect(JSON.parse(window.localStorage.getItem(rememberKey) ?? '{}')).toMatchObject({ view: 'entry', holeNumber: 3 });
    // The resume marker is one-shot: the address now names the Score place, so a reload keeps it.
    expect(window.location.hash).not.toContain('resume');
  });

  it('opens the remembered place itself when the remembered tab is linked without the resume marker', async () => {
    const place = rememberPlace('cards');
    window.history.replaceState(null, '', placeHash(place));
    render(<PublicEventsPage services={fakePublicServices()} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    expect(screen.getByRole('button', { name: 'Scorecards' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the cards for a group that has finished every hole', async () => {
    const place = rememberPlace('cards');
    window.history.replaceState(null, '', placeHash(place, 'cards', true));
    const services = fakePublicServices();
    vi.mocked(services.scores.load).mockResolvedValue(finishedGroupTwo());
    render(<PublicEventsPage services={services} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    expect(screen.getByRole('button', { name: 'Scorecards' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('honors a link to a different tab than the remembered place', async () => {
    const place = rememberPlace('cards');
    window.history.replaceState(null, '', placeHash(place, 'games'));
    render(<PublicEventsPage services={fakePublicServices()} />);
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Games' })).toHaveAttribute('aria-pressed', 'true'); });
    expect(screen.getByRole('button', { name: 'Enter scores' })).toHaveAttribute('aria-pressed', 'false');
  });
});
