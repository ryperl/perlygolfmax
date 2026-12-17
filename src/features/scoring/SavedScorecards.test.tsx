import { render, screen, within } from '@testing-library/react';
import { setupUser } from '../../test/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mixedTeeRound } from './tees.test-support';
import { fictionalChange, fictionalRoundScores, scoreResult } from '../../client/scoring.test-support';
import { SavedScorecards } from './SavedScorecards';
import { scorecardGamesFixture } from './scorecard-games.test-support';
import { withGameResults } from '../../client/scoring.test-support';
import { teamLeaderboardRound } from '../../client/leaderboard.test-support';
import { gameScoringLabel } from '../games';
import { strokeGameCards, strokeGameFixture, strokeGamesRound } from '../../domain/stroke-games.test-support';
import { calculateRoundDifferentials } from '../../domain/round-differential';
import { nassauLinkedRound } from '../../domain/nassau-dots.test-support';

function props() {
  return { round: fictionalRoundScores, groupNumber: 1, busy: false, onGroupChange: vi.fn(), onEnterScores: vi.fn() };
}
describe('golfer-facing round scorecards', () => {
  it('keeps differentials optional, shows every golfer when expanded and clears older responses', async () => {
    const source = strokeGameFixture(18, 8);
    const cards = source.cards.map((card, index) => index !== 7 ? card : { ...card,
      holes: card.holes.map((hole) => hole.number === 18 ? { ...hole, score: { kind: 'unplayed' as const } } : hole) });
    const base = strokeGamesRound({ ...source, cards });
    const round = { ...base, roundDifferentials: calculateRoundDifferentials(source.snapshot, cards) };
    const view = render(<SavedScorecards {...props()} round={round} />);
    const user = setupUser();
    const disclosure = screen.getByText('Round differentials', { selector: 'summary' });
    expect(view.container.querySelector('.round-differentials')).not.toBeVisible();
    expect(screen.getByRole('table', { name: 'Front nine scorecard' })).toBeVisible();
    await user.click(disclosure);
    const table = within(screen.getByRole('table', { name: 'Round differentials' }));
    expect(table.getAllByRole('row')).toHaveLength(9);
    expect(table.getByRole('row', { name: /Fictional golfer 5/ })).toHaveTextContent('0.0');
    expect(table.getByRole('row', { name: /Fictional golfer 8/ })).toHaveTextContent('—');
    expect(screen.getByRole('region', { name: 'Round differentials' })).toHaveTextContent('PCC assumed 0');
    await user.click(disclosure);
    expect(view.container.querySelector('.round-differentials')).not.toBeVisible();
    await user.click(within(screen.getByRole('table', { name: 'Front nine scorecard' }))
      .getByRole('button', { name: 'Open scorecard for Fictional golfer 1' }));
    expect(view.container.querySelector('.player-differential')).not.toBeVisible();
    await user.click(screen.getByText('Estimated differential', { selector: 'summary' }));
    expect(screen.getByRole('group', { name: 'Estimated round differential' })).toHaveTextContent('0.0');
    view.rerender(<SavedScorecards {...props()} round={base} />);
    expect(screen.queryByRole('region', { name: 'Round differentials' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Estimated round differential' })).not.toBeInTheDocument();
    expect(screen.queryByText('Round differentials', { selector: 'summary' })).not.toBeInTheDocument();
  });

  it('keeps server Course Handicap beside names across Front/Back/Full Card, game changes and refreshed projections', async () => {
    const { round, games } = scorecardGamesFixture();
    const values = [9, -2, null, null];
    const saved = { ...round, teeStrokeAllocation: true, courseHandicaps: round.cards.map((card, index) => ({
      playerId: card.playerId, courseHandicap: values[index] ?? null,
      ...(index === 2 ? { unavailableReason: 'missing-handicap-index' as const }
        : index === 3 ? { unavailableReason: 'uncaptured-handicap-index' as const } : {}),
    })) };
    const view = render(<SavedScorecards {...props()} round={saved} />);
    function checkNine(label: string) {
      const table = within(screen.getByRole('table', { name: `${label} scorecard` }));
      const name = table.getByRole('button', { name: 'Open scorecard for Fictional Player 1' }).parentElement;
      if (!name) throw new Error('Missing fictional name cell.');
      expect(within(name).getByLabelText('Course handicap: 9')).toHaveTextContent('CH 9');
      expect(table.getByLabelText('Course handicap: +2')).toHaveTextContent('CH +2');
      expect(table.getByLabelText('No captured Handicap Index')).toHaveTextContent('NH');
      expect(table.getByLabelText('Course handicap unavailable')).toHaveTextContent('CH —');
      expect(table.queryAllByRole('img')).toHaveLength(label === 'Front nine' ? 9 : 0);
    }
    checkNine('Front nine');
    checkNine('Back nine');
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Front 9' }));
    checkNine('Front nine');
    expect(screen.queryByRole('table', { name: 'Back nine scorecard' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back 9' }));
    checkNine('Back nine');
    expect(screen.queryByRole('table', { name: 'Front nine scorecard' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Full card' }));
    await user.selectOptions(screen.getByLabelText('Game'), games[1]?.id ?? '');
    checkNine('Front nine');
    checkNine('Back nine');
    await user.selectOptions(screen.getByLabelText('Game'), '');
    checkNine('Front nine');
    checkNine('Back nine');
    view.rerender(<SavedScorecards {...props()} round={{ ...saved, courseHandicaps: saved.courseHandicaps.map((entry, index) =>
      index === 0 ? { ...entry, courseHandicap: 7 } : entry) }} />);
    expect(screen.getAllByLabelText('Course handicap: 7')).toHaveLength(2);
    expect(screen.queryByLabelText('Course handicap: 9')).not.toBeInTheDocument();
    expect(screen.getAllByRole('img')).toHaveLength(7);
  });

  it('shows saved Ball Drop team projections and Skins awards on group and individual cards, never fictitious points', async () => {
    const f = strokeGameFixture();
    const cards = strokeGameCards(f.cards, 1, [{ kind: 'strokes', strokes: 3 }, { kind: 'strokes', strokes: 4 },
      { kind: 'strokes', strokes: 5 }, { kind: 'strokes', strokes: 6 }]);
    const round = strokeGamesRound({ ...f, cards });
    render(<SavedScorecards {...props()} round={round} />);
    const row = screen.getByRole('row', { name: 'Fictional team 1 · Fictional Ball Drop team to par' });
    expect(row).toHaveTextContent('Ball Drop');
    expect(row).toHaveTextContent('-1');
    expect(screen.getAllByRole('row', { name: /Fictional Ball Drop team to par/ })).toHaveLength(1);
    expect(screen.queryByText(/same saved team score to par/)).not.toBeInTheDocument();
    expect(screen.getByText('Counting balls: N net · G gross')).toBeVisible();
    await setupUser().click(screen.getByRole('button', { name: 'Open scorecard for Fictional golfer 1' }));
    expect(screen.getByRole('row', { name: 'Fictional team 1 · Fictional Ball Drop team to par' })).toHaveTextContent('-1');
    expect(screen.getByText('1/4 golfers shown')).toBeVisible();
    await setupUser().selectOptions(screen.getByLabelText('Game'), f.skins.id);
    expect(screen.getByRole('row', { name: 'Fictional golfer 1 · Fictional Skins skins' })).toHaveTextContent('1');
    expect(screen.queryByRole('row', { name: /team to par$/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Fictional team 1: counting net ball')).not.toBeInTheDocument();
    await setupUser().click(screen.getByRole('button', { name: 'Back to group scorecard' }));
    expect(screen.getByRole('row', { name: 'Fictional golfer 2 · Fictional Skins skins' })).toHaveTextContent('0');
  });
  it('keeps split competition teams distinct from the selected playing group', () => {
    const f = strokeGameFixture(9, 8);
    const original = strokeGamesRound(f);
    const ids = f.cards.map((card) => card.playerId);
    const first = [ids[0], ids[1], ids[4], ids[5]].filter((id): id is string => id !== undefined);
    const second = ids.filter((id) => !first.includes(id));
    render(<SavedScorecards {...props()} round={{ ...original, groups: [
      { number: 1, playerIds: first }, { number: 2, playerIds: second },
    ] }} />);
    expect(screen.getAllByRole('row', { name: /Fictional Ball Drop team to par/ })).toHaveLength(2);
    expect(screen.getAllByText('2/4 golfers shown')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /Open scorecard for Fictional golfer/ })).toHaveLength(4);
  });
  it('shows personal and default source rows per golfer and marks identical strokes relative to their own pars', () => {
    const round = mixedTeeRound();
    render(<SavedScorecards {...props()} round={round} />);
    expect(screen.getByText(/Default tee: Fictional Teal/)).toBeVisible();
    expect(screen.getByRole('rowheader', { name: 'Fictional Player 1 · Fictional Gold / Fictional personal category · personal tee' })).toBeVisible();
    expect(screen.getByRole('rowheader', { name: 'Fictional Player 2 · Fictional Teal / Fictional A · default tee' })).toBeVisible();
    const firstPar = screen.getByRole('rowheader', { name: 'Fictional Player 1 · Par' }).closest('tr');
    const otherPar = screen.getByRole('rowheader', { name: 'Fictional Player 2 · Par' }).closest('tr');
    if (!firstPar || !otherPar) throw new Error('Missing fictional source rows.');
    expect(within(firstPar).getAllByRole('cell')[0]).toHaveTextContent('5');
    expect(within(otherPar).getAllByRole('cell')[0]).toHaveTextContent('4');
    expect(screen.getAllByLabelText('Hole 1: 4, birdie')).toHaveLength(1);
    expect(screen.getAllByLabelText('Hole 1: 4, par')).toHaveLength(3);
  });
  it('automatically adds the first saved game, switches games for both group and individual cards, and supports strokes-only viewing', async () => {
    const { round, games } = scorecardGamesFixture(9);
    const { rerender } = render(<SavedScorecards {...props()} />);
    expect(screen.queryByLabelText('Game')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Round games' })).not.toBeInTheDocument();
    rerender(<SavedScorecards {...props()} round={round} />);
    const roundGames = screen.getByRole('region', { name: 'Round games' });
    expect(within(roundGames).getAllByRole('listitem')).toHaveLength(games.length);
    for (const game of games) expect(roundGames).toHaveTextContent(`${game.name} · ${gameScoringLabel(game)}`);
    expect(screen.getByLabelText('Game')).toHaveValue(games[0]?.id);
    expect(screen.getByRole('row', { name: 'Fictional Player 1 · Fictional standard points' })).toBeVisible();
    const user = setupUser();
    await user.selectOptions(screen.getByLabelText('Game'), games[1]?.id ?? '');
    expect(screen.getByRole('row', { name: 'Fictional Player 1 · Fictional modified points' })).toHaveTextContent('0');
    await user.click(screen.getByRole('button', { name: 'Open scorecard for Fictional Player 1' }));
    expect(screen.getByLabelText('Game')).toHaveValue(games[1]?.id);
    expect(screen.getByRole('row', { name: 'Fictional Player 1 · Fictional modified points' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Back to group scorecard' }));
    await user.selectOptions(screen.getByLabelText('Game'), '');
    expect(screen.queryByRole('row', { name: /points$/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open scorecard for Fictional Player 1' })).toBeVisible();
  });

  it('keeps team-game golfer scorecards free of the explanatory banner in group and expanded views', async () => {
    render(<SavedScorecards {...props()} round={teamLeaderboardRound} />);
    expect(screen.queryByText(/individual component points|See Games or Leaderboard for team totals/)).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Front nine scorecard' })).toBeVisible();
    await setupUser().click(screen.getByRole('button', { name: 'Open scorecard for Fictional golfer 1' }));
    expect(screen.getByRole('region', { name: 'Fictional golfer 1 full scorecard' })).toBeVisible();
    expect(screen.queryByText(/individual component points|See Games or Leaderboard for team totals/)).not.toBeInTheDocument();
    await setupUser().selectOptions(screen.getByLabelText('Game'), '');
    expect(screen.queryByText(/individual component points/)).not.toBeInTheDocument();
  });

  it('updates game points from new server projections and shows missing net inputs only once for both nines', async () => {
    const { round, games } = scorecardGamesFixture();
    const { rerender } = render(<SavedScorecards {...props()} round={round} />);
    const standard = games[0];
    if (!standard) throw new Error('Missing fictional standard game.');
    const edited = { ...standard, points: { ...standard.points, rows: standard.points.rows.map((row) => row.scoreToPar === 0 ? { ...row, points: 3 } : row) } };
    rerender(<SavedScorecards {...props()} round={withGameResults(round, [edited], 'games-v2')} />);
    const back = screen.getByRole('region', { name: 'Back nine scorecard' });
    expect(within(back).getByRole('row', { name: 'Fictional Player 1 · Fictional standard points' })).toHaveTextContent('54');
    rerender(<SavedScorecards {...props()} round={round} />);
    await setupUser().selectOptions(screen.getByLabelText('Game'), games[2]?.id ?? '');
    expect(screen.getAllByText(/Fictional Player 3: No captured Handicap Index/)).toHaveLength(1);
    expect(screen.getAllByRole('row', { name: 'Fictional Player 3 · Fictional net points' })).toHaveLength(2);
  });
  it('immediately shows a paper-style group grid in hole and group order, not an audit list', () => {
    const round = scoreResult().round;
    const { container } = render(<SavedScorecards {...props()} round={{
      ...round, layout: [...round.layout].reverse(), cards: [...round.cards].reverse(),
    }} />);
    const table = screen.getByRole('table', { name: 'Front nine scorecard' });
    expect(table).toBeVisible();
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Hole', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'Out', 'Total',
    ]);
    expect(within(table).getAllByRole('button').map((button) => button.textContent)).toEqual(round.cards.map((card) => card.displayName));
    const playerRow = within(table).getByRole('button', { name: 'Open scorecard for Fictional Player 1' }).closest('tr');
    if (!playerRow) throw new Error('Missing fictional player row.');
    expect(within(playerRow).getAllByRole('cell').at(-1)).toHaveTextContent('4*');
    expect(screen.queryByText(/history|request|revision|actor/i)).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i);
    expect(container.textContent).not.toContain(fictionalChange.recordedAt);
    expect(screen.queryByRole('columnheader', { name: /pickup/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /net|stableford/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Recorded strokes:|Saved card updated|No net or Stableford|unplayed · X/)).not.toBeInTheDocument();
  });
  it('opens an individual card directly from a golfer name and returns to the group', async () => {
    render(<SavedScorecards {...props()} round={scoreResult({ ...fictionalChange, after: { kind: 'picked-up', reportedStrokes: 7 } }).round} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Open scorecard for Fictional Player 1' }));
    const card = screen.getByRole('region', { name: 'Fictional Player 1 full scorecard' });
    expect(card).toBeVisible();
    expect(within(card).getByRole('table', { name: 'Front nine scorecard' })).toBeVisible();
    expect(card).toHaveTextContent('X7');
    expect(within(card).getByText('Incomplete')).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to group scorecard' }));
    expect(screen.getByRole('table', { name: 'Front nine scorecard' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Fictional Player 1 full scorecard' })).not.toBeInTheDocument();
  });
  it('provides explicit entry and group navigation and resets a player selection when changing groups', async () => {
    const input = props();
    const extra = fictionalRoundScores.cards.map((card, index) => ({ ...card, playerId: `00000000-0000-4000-8000-00000000010${String(index)}`, displayName: `Fictional Guest ${String(index + 1)}` }));
    const round = { ...input.round, cards: [...input.round.cards, ...extra], groups: [
      ...input.round.groups, { number: 2, playerIds: extra.map((card) => card.playerId) },
    ] };
    const { rerender } = render(<SavedScorecards {...input} round={round} />);
    const user = setupUser();
    await user.selectOptions(screen.getByLabelText('Scorecard'), fictionalChange.playerId);
    await user.selectOptions(screen.getByLabelText('Group'), '2');
    expect(input.onGroupChange).toHaveBeenCalledWith(2);
    rerender(<SavedScorecards {...input} round={round} groupNumber={2} />);
    expect(screen.getByLabelText('Scorecard')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Open scorecard for Fictional Guest 1' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Open scorecard for Fictional Player 1' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enter scores · Group 2' }));
    expect(input.onEnterScores).toHaveBeenCalledOnce();
  });
  it('switches front/back/full nines without inventing back-nine data on a nine-hole round', async () => {
    const input = props();
    const layout = Array.from({ length: 18 }, (_, index) => ({ number: index + 1, sourceId: 300 + index, length: 100, par: 4, allocation: index + 1 }));
    const round = { ...input.round, layout, cards: input.round.cards.map((card) => ({
      ...card, holes: layout.map((hole) => ({ number: hole.number, score: { kind: 'strokes' as const, strokes: 4 } })),
    })) };
    const { rerender } = render(<SavedScorecards {...input} round={round} />);
    const user = setupUser();
    expect(screen.getAllByRole('table')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Back 9' }));
    expect(screen.queryByRole('table', { name: 'Front nine scorecard' })).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Back nine scorecard' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'In' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Total' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Front 9' }));
    expect(screen.queryByRole('table', { name: 'Back nine scorecard' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Full card' }));
    expect(screen.getAllByRole('table')).toHaveLength(2);
    rerender(<SavedScorecards {...input} />);
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Back 9' })).not.toBeInTheDocument();
  });
  it('shows Dots on a singles Nassau only for its two golfers; the others keep plain gross rows', async () => {
    const { round, dots } = nassauLinkedRound();
    render(<SavedScorecards {...props()} round={round} />);
    await setupUser().selectOptions(screen.getByLabelText('Game'), dots.id);
    const front = within(screen.getByRole('table', { name: 'Front nine scorecard' }));
    expect(front.getByRole('row', { name: /Fictional golfer 1 · Fictional Nassau Dots dots/u })).toBeVisible();
    expect(front.getByRole('row', { name: /Fictional golfer 2 · Fictional Nassau Dots dots/u })).toBeVisible();
    expect(front.queryByRole('row', { name: /Fictional golfer 3 · Fictional Nassau Dots/u })).toBeNull();
    expect(front.queryByRole('row', { name: /Fictional golfer 4 · Fictional Nassau Dots/u })).toBeNull();
    expect(screen.queryByText(/Game results are unavailable/u)).toBeNull();
  });
});
