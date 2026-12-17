import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NassauHoleRecord } from '../../domain/nassau';
import { setupUser } from '../../test/user-event';
import { NassauHoleControls } from './NassauHoleControls';
import { NassauResults } from './NassauResults';
import { turnPressNassau } from './turn-press.test-support';

type Fixture = ReturnType<typeof turnPressNassau>;

/** Score entry's Nassau controls on one hole, with the API advertising the turn press unless told otherwise. */
function renderHole(f: Fixture, holeNumber: number, extra: {
  readonly saved?: NassauHoleRecord;
  readonly draft?: NassauHoleRecord;
  readonly supported?: boolean;
} = {}) {
  const onChange = vi.fn<(record: NassauHoleRecord) => void>();
  const props = { game: f.game, result: f.result, players: f.cards, holeNumber, etag: 'fictional-games-v2',
    saved: extra.saved, draft: extra.draft, disabled: false, turnPressSupported: extra.supported ?? true, onChange };
  const view = render(<NassauHoleControls {...props} />);
  return { onChange, view, props };
}

function stagedRecord(onChange: ReturnType<typeof renderHole>['onChange'], call = 0): NassauHoleRecord {
  const record = onChange.mock.calls[call]?.[0];
  if (!record) throw new Error('Missing fictional staged Nassau record');
  return record;
}

describe('Nassau turn press in score entry', () => {
  it('offers the side 1 down one chip on the second nine\'s first hole and stages it unsaved', async () => {
    const user = setupUser();
    const f = turnPressNassau();
    const { onChange, view, props } = renderHole(f, 10);
    expect(screen.getByText('Fictional golfer 2 is 1 down at the turn.')).toBeInTheDocument();
    const chip = screen.getByRole('button', { name: 'Press the back: $5.00 → $10.00' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    await user.click(chip);
    const staged = stagedRecord(onChange);
    expect(staged).toMatchObject({ number: 10, gameId: f.game.id, gameEtag: 'fictional-games-v2', presses: [] });
    expect(staged.turnPresses).toHaveLength(1);
    const { id: _savedId, ...option } = f.press ?? { id: '' };
    void _savedId;
    expect(staged.turnPresses?.[0]).toMatchObject(option);
    expect(staged.turnPresses?.[0]?.id).toMatch(/\S/);
    view.rerender(<NassauHoleControls {...props} draft={staged} />);
    expect(screen.getByRole('button', { name: 'Press the back: $5.00 → $10.00' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Not saved yet/)).toBeInTheDocument();
    expect(screen.queryByText(/· Saved/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Press the back: $5.00 → $10.00' }));
    expect(stagedRecord(onChange, 1)).not.toHaveProperty('turnPresses');
  });

  it('can be chosen from the keyboard', async () => {
    const user = setupUser();
    const { onChange } = renderHole(turnPressNassau(), 10);
    await user.tab();
    expect(screen.getByRole('button', { name: /Press the back/ })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(stagedRecord(onChange).turnPresses).toHaveLength(1);
  });

  it('shows nothing when no match qualifies or on any other hole', () => {
    const twoDown = renderHole(turnPressNassau({ twoDown: true }), 10);
    expect(screen.queryByRole('button', { name: /Press the back/ })).not.toBeInTheDocument();
    twoDown.view.unmount();
    renderHole(turnPressNassau(), 11);
    expect(screen.queryByRole('button', { name: /Press the back/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/at the turn/)).not.toBeInTheDocument();
  });

  it('follows the starting hole: a group starting on 10 turns after 18 and presses the second nine from hole 1', () => {
    const f = turnPressNassau({ startingHole: 10 });
    expect(f.secondNineStart).toBe(1);
    renderHole(f, 1);
    expect(screen.getByRole('button', { name: 'Press the second nine: $5.00 → $10.00' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Press the back/ })).not.toBeInTheDocument();
  });

  it('says the second nine was pressed for a group starting on 10', () => {
    const f = turnPressNassau({ startingHole: 10, pressed: true, playedThrough: 10 });
    const saved = f.records[0];
    renderHole(f, 1, { ...(saved ? { saved } : {}) });
    expect(screen.getByText('Fictional golfer 2 pressed the second nine at the turn · Saved')).toBeInTheDocument();
  });

  it('keeps "the back" in the chip for a group starting on 1', () => {
    renderHole(turnPressNassau({ startingHole: 1 }), 10);
    expect(screen.getByRole('button', { name: 'Press the back: $5.00 → $10.00' })).toBeInTheDocument();
  });

  it('says a saved turn press is saved only once the saved record holds it', () => {
    const f = turnPressNassau({ pressed: true, playedThrough: 10 });
    const saved = f.records[0];
    renderHole(f, 10, { ...(saved ? { saved } : {}) });
    expect(screen.getByText('Fictional golfer 2 pressed the back at the turn · Saved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Press the back/ })).not.toBeInTheDocument();
  });

  it('keeps the chip off when the API does not advertise the turn press', () => {
    renderHole(turnPressNassau(), 10, { supported: false });
    expect(screen.queryByRole('button', { name: /Press the back/ })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('temporarily unavailable in this app version');
  });

  it('asks to remove a staged turn press the refreshed results no longer offer, keeping the rest', async () => {
    const user = setupUser();
    const f = turnPressNassau();
    if (!f.press) throw new Error('Missing fictional turn press');
    const stale: NassauHoleRecord = { number: 10, gameId: f.game.id, gameEtag: 'fictional-games-v1',
      outcomes: [], presses: [], turnPresses: [{ ...f.press, proof: `${f.press.proof}-old` }] };
    const { onChange } = renderHole(f, 10, { draft: stale });
    expect(screen.getByText(/no longer fits the saved first nine/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove turn press' }));
    expect(stagedRecord(onChange)).not.toHaveProperty('turnPresses');
  });

  it('replaces a stale staged receipt when the refreshed chip for that match is chosen', async () => {
    const user = setupUser();
    const f = turnPressNassau();
    if (!f.press) throw new Error('Missing fictional turn press');
    const stale: NassauHoleRecord = { number: 10, gameId: f.game.id, gameEtag: 'fictional-games-v1',
      outcomes: [], presses: [], turnPresses: [{ ...f.press, proof: `${f.press.proof}-old` }] };
    const { onChange } = renderHole(f, 10, { draft: stale });
    await user.click(screen.getByRole('button', { name: 'Press the back: $5.00 → $10.00' }));
    const replaced = stagedRecord(onChange).turnPresses ?? [];
    expect(replaced).toHaveLength(1);
    expect(replaced[0]?.proof).toBe(f.press.proof);
  });

  it('keeps a staged turn press chosen after a stake-only edit, as the server does', () => {
    const f = turnPressNassau();
    if (!f.press) throw new Error('Missing fictional turn press');
    const staged: NassauHoleRecord = { number: 10, gameId: f.game.id, gameEtag: 'fictional-games-v1',
      outcomes: [], presses: [], turnPresses: [{ ...f.press, id: 'fictional-turn-press', proof: repricedProof(f.press.proof) }] };
    renderHole(f, 10, { draft: staged });
    expect(screen.getByRole('button', { name: 'Press the back: $5.00 → $10.00' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(/no longer fits/)).not.toBeInTheDocument();
  });

  it('shows a receipt the server already saved as saved, even while its retry draft is kept', () => {
    const f = turnPressNassau({ pressed: true, playedThrough: 10 });
    const saved = f.records[0];
    if (!saved) throw new Error('Missing fictional saved record');
    renderHole(f, 10, { saved, draft: saved });
    expect(screen.getByText('Fictional golfer 2 pressed the back at the turn · Saved')).toBeInTheDocument();
    expect(screen.queryByText(/no longer fits/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove turn press' })).not.toBeInTheDocument();
  });
});

describe('Nassau turn press in results', () => {
  it('shows the doubled second-nine stake in words on the matchboard and ladder', async () => {
    const user = setupUser();
    const f = turnPressNassau({ pressed: true, playedThrough: 12 });
    render(<NassauResults game={f.game} result={f.result} players={f.cards} />);
    const board = screen.getByRole('region', { name: 'Fictional Turn Nassau matchboard' });
    expect(board).toHaveTextContent('1 down at the turn may double the back');
    const back = within(board).getByRole('region', { name: 'Back bets' });
    expect(back).toHaveTextContent('Pressed at the turn by Fictional golfer 2 · $10.00 a side');
    expect(within(board).getByRole('region', { name: 'Front bets' })).not.toHaveTextContent('Pressed at the turn');
    await user.click(within(board).getByRole('button', { name: 'Hole by hole' }));
    expect(within(board).getByRole('region', { name: 'Hole by hole' }))
      .toHaveTextContent('Back: Pressed at the turn by Fictional golfer 2 · $10.00 a side');
  });

  it('holds a turn press that no longer fits the first nine for review, in words', () => {
    const f = turnPressNassau({ pressed: true, corrected: true, playedThrough: 12 });
    expect(f.result.issues).toContainEqual({ code: 'stale-turn-press', pressId: f.press?.id });
    render(<NassauResults game={f.game} result={f.result} players={f.cards} />);
    const board = screen.getByRole('region', { name: 'Fictional Turn Nassau matchboard' });
    expect(within(board).getAllByRole('status').map((entry) => entry.textContent).join(' '))
      .toContain('Held for review: 1 turn press no longer fits its saved first nine.');
    const back = within(board).getByRole('region', { name: 'Back bets' });
    expect(back).toHaveTextContent('Turn press held for review');
    expect(back).not.toHaveTextContent('Pressed at the turn by');
  });

  it('shows no bet amounts on the cards while a held turn press keeps the game\'s money unavailable', () => {
    const f = turnPressNassau({ pressed: true, corrected: true, playedThrough: 18, secondNineWin: true });
    expect(f.result.settlement.status).toBe('unavailable');
    // The second nine's own settlement still holds money; the cards must not show it.
    const back = f.result.matches[0]?.bets.find((bet) => bet.segment === 'back' && bet.origin === 'primary');
    expect(back?.settlement.players.some((player) => (player.netMinor ?? 0) !== 0)).toBe(true);
    const { container } = render(<NassauResults game={f.game} result={f.result} players={f.cards} />);
    for (const name of ['Front bets', 'Back bets', 'Overall bets']) {
      const card = screen.getByRole('region', { name });
      expect(card.querySelector('.nassau-card-head [data-money]')).toBeNull();
    }
    expect(container).toHaveTextContent('Turn press held for review');
  });

  it('names the nines First and Second, with their holes, for a group starting on 10', () => {
    const f = turnPressNassau({ startingHole: 10, playedThrough: 12, pressed: true });
    render(<NassauResults game={f.game} result={f.result} players={f.cards} />);
    const board = screen.getByRole('region', { name: 'Fictional Turn Nassau matchboard' });
    expect(within(board).getByRole('region', { name: 'First nine bets' })).toHaveTextContent('First nine holes 10–18');
    const second = within(board).getByRole('region', { name: 'Second nine bets' });
    expect(second).toHaveTextContent('Second nine holes 1–9');
    expect(second).toHaveTextContent('Pressed at the turn by Fictional golfer 2 · $10.00 a side');
    expect(board).toHaveTextContent('First nine $5.00 · Second nine $5.00 · Overall $10.00 per side');
    expect(board).toHaveTextContent('1 down at the turn may double the second nine');
    expect(within(board).queryByRole('region', { name: 'Front bets' })).not.toBeInTheDocument();
  });

  it('keeps Front and Back for a group starting on 1', () => {
    const f = turnPressNassau({ startingHole: 1, playedThrough: 12 });
    render(<NassauResults game={f.game} result={f.result} players={f.cards} />);
    const board = screen.getByRole('region', { name: 'Fictional Turn Nassau matchboard' });
    expect(within(board).getByRole('region', { name: 'Front bets' })).toHaveTextContent('Front holes 1–9');
    expect(within(board).getByRole('region', { name: 'Back bets' })).toHaveTextContent('Back holes 10–18');
    expect(board).toHaveTextContent('Front $5.00 · Back $5.00 · Overall $10.00 per side');
    expect(board).toHaveTextContent('1 down at the turn may double the back');
    expect(within(board).queryByText(/First nine|Second nine/)).not.toBeInTheDocument();
  });
});

/** The same proof as it was before a stake edit: the game's and the bet's stake values changed. */
function repricedProof(proof: string): string {
  const separator = proof.indexOf(':');
  const parts = JSON.parse(proof.slice(separator + 1)) as unknown[][];
  const [game = [], round, bet = [], ...rest] = parts;
  const repricedGame = game.map((value, index) => [5, 6, 7].includes(index) ? 100 : value);
  const repricedBet = bet.map((value, index) => index === 5 ? 100 : value);
  return `${proof.slice(0, separator)}:${JSON.stringify([repricedGame, round, repricedBet, ...rest])}`;
}
