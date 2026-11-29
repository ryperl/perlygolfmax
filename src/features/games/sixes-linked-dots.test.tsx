import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { RoundGameDefinition } from '../../domain/games';
import { roundGameKinds } from '../../domain/games';
import { sixesLinkedRound } from '../../domain/sixes-linked.test-support';
import type { RoundScores } from '../../domain/scoring';
import type { SixesHoleRecord } from '../../domain/sixes';
import { gameResult } from '../../client/scoring.test-support';
import { buildGame, dotsDraftProblem, draftFromGame, newGameDraft } from './game-draft';
import { GameSettings } from './GameSettings';
import { RoundGamesPanel } from './index';
import type { RoundGamesPanelProps } from './index';
import { RoundGameHoleControls } from './RoundGameHoleControls';

/** New-game form for the foursome, with its Sixes (or 3s) game already saved. */
function NewDotsForm({ save, rotationHoles = 6 }: { readonly save: (game: RoundGameDefinition | null) => void;
  readonly rotationHoles?: 3 | 6 }) {
  const { round, sixes } = sixesLinkedRound({ rotationHoles });
  const [draft, change] = useState(() => newGameDraft(true));
  const ids = round.cards.map((card) => card.playerId);
  return <GameSettings draft={draft} roster={round.cards} groups={round.groups} supportedGameKinds={roundGameKinds}
    games={[sixes]} sixesLinkedDotsSupported dotsIndividualPlayerCounts={[1, 2, 3, 4]} holeNumbers={[]}
    disabled={false} saveDisabled={false} cancelDisabled={false} retry={false}
    onChange={change} onSave={() => { save(buildGame(draft, ids)); }} onCancel={vi.fn()} />;
}

function renderPanel(round: RoundScores) {
  const onSave = vi.fn<RoundGamesPanelProps['onSave']>().mockImplementation(
    (games, etag, id) => Promise.resolve(gameResult(games, etag, id, round)));
  render(<RoundGamesPanel round={round} busy={false} onSave={onSave} onRefresh={vi.fn().mockResolvedValue(round)}
    onDirtyChange={vi.fn()} />);
  return { onSave };
}

function renderHoleControls(round: RoundScores, holeNumber = 1, stagedSixes?: readonly SixesHoleRecord[]) {
  const saved = round.cards[0]?.holes.find((hole) => hole.number === holeNumber)?.score;
  if (!saved) throw new Error('Missing fictional hole');
  render(<RoundGameHoleControls round={round} groupNumber={1} holeNumber={holeNumber} saved={saved} disabled={false}
    {...(stagedSixes ? { draft: { sixes: stagedSixes } } : {})}
    onNassauChange={vi.fn()} onWolfChange={vi.fn()} onSpecialDotsChange={vi.fn()} />);
}

describe('Dots linked to Sixes and 3s', () => {
  it('sets up a new Dots game linked to the 3s game through the form, naming 3s and its stake', async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    const { sixes } = sixesLinkedRound({ rotationHoles: 3 });
    render(<NewDotsForm save={save} rotationHoles={3} />);
    await user.selectOptions(screen.getByLabelText('Game type'), 'dots');
    await user.selectOptions(screen.getByLabelText('Dots playing group'), '1');
    expect(screen.getByRole('option', { name: 'Link to earned Wolf, Sixes or 3s' })).toBeEnabled();
    await user.selectOptions(screen.getByLabelText('Dots mode'), 'linked');
    await user.selectOptions(screen.getByLabelText('Linked game'), sixes.id);
    expect(screen.getByText('3s: current partners from the saved order · USD 1.00 per point difference')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'dots', mode: 'linked', linkedGameId: sixes.id,
      groupNumber: 1, playerIds: sixes.playerIds }));
  });

  it('explains that Sixes already awards the High/Low Sweep when a linked draft has an automatic Sweep', () => {
    const { round, sixes, dots } = sixesLinkedRound();
    const draft = { ...draftFromGame({ ...dots, specials: [{ kind: 'sweep' as const, units: 1 }] }), dotsLegacySweep: true };
    const ids = round.cards.map((card) => card.playerId);
    expect(dotsDraftProblem(draft, ids, [sixes])).toBe('Sixes already awards the High/Low Sweep. Use manual Sweep, or remove it.');
    expect(dotsDraftProblem({ ...draft, dotsSweepRule: 'manual-v1' }, ids, [sixes])).toBeNull();
  });

  it('labels the combined settlement as Sixes + Dots, counted in points', () => {
    const { round } = sixesLinkedRound();
    renderPanel(round);
    const settlement = screen.getByRole('region', { name: /Fictional Sixes \+ Fictional Dots internal settlement/u });
    expect(within(settlement).getAllByText(/^Sixes \d+ \+ Dots \d+$/u)).toHaveLength(4);
    expect(within(settlement).getAllByText('Sixes 0 + Dots 2')).toHaveLength(2);
    expect(within(settlement).getAllByText('2 points').length).toBeGreaterThan(0);
  });

  it('keeps the draft and explains when the API cannot save a Sixes link', async () => {
    const user = userEvent.setup();
    const { round } = sixesLinkedRound({ sixesLinkedDots: false });
    const { onSave } = renderPanel(round);
    await user.click(screen.getByRole('button', { name: /^Edit Fictional Dots/u }));
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    await waitFor(() => { expect(screen.getByText(/Linking Dots to Sixes is temporarily unavailable/u)).toBeVisible(); });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the current Sixes partners in group score entry, and the next pairing after six holes', () => {
    const { round } = sixesLinkedRound();
    renderHoleControls(round);
    expect(screen.getByText('Fictional golfer 1 + Fictional golfer 2 vs Fictional golfer 3 + Fictional golfer 4 · ×1'))
      .toBeVisible();
    cleanup();
    renderHoleControls(round, 7);
    expect(screen.getByText('Fictional golfer 1 + Fictional golfer 3 vs Fictional golfer 2 + Fictional golfer 4 · ×1'))
      .toBeVisible();
  });

  it('waits for the saved Sixes order instead of guessing partners', () => {
    const { round } = sixesLinkedRound({ order: false });
    renderHoleControls(round);
    expect(screen.getByText(/Linked sides are pending saved Sixes choices/u)).toBeVisible();
  });

  it('previews partners from a staged order, but never lets a retained draft override the saved order', () => {
    const unsaved = sixesLinkedRound({ order: false });
    const reversed = (order: SixesHoleRecord) => ({ ...order, order: { playerIds: [...order.order.playerIds].reverse() } });
    renderHoleControls(unsaved.round, 1, [reversed(unsaved.order)]);
    expect(screen.getByText(/^Fictional golfer 4 \+ Fictional golfer 3 vs Fictional golfer 2 \+ Fictional golfer 1 · ×1 · Unsaved partner preview$/u))
      .toBeVisible();
    cleanup();
    // Another scorer already saved A, B, C, D; this device still holds its reversed draft.
    const saved = sixesLinkedRound();
    renderHoleControls(saved.round, 1, [reversed(saved.order)]);
    expect(screen.getByText('Fictional golfer 1 + Fictional golfer 2 vs Fictional golfer 3 + Fictional golfer 4 · ×1'))
      .toBeVisible();
  });

  it('locks Sixes-linked specials when the API does not advertise the link', () => {
    const { round } = sixesLinkedRound({ sixesLinkedDots: false });
    renderHoleControls(round);
    expect(screen.getByText('Dots linked to Sixes edits are temporarily unavailable in this app version.')).toBeVisible();
    expect(screen.getByRole('group', { name: /Fictional Dots specials/u })).toBeDisabled();
  });
});
