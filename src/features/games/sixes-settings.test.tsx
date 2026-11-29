import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { RoundGameDefinition } from '../../domain/games';
import { roundGameKinds } from '../../domain/games';
import type { SixesGameDefinition } from '../../domain/sixes';
import { strokeGameFixture, strokeGameId } from '../../domain/stroke-games.test-support';
import { GameSettings } from './GameSettings';
import { buildGame, defaultGameGroup, draftFromGame, newGameDraft, setGameKind, setSixesRotation, sixesDraftProblem } from './game-draft';
import { gameScoringLabel } from './game-presentation';

/** A round with one saved foursome, plus optionally a group of three. */
function fixture(groupSizes: readonly number[] = [4]) {
  const total = groupSizes.reduce((sum, size) => sum + size, 0);
  const f = strokeGameFixture(18, total);
  const ids = f.snapshot.players.map((player) => player.playerId);
  let next = 0;
  const groups = groupSizes.map((size, index) => {
    const playerIds = ids.slice(next, next + size);
    next += size;
    return { number: index + 1, playerIds };
  });
  return { ...f, ids, groups };
}

function Harness({ groups, roster, save, supportedGameKinds = roundGameKinds }: {
  readonly groups: ReturnType<typeof fixture>['groups'];
  readonly roster: ReturnType<typeof fixture>['cards'];
  readonly save: (game: RoundGameDefinition | null) => void;
  readonly supportedGameKinds?: typeof roundGameKinds | readonly (typeof roundGameKinds)[number][];
}) {
  const [draft, change] = useState(() => newGameDraft(true));
  return <GameSettings draft={draft} roster={roster} groups={groups} supportedGameKinds={supportedGameKinds}
    gameHandicapsSupported holeNumbers={[]} disabled={false} saveDisabled={false} cancelDisabled={false} retry={false}
    onChange={change} onSave={() => { save(buildGame(draft, roster.map((card) => card.playerId))); }} onCancel={vi.fn()} />;
}

describe('Sixes and 3s game setup', () => {
  it('lists Sixes and 3s as their own Game type entries', () => {
    const f = fixture();
    render(<Harness groups={f.groups} roster={f.cards} save={vi.fn()} />);
    const types = within(screen.getByLabelText('Game type')).getAllByRole('option').map((option) => option.textContent);
    expect(types).toContain('Sixes · High/Low, partners every 6');
    expect(types).toContain('3s · High/Low, partners every 3');
  });

  it('saves 3s for the saved foursome with approach rank, net SO, Sweep and a stake per point', async () => {
    const user = userEvent.setup();
    const f = fixture([3, 4]);
    const save = vi.fn();
    render(<Harness groups={f.groups} roster={f.cards} save={save} />);
    await user.selectOptions(screen.getByLabelText('Game type'), 'sixes-3');
    const setup = screen.getByRole('region', { name: '3s setup' });
    // Only the foursome is offered; a group of three cannot play Sixes or 3s.
    expect(within(setup).getAllByRole('option').map((option) => option.textContent).slice(0, 2))
      .toEqual(['Choose a saved foursome', 'Group 2']);
    expect(within(setup).getByLabelText('Saved foursome')).toHaveValue('2');
    await user.selectOptions(within(setup).getByLabelText('Choose first teams by'), 'approach');
    await user.click(within(setup).getByLabelText('High/Low Sweep'));
    await user.selectOptions(screen.getByLabelText('Score basis'), 'net');
    await user.selectOptions(screen.getByLabelText('Net handicap rule'), 'group-low-v1');
    await user.type(within(setup).getByLabelText('Stake per point (USD)'), '.50');
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'sixes', version: 1, name: '3s', rotationHoles: 3,
      orderMode: 'approach', highLowSweep: true, basis: 'net', handicapRule: 'group-low-v1', groupNumber: 2,
      playerIds: f.groups[1]?.playerIds, stakeMinor: 50 }));
  });

  it('switching between Sixes and 3s keeps the setup and renames an unchanged name', async () => {
    const user = userEvent.setup();
    const f = fixture();
    const save = vi.fn();
    render(<Harness groups={f.groups} roster={f.cards} save={save} />);
    await user.selectOptions(screen.getByLabelText('Game type'), 'sixes-6');
    expect(screen.getByLabelText('Game name')).toHaveValue('Sixes');
    await user.click(screen.getByLabelText('High/Low Sweep'));
    await user.selectOptions(screen.getByLabelText('Game type'), 'sixes-3');
    expect(screen.getByLabelText('Game name')).toHaveValue('3s');
    expect(screen.getByLabelText('High/Low Sweep')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save game' }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ rotationHoles: 3, highLowSweep: true, basis: 'gross' }));
  });

  it('keeps a name the scorer typed when switching rotation', () => {
    const f = fixture();
    const draft = defaultGameGroup(setGameKind(newGameDraft(true), 'sixes', f.cards.length), f.groups);
    const named = { ...draft, name: 'Saturday money', preserveName: true };
    expect(setSixesRotation(named, 3).name).toBe('Saturday money');
  });

  it('is not offered when the API does not advertise Sixes', () => {
    const f = fixture();
    render(<Harness groups={f.groups} roster={f.cards} save={vi.fn()}
      supportedGameKinds={roundGameKinds.filter((kind) => kind !== 'sixes')} />);
    const types = within(screen.getByLabelText('Game type')).getAllByRole('option').map((option) => option.textContent);
    expect(types.some((text) => text.startsWith('Sixes') || text.startsWith('3s'))).toBe(false);
  });

  it('explains what to fix when there is no foursome or the stake is not money', () => {
    const three = fixture([3]);
    const draft = setGameKind(newGameDraft(true), 'sixes', three.cards.length);
    expect(sixesDraftProblem(draft, three.ids, three.groups)).toMatch(/exactly four golfers/);
    const f = fixture();
    const chosen = defaultGameGroup(setGameKind(newGameDraft(true), 'sixes', f.cards.length), f.groups);
    expect(sixesDraftProblem({ ...chosen, stake: 'lots' }, f.ids, f.groups)).toMatch(/dollars and cents/);
    expect(buildGame({ ...chosen, stake: 'lots' }, f.ids)).toBeNull();
    expect(sixesDraftProblem(chosen, f.ids, f.groups)).toBeNull();
    const game = buildGame(chosen, f.ids);
    expect(game).toEqual(expect.objectContaining({ kind: 'sixes', basis: 'gross', stakeMinor: null, orderMode: 'tee-flip' }));
    expect(game && 'handicapRule' in game).toBe(false);
  });

  it('reopens a saved game with every setting intact and labels it for results', () => {
    const f = fixture();
    const game: SixesGameDefinition = { id: strokeGameId(1800), name: 'Fictional Sixes', kind: 'sixes', version: 1,
      basis: 'net', handicapRule: 'full-course-v1', groupNumber: 1, playerIds: f.ids, rotationHoles: 6,
      orderMode: 'approach', highLowSweep: true, stakeMinor: 125 };
    expect(buildGame(draftFromGame(game), f.ids)).toEqual(game);
    expect(gameScoringLabel(game)).toBe('Group 1 · Sixes · High/Low + Sweep · Net · 100% Course Handicap');
  });
});
