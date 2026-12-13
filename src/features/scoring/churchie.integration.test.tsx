import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupUser } from '../../test/user-event';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OwnerScoresView } from './OwnerScoresView';
import { churchieFixture } from '../../domain/churchie.test-support';
import { backToScores, memoryScores, deferred, openGolferSpecials } from './scoring.test-support';
import { RoundGamesPanel } from '../games';
import { RoundLeaderboard } from '../leaderboard';
import { SavedScorecards } from './SavedScorecards';
import { draftFromGame, buildGame } from '../games/game-draft';
import { GameSettings } from '../games/GameSettings';
import { createScoresClient } from '../../client/scoring';
import { EventChangedError } from '../../client/events';
import { useState } from 'react';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { calculateGameResults } from '../../domain/stableford';
import type { ChurchieGameDefinition } from '../../domain/churchie';
import { defaultChurchieSpecials } from '../../domain/churchie';

beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); } },
  });
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});
describe('Churchie workflow integration', () => {
  // A long multi-step workflow: about 1.5 seconds alone, but over 5 on loaded CI runners.
  it('keeps invalid v2 counts visible and blocks every group request before saving specials with the ordinary score path', { timeout: 15_000 }, async () => {
    const f = churchieFixture();
    const game: ChurchieGameDefinition = { ...f.game, version: 2, enabledSpecials: defaultChurchieSpecials };
    const base = f.round();
    const initial: RoundScores = { ...base, churchyRulesVersions: [1, 2], games: {
      configuration: { eventId: base.eventId, roundId: base.roundId, etag: f.extras.gameEtag, games: [game] },
      results: calculateGameResults([game], f.snapshot, base.cards),
    } };
    const store = memoryScores(initial);
    render(<OwnerScoresView client={store.client} eventId={initial.eventId} roundId={initial.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Fictional golfer 2 score' }), { target: { value: '6' } });
    await openGolferSpecials(user, 'Fictional golfer 1');
    await user.click(screen.getByRole('button', { name: 'Dots for Fictional golfer 1' }));
    let dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByText('Edit counts'));
    fireEvent.change(dialog.getByLabelText('Sandy count', { selector: 'input' }), { target: { value: '2' } });
    fireEvent.change(dialog.getByLabelText('Other dots'), { target: { value: '-1.5' } });
    expect(dialog.getByLabelText('Other dots')).toHaveValue('-1.5');
    expect(screen.getByRole('alert')).toHaveTextContent('nonnegative whole numbers');
    await user.click(screen.getByRole('button', { name: 'Return to score entry' }));
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(store.client.save).not.toHaveBeenCalled();
    expect(screen.getByText(/Nothing sent. Check every intended entry/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Hole 1 · specials' })).toBeVisible();
    await openGolferSpecials(user, 'Fictional golfer 1');
    await user.click(screen.getByRole('button', { name: 'Dots for Fictional golfer 1' }));
    dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText('Other dots')).toHaveValue('-1.5');
    fireEvent.change(dialog.getByLabelText('Other dots'), { target: { value: '3' } });
    await user.click(dialog.getByLabelText(/Sticky confirmed/));
    await user.click(screen.getByRole('button', { name: 'Return to score entry' }));
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(store.client.save).toHaveBeenCalledTimes(2);
    expect(vi.mocked(store.client.save).mock.calls[0]?.[4]).toMatchObject({ kind: 'strokes', strokes: 4,
      churchy: { version: 2, sandyCount: 2, otherDots: 3, sticky: true } });
    expect(vi.mocked(store.client.save).mock.calls[1]?.[4]).toMatchObject({ kind: 'strokes', strokes: 6 });
  });
  it('distinguishes two saved Churchie groups and selects the current group result and declaration identity', async () => {
    const f = churchieFixture();
    const first: ChurchieGameDefinition = { ...f.game, version: 2, enabledSpecials: defaultChurchieSpecials };
    const second: ChurchieGameDefinition = { ...first, id: '00000000-0000-4000-8000-000000000703',
      groupNumber: 2, playerIds: f.cards.slice(4).map((card) => card.playerId) };
    const base = f.round();
    const games = [first, second];
    const round: RoundScores = { ...base, churchyRulesVersions: [1, 2], games: {
      configuration: { eventId: base.eventId, roundId: base.roundId, etag: f.extras.gameEtag, games },
      results: calculateGameResults(games, f.snapshot, base.cards),
    } };
    const store = memoryScores(round);
    render(<OwnerScoresView client={store.client} eventId={round.eventId} roundId={round.roundId} onSessionExpired={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await userEvent.click(screen.getByRole('button', { name: 'Games' }));
    expect(screen.getAllByRole('region', { name: 'Churchie · Group 1 results' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: 'Churchie · Group 2 results' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit Churchie · Group 1' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit Churchie · Group 2' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Enter scores' }));
    await userEvent.selectOptions(screen.getByLabelText('View group'), '2');
    const entry = within(screen.getByRole('article', { name: 'Fictional golfer 5 scorecard' }));
    expect(entry.getByLabelText('Strokes off the low player: 0')).toHaveTextContent(', SO 0');
    expect(entry.queryByText(/Churchie relative handicap|Relative strokes this hole/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next: specials' }));
    await userEvent.click(screen.getByRole('tab', { name: /^Fictional golfer 5 ·/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Dots for Fictional golfer 5' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByLabelText(/Sticky confirmed/));
    await userEvent.click(screen.getByRole('button', { name: 'Return to score entry' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(await screen.findByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(vi.mocked(store.client.save).mock.calls[0]?.[4].churchy).toMatchObject({ gameId: second.id, version: 2, sticky: true });
  });
  it('creates Churchie as a separate owner game with an explicit saved foursome, swapped order and exact stake, retaining peers', async () => {
    const f = churchieFixture();
    const saved = f.round();
    const initial: RoundScores = { ...saved, setupLocked: false, churchyRulesVersions: [1, 2, 3], games: { configuration: {
      eventId: saved.eventId, roundId: saved.roundId, etag: f.extras.gameEtag, games: [f.skins],
    }, results: calculateGameResults([f.skins], f.snapshot, f.cards) } };
    const record = vi.fn<(games: readonly RoundGameDefinition[]) => void>();
    function Harness() {
      const [round, setRound] = useState(initial);
      return <RoundGamesPanel round={round} busy={false} onDirtyChange={vi.fn()} onRefresh={() => Promise.resolve(round)}
        onSave={(games, expectedEtag, id) => {
          record(games);
          const next = { ...round, games: { configuration: { eventId: round.eventId, roundId: round.roundId,
            etag: 'fictional-next-game', games }, results: calculateGameResults(games, f.snapshot, round.cards) } };
          setRound(next);
          return Promise.resolve({ round: next, change: { id, eventId: round.eventId, roundId: round.roundId, expectedEtag,
            before: round.games?.configuration.games ?? [], after: games, recordedAt: '2026-01-01T00:00:00Z',
            recordedBy: { tenantId: '00000000-0000-4000-8000-000000000501', objectId: '00000000-0000-4000-8000-000000000502' } } });
        }} />;
    }
    render(<Harness />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Add game' }));
    await user.selectOptions(screen.getByLabelText('Game type'), 'churchy');
    await user.selectOptions(screen.getByLabelText('Churchie playing group'), '1');
    await user.selectOptions(screen.getByLabelText('Choose Churchie partners'), 'tee');
    await user.type(screen.getByLabelText('$ per dot'), '1.00');
    const second = f.game.playerIds[1];
    if (!second) throw new Error('Missing fictional group member');
    await user.selectOptions(screen.getByLabelText('Churchie P1'), second);
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    expect(await screen.findByText('Game settings saved.')).toBeVisible();
    expect(record).toHaveBeenCalledWith([f.skins, expect.objectContaining({ kind: 'churchy', name: 'Churchie', version: 3, orderMode: 'tee',
      amountPerDotMinor: 100, groupNumber: 1, playerIds: [second, f.game.playerIds[0], ...f.game.playerIds.slice(2)] })]);
  });
  it('leaves nonselected group scorecards unchanged instead of adding fake zero or unavailable Churchie rows', () => {
    const f = churchieFixture();
    render(<SavedScorecards round={f.round()} groupNumber={2} busy={false} onGroupChange={vi.fn()} onEnterScores={vi.fn()} />);
    expect(screen.queryByText(/Churchie/)).toBeNull();
    expect(screen.queryByText(/Earned dots/)).toBeNull();
  });
  it('specials-only edit uses the same score transaction, remains on hole until acknowledgement, and guards/discards drafts', async () => {
    const f = churchieFixture();
    const initial = f.round();
    const store = memoryScores(initial);
    const original = vi.mocked(store.client.save).getMockImplementation();
    if (!original) throw new Error('Missing fictional saver');
    render(<OwnerScoresView client={store.client} eventId={initial.eventId} roundId={initial.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await openGolferSpecials(user, 'Fictional golfer 1');
    await user.click(screen.getByRole('button', { name: 'Dots for Fictional golfer 1' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByLabelText(/Murphy called/));
    await user.click(dialog.getByRole('button', { name: /Opposing team presses/ }));
    await user.click(dialog.getByRole('button', { name: /Calling team presses back/ }));
    await user.click(dialog.getByRole('button', { name: 'Return to score entry' }));
    expect(screen.getByRole('button', { name: 'Discard unsaved scores' })).toBeEnabled();
    await backToScores(user);
    await user.click(screen.getByRole('button', { name: 'Next hole' }));
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    const pending = deferred<Awaited<ReturnType<typeof store.client.save>>>();
    vi.mocked(store.client.save).mockReturnValueOnce(pending.promise);
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    expect(screen.getByRole('heading', { name: 'Hole 1' })).toBeVisible();
    const call = vi.mocked(store.client.save).mock.calls[0];
    if (!call) throw new Error('Missing fictional score write');
    expect(call[4]).toMatchObject({ kind: 'strokes', strokes: 4, churchy: { murphy: true, murphyPresses: 2 } });
    await act(async () => { pending.resolve(await original(...call)); });
    expect(await screen.findByRole('heading', { name: 'Hole 2' })).toBeVisible();
    expect(store.client.save).toHaveBeenCalledOnce();
  });
  it('reviewing a Churchie-only draft after its game was deleted adopts the refreshed strokes', async () => {
    const f = churchieFixture();
    const initial = f.round();
    const store = memoryScores(initial);
    render(<OwnerScoresView client={store.client} eventId={initial.eventId} roundId={initial.roundId} onSessionExpired={vi.fn()} />);
    const user = setupUser();
    await screen.findByRole('heading', { name: 'Round scorecard' });
    await user.click(screen.getByRole('button', { name: 'Enter scores' }));
    await openGolferSpecials(user, 'Fictional golfer 1');
    await user.click(screen.getByRole('button', { name: 'Dots for Fictional golfer 1' }));
    await user.click(within(screen.getByRole('dialog')).getByLabelText(/Murphy called/));
    await user.click(screen.getByRole('button', { name: 'Return to score entry' }));
    vi.mocked(store.client.save).mockRejectedValueOnce(new EventChangedError('Fictional changed card'));
    await user.click(screen.getByRole('button', { name: 'Save & Next Hole' }));
    const first = initial.cards[0];
    if (!first || !initial.games) throw new Error('Missing fictional golfer or games');
    const games = initial.games;
    // Another scorer saves 6 strokes, then someone deletes the Churchie game.
    act(() => {
      const current = store.read();
      store.replace({ ...current,
        games: { configuration: { ...games.configuration, etag: 'fictional-games-2',
          games: games.configuration.games.filter((game) => game.id !== f.game.id) },
        results: games.results.filter((result) => result.gameId !== f.game.id) },
        cards: current.cards.map((card) => card.playerId === first.playerId
          ? { ...card, etag: 'fictional-refreshed-card', holes: card.holes.map((hole) => hole.number === 1
            ? { ...hole, score: { kind: 'strokes', strokes: 6 } } : hole) } : card) });
    });
    await user.click(screen.getByRole('button', { name: 'Refresh saved round' }));
    const row = within(screen.getByRole('article', { name: `${first.displayName} scorecard` }));
    await user.click(row.getByRole('button', { name: /Review my value/ }));
    expect(row.getByRole('textbox')).toHaveValue('6');
  });
  it.each([false, undefined])('hides every experimental surface for off/old capability %s while retaining known definitions and ordinary games', (enabled) => {
    const f = churchieFixture();
    const round = { ...f.round(), ...(enabled === undefined ? {} : { churchyEnabled: enabled }) };
    if (enabled === undefined) Reflect.deleteProperty(round, 'churchyEnabled');
    render(<><RoundGamesPanel round={round} busy={false} onDirtyChange={vi.fn()} onSave={vi.fn()} onRefresh={vi.fn()} />
      <RoundLeaderboard round={round} busy={false} onManageGames={vi.fn()} />
      <SavedScorecards round={round} groupNumber={1} busy={false} onGroupChange={vi.fn()} onEnterScores={vi.fn()} /></>);
    expect(screen.queryByText(/Churchie/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit Fictional Skins' })).toBeVisible();
    expect(round.games?.configuration.games[0]).toEqual(f.game);
  });
  it('builds explicit owner group/order and exact dollar entry without Stableford/Skins controls', () => {
    const f = churchieFixture();
    const onChange = vi.fn();
    render(<GameSettings draft={draftFromGame(f.game)} churchieEnabled groups={f.snapshot.groups} roster={f.cards}
      disabled={false} saveDisabled={false} cancelDisabled={false} retry={false} onChange={onChange} onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByLabelText('$ per dot')).toHaveValue('1.00');
    expect(screen.queryByLabelText('Points preset')).toBeNull();
    // Churchie always compares net balls, so its Net or gross card offers no Gross.
    expect(screen.queryByRole('radio', { name: 'Gross' })).toBeNull();
    fireEvent.click(screen.getByText('Partners and rules'));
    expect(screen.getByText(/Holes 1–3 and 10–12/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('P1'), { target: { value: f.game.playerIds[1] } });
    const draft: unknown = onChange.mock.calls[0]?.[0];
    expect(draft).toMatchObject({ churchiePlayers: [f.game.playerIds[1], f.game.playerIds[0], ...f.game.playerIds.slice(2)] });
    expect(buildGame(draftFromGame(f.game), f.game.playerIds)).toEqual(f.game);
  });
  it('the real client retains and validates specials in request and acknowledgement, including disabled preserved extras', async () => {
    const f = churchieFixture();
    const round = f.round();
    const playerId = f.game.playerIds[0];
    if (!playerId) throw new Error('Missing fictional golfer');
    const score = { kind: 'strokes' as const, strokes: 4, churchy: f.extras };
    const change = { id: f.game.id, eventId: round.eventId, roundId: round.roundId, playerId,
      holeNumber: 1, expectedEtag: 'fictional-card-v1', before: score, after: score,
      recordedAt: '2026-01-01T00:00:00Z', recordedBy: { kind: 'public-score' as const, eventId: round.eventId } };
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ round, change }), { status: 200 }));
    const client = createScoresClient('http://127.0.0.1:9000', () => Promise.resolve(''), send, 'None');
    const result = await client.save(round.eventId, round.roundId, playerId, 1, score, change.expectedEtag, change.id, new AbortController().signal);
    expect(result.change.after.churchy).toEqual(f.extras);
    expect(send.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ score }));
  });
});
