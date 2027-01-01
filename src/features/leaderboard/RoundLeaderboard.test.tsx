import { render, screen, within } from '@testing-library/react';
import { setupUser } from '../../test/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RoundLeaderboard } from './RoundLeaderboard';
import { fictionalStanding, leaderboardGames, leaderboardRound, teamLeaderboardGame, teamLeaderboardRound } from '../../client/leaderboard.test-support';
import { fictionalRoundScores } from '../../client/scoring.test-support';
import { fictionalId, fictionalProfile } from '../../client/catalog.test-support';
import { calculateGameResults } from '../../domain/stableford';
import { strokeGameCards, strokeGameFixture, strokeGamesRound } from '../../domain/stroke-games.test-support';
import { matchGamesFixture } from '../../domain/match-games.test-support';
import { calculateInternalSettlements } from '../../domain/internal-games';
import { wolfForHole } from '../../domain/wolf';
import type { WolfGameDefinition } from '../../domain/wolf';
import type { DotsGameDefinition } from '../../domain/dots';
import { ninesLinkedRound } from '../../domain/nines-linked.test-support';
import { sixesLinkedRound } from '../../domain/sixes-linked.test-support';

function linkedRound() {
  const f = matchGamesFixture();
  const anchor = f.ids[0];
  if (!anchor) throw new Error('Missing fictional anchor');
  const wolf: WolfGameDefinition = { ...f.wolf, version: 2, stakeMinor: 50 };
  const dots: DotsGameDefinition = { id: fictionalId(997), name: 'Fictional specials', kind: 'dots', version: 1,
    groupNumber: 1, playerIds: f.ids, mode: 'linked', linkedGameId: wolf.id, specials: [{ kind: 'sandy', units: 1 }] };
  const cards = f.cards.map((card) => card.playerId === anchor ? { ...card, holes: card.holes.map((hole) => {
    const wolfId = wolfForHole(wolf, { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups }, hole.number);
    const partnerId = f.ids.find((id) => id !== wolfId);
    if (!partnerId) throw new Error('Missing fictional partner');
    return { ...hole, score: { ...hole.score,
      wolf: hole.number <= 16 ? [{ number: hole.number, choice: {
        gameId: wolf.id, gameEtag: 'fictional-game-revision', mode: 'partner' as const, partnerId,
      } }] : [],
      dots: hole.number === 1 ? [{ number: 1, gameId: dots.id, gameEtag: 'fictional-game-revision',
        players: [{ playerId: anchor, counts: { sandy: 2 }, calls: [] }], contests: [] }] : [],
    } };
  }) } : card);
  const base = f.round(cards, [wolf, dots]);
  const results = base.games?.results;
  if (!results) throw new Error('Missing fictional results');
  return { f, wolf, dots, round: { ...base,
    internalSettlements: calculateInternalSettlements([wolf, dots], results, base) } };
}

describe('round leaderboard', () => {
  it('defaults an explicit Wolf + Dots link to combined ranked totals and net money, retaining per-game views', async () => {
    const { round, wolf, dots } = linkedRound();
    const user = setupUser();
    render(<RoundLeaderboard round={round} busy={false} onManageGames={vi.fn()} />);
    const choice = screen.getByLabelText('Leaderboard game');
    expect(choice).toHaveValue(`combined:${wolf.id}:${dots.id}`);
    const board = screen.getByRole('list', { name: 'Combined standings' });
    const rows = [...board.children];
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent('Fictional golfer 1');
    expect(rows[0]).toHaveTextContent(/\+\$2.00/);
    expect(rows[0]).toHaveTextContent('Wolf 0 + Dots 2');
    expect(rows[0]).toHaveTextContent('Wolf 16/18');
    expect(screen.getAllByLabelText('Tied position 1')).toHaveLength(2);
    expect(screen.getAllByLabelText('Tied position 3')).toHaveLength(2);
    expect(screen.getByText('Provisional settlement · Not paid')).toBeVisible();
    await user.selectOptions(choice, wolf.id);
    expect(screen.queryByRole('list', { name: 'Combined standings' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Standings' })).getAllByLabelText('Tied position 1')).toHaveLength(4);
    await user.selectOptions(choice, `combined:${wolf.id}:${dots.id}`);
    expect(screen.getByRole('list', { name: 'Combined standings' })).toBeVisible();
  });

  it('offers combined Nines + Dots standings in points, ranked by both sources', () => {
    const { round, nines, dots } = ninesLinkedRound();
    render(<RoundLeaderboard round={round} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByLabelText('Leaderboard game')).toHaveValue(`combined:${nines.id}:${dots.id}`);
    expect(screen.getByRole('option', { name: 'Fictional Nines + Fictional Dots · Group 1 · Combined' })).toBeInTheDocument();
    const rows = [...screen.getByRole('list', { name: 'Combined standings' }).children];
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Fictional golfer 1');
    expect(rows[0]).toHaveTextContent('56 points');
    expect(rows[0]).toHaveTextContent('Nines 54 + Dots 2');
    expect(rows[0]).toHaveTextContent('Nines 18/18 · Dots 18/18');
  });

  it('offers combined 3s + Dots standings in points, named after 3s', () => {
    const { round, sixes, dots } = sixesLinkedRound({ rotationHoles: 3 });
    render(<RoundLeaderboard round={round} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByLabelText('Leaderboard game')).toHaveValue(`combined:${sixes.id}:${dots.id}`);
    expect(screen.getByRole('option', { name: 'Fictional 3s + Fictional Dots · Group 1 · Combined' })).toBeInTheDocument();
    const rows = [...screen.getByRole('list', { name: 'Combined standings' }).children];
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent('2 points');
    expect(rows[0]).toHaveTextContent('3s 0 + Dots 2');
    expect(rows[0]).toHaveTextContent('3s 18/18 · Dots 18/18');
  });

  it('opens one group on its combined total even when another game is listed first', () => {
    const { f, round, wolf, dots } = linkedRound();
    if (!round.games) throw new Error('Missing fictional games');
    const games = [f.ballDrop, wolf, dots];
    const oneGroup = { ...round, groups: round.groups.slice(0, 1), games: {
      configuration: { ...round.games.configuration, games },
      results: calculateGameResults(games, f.snapshot, round.cards) } };
    render(<RoundLeaderboard round={oneGroup} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByLabelText('Leaderboard game')).toHaveValue(`combined:${wolf.id}:${dots.id}`);
  });

  it('keeps an event-wide game as the default for several groups and does not fabricate a combined view after its link disappears', async () => {
    const { f, round, wolf, dots } = linkedRound();
    if (!round.games) throw new Error('Missing fictional games');
    const games = [f.ballDrop, wolf, dots];
    const otherGroup = { number: 2, playerIds: [fictionalId(980)], startingHole: 1 };
    const withField = { ...round, groups: [...round.groups, otherGroup], games: { configuration: { ...round.games.configuration, games },
      results: calculateGameResults(games, f.snapshot, round.cards) } };
    const view = render(<RoundLeaderboard round={withField} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByLabelText('Leaderboard game')).toHaveValue(f.ballDrop.id);
    await setupUser().selectOptions(screen.getByLabelText('Leaderboard game'), `combined:${wolf.id}:${dots.id}`);
    view.rerender(<RoundLeaderboard round={{ ...round, internalSettlements: [], games: {
      configuration: { ...round.games.configuration, games: [wolf] },
      results: round.games.results.filter((result) => result.gameId === wolf.id),
    } }} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByLabelText('Leaderboard game')).toHaveValue(wolf.id);
    expect(screen.queryByRole('list', { name: 'Combined standings' })).not.toBeInTheDocument();
  });

  it.each(['gross', 'net'] as const)('shows only awarded %s Skins golfers and restores winners after refresh', (basis) => {
    const f = strokeGameFixture(9, 16);
    const skins = { ...f.skins, basis: 'gross' as const, carryovers: false };
    const makeRound = (strokes: readonly number[], basis: 'gross' | 'net') => {
      const cards = strokeGameCards(f.cards, 1, strokes.map((value) => ({ kind: 'strokes' as const, strokes: value })));
      const game = { ...skins, basis };
      const original = strokeGamesRound({ ...f, cards, skins: game });
      return { ...original, games: { ...original.games, configuration: { ...original.games?.configuration,
        eventId: original.eventId, roundId: original.roundId, etag: 'fictional-games', games: [game] },
        results: calculateGameResults([game], f.snapshot, cards) } };
    };
    const initial = makeRound([3, ...Array<number>(15).fill(4)], basis);
    const view = render(<RoundLeaderboard round={initial} busy={false} onManageGames={vi.fn()} />);
    const list = screen.getByRole('list', { name: 'Standings' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(list).toHaveTextContent('Fictional golfer 1');
    expect(screen.queryByLabelText('0 skins')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next standings' })).not.toBeInTheDocument();
    view.rerender(<RoundLeaderboard round={makeRound([4, 3, ...Array<number>(14).fill(4)], basis)} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByRole('list', { name: 'Standings' })).toHaveTextContent('Fictional golfer 2');
    expect(screen.queryByRole('heading', { name: 'Fictional golfer 1', level: 4 })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Position 1')).toBeVisible();
  });
  it('retains pending and unavailable Skins results instead of treating them as zero wins', () => {
    const f = strokeGameFixture();
    const cards = strokeGameCards(f.cards, 1, [{ kind: 'unplayed' }]);
    const game = { ...f.skins, basis: 'net' as const };
    const original = strokeGamesRound({ ...f, cards, skins: game });
    if (!original.games) throw new Error('Missing fictional games.');
    const round = { ...original, games: { ...original.games,
      configuration: { ...original.games.configuration, games: [game] },
      results: original.games.results.filter((result) => result.gameId === game.id),
    } };
    const view = render(<RoundLeaderboard round={round} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByRole('region', { name: 'Awaiting scores' })).toHaveTextContent('Fictional golfer 1');
    expect(screen.getByText('No ranked scores yet.')).toBeVisible();
    const snapshot = { ...f.snapshot, players: f.snapshot.players.map((player, index) => index === 0 ? { ...player, handicapIndex: null } : player) };
    view.rerender(<RoundLeaderboard round={{ ...round, games: {
      ...round.games, results: calculateGameResults([game], snapshot, cards),
    } }} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByRole('region', { name: 'Unavailable results' })).toHaveTextContent('Fictional golfer 1');
    expect(screen.queryByLabelText('0 skins')).not.toBeInTheDocument();
  });
  it('pages only skin winners, preserves ties and does not retain a hidden search filter after a smaller refresh', async () => {
    const f = strokeGameFixture(18, 20);
    const game = { ...f.skins, carryovers: false };
    function makeRound(winners: number) {
      let cards = f.cards;
      for (let hole = 1; hole <= winners; hole++) {
        cards = strokeGameCards(cards, hole, f.cards.map((_, index) => ({
          kind: 'strokes', strokes: index === hole - 1 ? 3 : 4,
        })));
      }
      const original = strokeGamesRound({ ...f, cards, skins: game });
      if (!original.games) throw new Error('Missing fictional game.');
      return { ...original, games: { ...original.games,
        configuration: { ...original.games.configuration, games: [game] },
        results: original.games.results.filter((result) => result.gameId === game.id),
      } };
    }
    const view = render(<RoundLeaderboard round={makeRound(14)} busy={false} onManageGames={vi.fn()} />);
    const user = setupUser();
    expect(screen.getAllByLabelText('Tied position 1')).toHaveLength(12);
    await user.click(screen.getByRole('button', { name: 'Next standings' }));
    expect(screen.getAllByLabelText('Tied position 1')).toHaveLength(2);
    await user.type(screen.getByRole('searchbox'), '14');
    expect(screen.getByRole('list', { name: 'Standings' })).toHaveTextContent('Fictional golfer 14');
    expect(screen.queryByLabelText('0 skins')).not.toBeInTheDocument();
    view.rerender(<RoundLeaderboard round={makeRound(1)} busy={false} onManageGames={vi.fn()} />);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Standings' })).toHaveTextContent('Fictional golfer 1');
    expect(screen.getByLabelText('Position 1')).toBeVisible();
  });
  it('shows an honest empty Skins state for known zero awards while leaving Ball Drop zero scores visible', async () => {
    const f = strokeGameFixture();
    const original = strokeGamesRound(f);
    const view = render(<RoundLeaderboard round={original} busy={false} onManageGames={vi.fn()} />);
    await setupUser().selectOptions(screen.getByLabelText('Leaderboard game'), f.skins.id);
    expect(screen.getByText('No skins awarded yet.')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Standings' })).not.toBeInTheDocument();
    await setupUser().selectOptions(screen.getByLabelText('Leaderboard game'), f.ballDrop.id);
    expect(screen.getByRole('list', { name: 'Standings' })).toHaveTextContent('Fictional team 1');
    expect(screen.getByLabelText('0 to par')).toBeVisible();
    view.rerender(<RoundLeaderboard round={original} busy={false} onManageGames={vi.fn()} />);
  });
  it('renders the same server standings for an admitted viewer and never offers setup repair controls', () => {
    const round = { ...leaderboardRound, permissions: { role: 'viewer' as const, writePlayerIds: [], canManageGames: false } };
    const manage = vi.fn();
    const view = render(<RoundLeaderboard round={round} busy={false} onManageGames={manage} />);
    expect(screen.getByRole('list', { name: 'Standings' })).toBeVisible();
    expect(screen.getAllByLabelText('Tied position 1')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Configure|Update team/ })).not.toBeInTheDocument();
    view.rerender(<RoundLeaderboard round={{ ...round, eventStatus: 'archived' }} busy={false} onManageGames={manage} />);
    expect(screen.getByRole('alert')).toHaveTextContent('event owner only');
    expect(screen.queryByRole('list', { name: 'Standings' })).not.toBeInTheDocument();
    expect(manage).not.toHaveBeenCalled();
  });
  it('searches and pages a large field while retaining full-field positions and personal tee context', async () => {
    if (!leaderboardRound.games) throw new Error('Missing fictional games.');
    const first = leaderboardRound.games.configuration.games[0];
    if (!first) throw new Error('Missing fictional game.');
    const players = Array.from({ length: 40 }, (_, index) => ({
      ...fictionalStanding(index + 1, 100 - index, 9), playerId: fictionalId(index + 1),
      displayName: `Fictional golfer ${String(index + 1).padStart(2, '0')}`,
    }));
    const round = { ...leaderboardRound,
      playerTees: [{ playerId: fictionalId(40), profile: { ...fictionalProfile, name: 'Fictional personal Silver' } }],
      games: { ...leaderboardRound.games, results: [{ gameId: first.id, players }] },
    };
    const { rerender } = render(<RoundLeaderboard round={round} busy={false} onManageGames={vi.fn()} />);
    const user = setupUser();
    expect(within(screen.getByRole('list', { name: 'Standings' })).getAllByRole('listitem')).toHaveLength(12);
    await user.click(screen.getByRole('button', { name: 'Next standings' }));
    expect(screen.getByLabelText('Position 13')).toBeVisible();
    await user.type(screen.getByRole('searchbox'), '40');
    expect(screen.getByLabelText('Position 40')).toBeVisible();
    expect(screen.getByText('Fictional personal Silver / Fictional A')).toBeVisible();
    rerender(<RoundLeaderboard round={{ ...round }} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByRole('searchbox')).toHaveValue('40');
    await user.clear(screen.getByRole('searchbox'));
    expect(screen.getByLabelText('Position 1')).toBeVisible();
    await user.type(screen.getByRole('searchbox'), 'no such fictional golfer');
    expect(screen.getByText('No leaderboard entries match your search.')).toBeVisible();
  });
  it('shows tied live positions, signed saved points, holes played and explicit unranked reasons', () => {
    const { container } = render(<RoundLeaderboard round={leaderboardRound} busy={false} onManageGames={vi.fn()} />);
    const rows = within(screen.getByRole('list', { name: 'Standings' })).getAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('heading').textContent)).toEqual([
      'Fictional golfer 2', 'Fictional golfer 3', 'Fictional golfer 1', 'Fictional golfer 4',
    ]);
    expect(screen.getAllByLabelText('Tied position 1')).toHaveLength(2);
    expect(screen.getByLabelText('Position 3')).toBeVisible();
    expect(screen.getByLabelText('0 points')).toBeVisible();
    expect(screen.getByLabelText('-2 points')).toBeVisible();
    expect(rows[0]).toHaveTextContent('2/9 holes · In progress');
    expect(rows[1]).toHaveTextContent('9/9 holes · Complete');
    expect(screen.getByText(/Provisional standings/)).toBeVisible();
    expect(screen.getByRole('region', { name: 'Awaiting scores' })).toHaveTextContent('Fictional golfer 5');
    const unavailable = screen.getByRole('region', { name: 'Unavailable results' });
    expect(unavailable).toHaveTextContent('No captured Handicap Index is available.');
    expect(unavailable).not.toHaveTextContent('0/9');
    expect(screen.getByText(leaderboardRound.eventName)).toBeVisible();
    expect(screen.getByRole('heading', { name: `Leaderboard · ${leaderboardRound.roundName}` })).toBeVisible();
    expect(container.textContent).not.toContain(leaderboardRound.eventId);
  });
  it('switches games with native controls, retains selection after refresh and exposes the configured basis', async () => {
    const view = render(<RoundLeaderboard round={leaderboardRound} busy={false} onManageGames={vi.fn()} />);
    const user = setupUser();
    const select = screen.getByRole('combobox', { name: 'Leaderboard game' });
    await user.selectOptions(select, leaderboardGames[1]?.id ?? '');
    expect(screen.getByText('Modified Stableford · Gross')).toBeVisible();
    const rows = within(screen.getByRole('list', { name: 'Standings' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Fictional golfer 6');
    expect(screen.getAllByLabelText('Tied position 2')).toHaveLength(2);
    view.rerender(<RoundLeaderboard round={{ ...leaderboardRound, lastUpdatedAt: '2026-01-03T00:00:00Z' }} busy={false} onManageGames={vi.fn()} />);
    expect(select).toHaveValue(leaderboardGames[1]?.id);
    select.focus();
    expect(select).toHaveFocus();
    expect(window.location.hash).not.toContain('leaderboard');
  });
  it('shows completed game cards without calling them final or applying a tie-break', () => {
    const first = leaderboardGames[0];
    if (!first || !leaderboardRound.games) throw new Error('Missing fictional games.');
    render(<RoundLeaderboard round={{ ...leaderboardRound, games: {
      ...leaderboardRound.games, results: [{ gameId: first.id, players: [fictionalStanding(1, 0, 9)] }],
    } }} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByText('Saved points · All game cards complete.')).toBeVisible();
    expect(screen.queryByText(/not round finalization/)).not.toBeInTheDocument();
    expect(screen.getByText(/no tie-break is applied/)).toBeVisible();
    expect(screen.queryByText(/Provisional standings/)).not.toBeInTheDocument();
  });
  it.each(['active', 'archived'] as const)('handles no configured games for %s rounds without inventing a gross leaderboard', async (eventStatus) => {
    const manage = vi.fn();
    render(<RoundLeaderboard round={{ ...fictionalRoundScores, eventStatus }} busy={false} onManageGames={manage} />);
    expect(screen.getByText(/No games configured/)).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Standings' })).not.toBeInTheDocument();
    await setupUser().click(screen.getByRole('button', { name: eventStatus === 'active' ? 'Configure a game' : 'View games' }));
    expect(manage).toHaveBeenCalledOnce();
  });
  it('does not turn missing results or entirely unplayed cards into a zero-point winner', () => {
    const games = leaderboardRound.games;
    if (!games) throw new Error('Missing fictional games.');
    const view = render(<RoundLeaderboard round={{ ...leaderboardRound, games: { ...games, results: [] } }} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByText(/Leaderboard results are unavailable/)).toBeVisible();
    view.rerender(<RoundLeaderboard round={{ ...leaderboardRound, games: {
      ...games, results: [{ gameId: leaderboardGames[0]?.id ?? '', players: [fictionalStanding(1, null)] }],
    } }} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByText('No ranked scores yet.')).toBeVisible();
    expect(screen.queryByLabelText('0 points')).not.toBeInTheDocument();
  });

  it('ranks saved team totals with member context, not underlying individual components', () => {
    const { container } = render(<RoundLeaderboard round={teamLeaderboardRound} busy={false} onManageGames={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Team standings' })).toBeVisible();
    const rows = within(screen.getByRole('list', { name: 'Standings' })).getAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('heading').textContent)).toEqual(['Fictional team 2', 'Fictional team 1']);
    expect(rows[1]).toHaveTextContent('Fictional golfer 1 · Fictional golfer 2');
    expect(rows[1]).toHaveTextContent('1/9 holes · In progress');
    expect(screen.getByRole('region', { name: 'Unavailable results' })).toHaveTextContent('Fictional team 3');
    expect(screen.getByText(/Teams may have played different/)).toBeVisible();
    expect(container.textContent).not.toContain(teamLeaderboardGame.teams[0]?.id);
  });

  it('keeps stale and missing team results unranked and offers assignment repair without individual fallback', async () => {
    const games = teamLeaderboardRound.games;
    const result = games?.results[0];
    if (!games || !result) throw new Error('Missing fictional teams.');
    const onManageGames = vi.fn();
    const view = render(<RoundLeaderboard round={{ ...teamLeaderboardRound, games: {
      ...games, results: [{ ...result, teams: [], teamSetupRequired: true }],
    } }} busy={false} onManageGames={onManageGames} />);
    expect(screen.queryByRole('list', { name: 'Standings' })).not.toBeInTheDocument();
    await setupUser().click(screen.getByRole('button', { name: 'Update team assignments' }));
    expect(onManageGames).toHaveBeenCalledOnce();
    view.rerender(<RoundLeaderboard round={{ ...teamLeaderboardRound, games: {
      ...games, results: [{ gameId: result.gameId, players: result.players }],
    } }} busy={false} onManageGames={onManageGames} />);
    expect(screen.getByText(/Leaderboard results are unavailable/)).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Standings' })).not.toBeInTheDocument();
  });
});

describe('round leaderboard pending Dots contests', () => {
  it('says which earlier hole a carried KP waits on, and stays quiet once every KP is decided', () => {
    const f = strokeGameFixture(9);
    const holes = f.snapshot.teeProfile.holes.map((hole) => [2, 6].includes(hole.number) ? { ...hole, par: 3 } : hole);
    const snapshot = { ...f.snapshot, teeProfile: { ...f.snapshot.teeProfile, holes } };
    const ids = f.cards.map((card) => card.playerId);
    const winner = ids[0];
    if (!winner) throw new Error('Missing fictional golfer');
    const dots: DotsGameDefinition = { id: fictionalId(996), name: 'Fictional specials', kind: 'dots', version: 1,
      groupNumber: 1, playerIds: ids, mode: 'individual', stakeMinor: 100, specials: [{ kind: 'kp', units: 1 }] };
    const kp = (number: number) => ({ number, gameId: dots.id, gameEtag: 'fictional-game-revision', players: [],
      contests: [{ kind: 'kp' as const, status: 'awarded' as const, winnerId: winner }] });
    const round = (decided: readonly number[]) => {
      const cards = f.cards.map((card) => card.playerId === winner ? { ...card, holes: card.holes.map((hole) =>
        decided.includes(hole.number) ? { ...hole, score: { ...hole.score, dots: [kp(hole.number)] } } : hole) } : card);
      const base = strokeGamesRound({ ...f, snapshot, cards });
      return { ...base, games: { configuration: { eventId: base.eventId, roundId: base.roundId, etag: 'fictional-game-revision', games: [dots] },
        results: calculateGameResults([dots], snapshot, cards) } };
    };

    const { rerender } = render(<RoundLeaderboard round={round([6])} busy={false} onManageGames={vi.fn()} />);
    const waiting = screen.getByRole('region', { name: 'Waiting on contests' });
    expect(waiting).toHaveTextContent('Hole 2: pick the KP winner, or "No one on the green".');
    expect(waiting).toHaveTextContent("Hole 6: waiting on hole 2's KP, which carries to this hole.");

    rerender(<RoundLeaderboard round={round([2, 6])} busy={false} onManageGames={vi.fn()} />);
    expect(screen.queryByRole('region', { name: 'Waiting on contests' })).not.toBeInTheDocument();
    // A round nobody has started lists nothing, though every par 3 is technically pending.
    const blank = round([]);
    const unplayed = { ...blank, cards: blank.cards.map((card) => ({ ...card,
      holes: card.holes.map((hole) => ({ ...hole, score: { kind: 'unplayed' as const } })) })) };
    rerender(<RoundLeaderboard round={unplayed} busy={false} onManageGames={vi.fn()} />);
    expect(screen.queryByRole('region', { name: 'Waiting on contests' })).not.toBeInTheDocument();
  });
});
