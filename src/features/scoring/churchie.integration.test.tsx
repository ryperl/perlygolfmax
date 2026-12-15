import { render, screen } from '@testing-library/react';
import { setupUser } from '../../test/user-event';
import { tapGolfers } from '../../test/tap-order';
import { describe, expect, it, vi } from 'vitest';
import { churchieFixture } from '../../domain/churchie.test-support';
import { RoundGamesPanel } from '../games';
import { RoundLeaderboard } from '../leaderboard';
import { SavedScorecards } from './SavedScorecards';
import { draftFromGame } from '../games/game-draft';
import { GameSettings } from '../games/GameSettings';
import { createScoresClient } from '../../client/scoring';
import { useState } from 'react';
import type { RoundGameDefinition } from '../../domain/games';
import type { RoundScores } from '../../domain/scoring';
import { calculateGameResults } from '../../domain/stableford';

describe('Churchie workflow integration', () => {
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
    const names = f.game.playerIds.map((id) => f.cards.find((card) => card.playerId === id)?.displayName ?? '');
    // The order starts as the group's order; tapping P1 clears it, then golfer 2 goes first and the rest keep their order.
    await tapGolfers(user, [names[0] ?? '', names[1] ?? '', names[0] ?? '', names[2] ?? '']);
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
  it('builds an owner game with exact dollar entry and no Stableford or Gross controls', () => {
    const f = churchieFixture();
    render(<GameSettings draft={draftFromGame(f.game)} churchieEnabled churchieV3Supported groups={f.snapshot.groups}
      roster={f.cards} disabled={false} saveDisabled={false} cancelDisabled={false} retry={false} onChange={vi.fn()}
      onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByLabelText('$ per dot')).toHaveValue('1.00');
    expect(screen.queryByLabelText('Points preset')).toBeNull();
    // Churchie always compares net balls, so its Net or gross card offers no Gross.
    expect(screen.queryByRole('radio', { name: 'Gross' })).toBeNull();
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
