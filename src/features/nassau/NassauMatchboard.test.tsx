import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import { NassauResults } from './NassauResults';
import { NassauStandings } from './NassauStandings';
import { pressingNassau } from './nassau-board.test-support';
import type { PressingOptions } from './nassau-board.test-support';

const pars = Array.from({ length: 18 }, (_, index) => ({ number: index + 1, par: 4 }));
const winner = 'Fictional golfer 1';

function renderBoard(playedThrough = 18, options: PressingOptions = {}) {
  const { game, cards, result } = pressingNassau(playedThrough, options);
  render(<NassauResults game={game} result={result} players={cards} holePars={pars} />);
  return screen.getByRole('region', { name: 'Fictional Nassau matchboard' });
}

describe('Nassau matchboard', () => {
  it('summarises the planned settlement with each golfer’s bet record', () => {
    renderBoard();
    const settlement = screen.getByRole('region', { name: 'Nassau planned settlement' });
    expect(settlement).toHaveTextContent('10 of 10 bets settled');
    expect(settlement).toHaveTextContent(`${winner}+$50.00Won 10 · Lost 0`);
    expect(settlement).toHaveTextContent('Fictional golfer 2−$50.00Won 0 · Lost 10');
    expect(settlement).toHaveTextContent('Planned only · Not paid');
  });

  it('states the rules once: basis, stake per side and automatic presses', () => {
    const board = renderBoard();
    expect(board).toHaveTextContent('Gross · $5.00 a bet per side · Ties push · Auto press at 2 down');
  });

  it('nests every automatic press under the bet it pressed, with its status', () => {
    const board = renderBoard();
    const overall = within(board).getByRole('region', { name: 'Overall bets' });
    expect(overall).toHaveTextContent(`Bets won: ${winner} 5 · Fictional golfer 2 0`);
    expect(overall).toHaveTextContent(`${winner} +$25.00`);
    const firstPress = within(overall).getByRole('list', { name: 'Presses of Overall, holes 1–18' });
    expect(firstPress).toHaveTextContent(`Auto press 3–18${winner} won`);
    const deepest = within(overall).getByRole('list', { name: 'Presses of Auto press, holes 15–18' });
    expect(deepest).toHaveTextContent(`Auto press 18${winner} won`);
    expect(within(overall).getByRole('img', { name: `Overall position by hole: ${winner} won` })).toBeVisible();
  });

  it('steps back through saved holes, hiding later presses and money', async () => {
    const user = setupUser();
    const board = renderBoard();
    expect(within(board).getByText('Latest · After hole 18')).toBeVisible();
    expect(within(board).getByRole('button', { name: 'Next hole' })).toBeDisabled();
    await user.click(within(board).getByRole('button', { name: 'Previous hole' }));
    await user.click(within(board).getByRole('button', { name: 'Previous hole' }));
    expect(within(board).getByText('After hole 16')).toBeVisible();
    expect(within(board).getByText('Next: hole 17 · par 4')).toBeVisible();
    const back = within(board).getByRole('region', { name: 'Back bets' });
    expect(back).toHaveTextContent(`Back 10–18${winner} 2 up · 2 to play · dormie`);
    expect(back).toHaveTextContent('Auto press 17–18Starts hole 17');
    const overall = within(board).getByRole('region', { name: 'Overall bets' });
    expect(overall).toHaveTextContent('Auto press 15–18');
    expect(overall).not.toHaveTextContent('Auto press 18');
    expect(within(back).queryByText(`${winner} +$10.00`)).not.toBeInTheDocument();
    expect(back).not.toHaveTextContent('Bets won');
    expect(within(board).getByText(/Money shows on the latest hole/)).toBeVisible();
  });

  it('marks each hole in the strip by who won it', () => {
    const board = renderBoard();
    const strip = within(board).getByRole('list', { name: 'Holes in playing order' });
    expect(within(strip).getByLabelText(`Hole 1: ${winner} won`)).toHaveTextContent('A');
    expect(within(strip).getByLabelText('Hole 3: halved')).toHaveTextContent('–');
  });

  it('shows hole by hole scores, winners and each bet’s running position', async () => {
    const user = setupUser();
    const board = renderBoard();
    await user.click(within(board).getByRole('button', { name: 'Hole by hole' }));
    expect(within(board).getByRole('button', { name: 'Hole by hole' })).toHaveAttribute('aria-pressed', 'true');
    const front = within(board).getByRole('table', { name: 'Holes 1–9' });
    const betRow = (name: string) => within(front).getByRole('rowheader', { name }).closest('tr');
    expect(within(front).getByRole('row', { name: /^Par/ })).toHaveTextContent('Par444444444');
    const loserScores = within(front).getByRole('row', { name: /^Fictional golfer 2/ });
    expect(loserScores).toHaveTextContent('Fictional golfer 2554444555');
    expect(within(front).getByLabelText(`Hole 2: ${winner} won`)).toHaveTextContent('A');
    expect(betRow('Front')).toHaveTextContent('FrontA1A2A2A2A2A2A3A4A5');
    expect(betRow('Front Auto 9')).toHaveTextContent('Front ↳ Auto 9A1');
    expect(betRow('Overall Auto 9')).toHaveTextContent('Overall ↳ Auto 9A1');
    expect(within(front).getAllByLabelText(`${winner} 5 up, final`)).toHaveLength(1);
    expect(within(board).getByRole('table', { name: 'Holes 10–18' })).toBeVisible();
  });

  it('follows an unfinished round to its latest saved hole', () => {
    const board = renderBoard(12);
    expect(within(board).getByText('Latest · After hole 12')).toBeVisible();
    expect(within(board).getByText('Next: hole 13 · par 4')).toBeVisible();
    expect(within(board).getByRole('region', { name: 'Back bets' })).toHaveTextContent('All square · 6 to play');
  });

  it('waits on a blank hole instead of calling every hole decided, and breaks the chart there', () => {
    const board = renderBoard(18, { skipped: [2] });
    expect(within(board).getByText('Waiting on hole 2')).toBeVisible();
    const front = within(board).getByRole('region', { name: 'Front bets' });
    expect(front.querySelectorAll('.nassau-chart-line')).toHaveLength(2);
    expect(front.querySelectorAll('.nassau-chart-gap')).toHaveLength(1);
  });

  it('steps to a saved hole the server marks unavailable and shows its scores', () => {
    const { game, cards, result } = pressingNassau();
    // Hole 18 saved as a pickup against a numeric score: no outcome, one side score.
    const unavailable = {
      ...result,
      matches: result.matches.map((match) => ({ ...match, holes: match.holes.map((hole) => hole.number === 18
        ? { ...hole, status: 'unavailable' as const, outcome: null, sideAScore: null, sideBScore: 6 } : hole) })),
    };
    render(<NassauResults game={game} result={unavailable} players={cards} holePars={pars} />);
    const board = screen.getByRole('region', { name: 'Fictional Nassau matchboard' });
    expect(within(board).getByText('Latest · After hole 18')).toBeVisible();
    expect(within(board).getByLabelText('Hole 18: unavailable')).toHaveTextContent('18—');
  });

  it('shows an unavailable hole as unavailable in bet rows too, not as pending', async () => {
    const user = setupUser();
    const { game, cards, result } = pressingNassau(18, { skipped: [6] });
    // Hole 6 has no outcome, and the server marks it unavailable, as for a pickup against a numeric score.
    const marked = {
      ...result,
      matches: result.matches.map((match) => ({ ...match, holes: match.holes.map((hole) => hole.number === 6
        ? { ...hole, status: 'unavailable' as const, outcome: null } : hole) })),
    };
    render(<NassauResults game={game} result={marked} players={cards} holePars={pars} />);
    const board = screen.getByRole('region', { name: 'Fictional Nassau matchboard' });
    await user.click(within(board).getByRole('button', { name: 'Hole by hole' }));
    const front = within(board).getByRole('table', { name: 'Holes 1–9' });
    const frontRow = within(front).getByRole('rowheader', { name: 'Front' }).closest('tr');
    expect(frontRow).toHaveTextContent('FrontA1A2A2A2A2—A3A4A5');
    expect(within(front).getAllByLabelText('unavailable').length).toBeGreaterThan(0);
  });

  it('labels each score row with its side mark, so golfers sharing a first name stay apart', async () => {
    const user = setupUser();
    const board = renderBoard();
    await user.click(within(board).getByRole('button', { name: 'Hole by hole' }));
    const ladder = within(board).getByRole('region', { name: 'Hole by hole' });
    expect(ladder).toHaveAttribute('tabindex', '0');
    const front = within(ladder).getByRole('table', { name: 'Holes 1–9' });
    expect(within(front).getByRole('rowheader', { name: winner })).toHaveTextContent(/^A Fictional/);
    expect(within(front).getByRole('rowheader', { name: 'Fictional golfer 2' })).toHaveTextContent(/^B Fictional/);
  });

  it('colors side B’s winnings as money due', () => {
    const board = renderBoard(18, { reverseSides: true });
    const front = within(board).getByRole('region', { name: 'Front bets' });
    expect(within(front).getByText(`${winner} +$15.00`)).toHaveAttribute('data-money', 'due');
  });

  it('waits for the first decided hole before showing the stepper', () => {
    const board = renderBoard(0);
    expect(within(board).getByText('No holes decided yet. Bets show here once the first hole is saved.')).toBeVisible();
    expect(within(board).queryByRole('button', { name: 'Previous hole' })).not.toBeInTheDocument();
    expect(within(board).getByRole('region', { name: 'Front bets' })).toHaveTextContent('Starts hole 1');
  });
});

describe('Nassau leaderboard standings', () => {
  it('ranks golfers by planned net and shows each main bet as a tile', async () => {
    const user = setupUser();
    const { game, cards, result } = pressingNassau();
    const onOpenGames = vi.fn();
    render(<NassauStandings game={game} result={result} players={cards} onOpenGames={onOpenGames} />);
    const standings = screen.getByRole('region', { name: 'Fictional Nassau standings' });
    const ranks = within(standings).getAllByRole('listitem').slice(0, 2);
    expect(ranks[0]).toHaveTextContent(`1${winner}Bets 10–0+$50.00`);
    expect(ranks[1]).toHaveTextContent('2Fictional golfer 2Bets 0–10−$50.00');
    const tiles = within(standings).getByRole('region', { name: `${winner} vs Fictional golfer 2` });
    expect(within(tiles).getAllByRole('listitem').map((tile) => tile.textContent)).toEqual([
      `Front${winner} won+2 pressesBets 3–0`,
      `Back${winner} won+1 pressBets 2–0`,
      `Overall${winner} won+4 pressesBets 5–0`,
    ]);
    await user.click(within(standings).getByRole('button', { name: 'Every bet and press' }));
    expect(onOpenGames).toHaveBeenCalledTimes(1);
  });

  it('says when ranked amounts count resolved bets only', () => {
    const { game, cards, result } = pressingNassau(12);
    render(<NassauStandings game={game} result={result} players={cards} />);
    const { resolvedBetCount, pendingBetCount } = result.settlement;
    expect(result.settlement.status).toBe('partial');
    expect(screen.getByText(new RegExp(
      `Resolved bets only · ${String(resolvedBetCount)} settled · ${String(pendingBetCount)} pending`))).toBeVisible();
  });

  it('keeps the stale-press and earlier-sides review notices', () => {
    const { game, cards, result } = pressingNassau();
    const stalePress = { id: 'fictional-press', parentBetId: 'fictional-bet', matchId: 'fictional-old-match',
      startHole: 4, declaredAfterHole: 3, pressingSide: 'a' as const, proof: 'fictional-proof' };
    const superseded = { code: 'superseded-outcome' as const, number: 1 };
    const flagged = { ...result, stalePresses: [stalePress], issues: [superseded] };
    render(<NassauStandings game={game} result={flagged} players={cards} />);
    expect(screen.getByText(/1 stale press declaration/)).toBeVisible();
    expect(screen.getByText(/Needs review: 1 hole with a concession or halve saved for earlier sides/)).toBeVisible();
    expect(screen.queryByText('fictional-proof')).not.toBeInTheDocument();
  });

  it('says when saved results are unavailable, without inventing standings', () => {
    const { game, cards } = pressingNassau();
    render(<NassauStandings game={game} result={undefined} players={cards} />);
    expect(screen.getByText('Saved match results unavailable. Refresh to retry.')).toBeVisible();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
