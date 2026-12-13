import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fictionalId, fictionalPlayers, fictionalWorkspace } from '../../client/catalog.test-support';
import type { IndexObservation, PlayerProfile } from '../../domain/catalog';
import { SetupRoster } from './SetupRoster';

function renderRoster(selectedIds: readonly string[] = [], players: readonly PlayerProfile[] = fictionalPlayers) {
  const changed = vi.fn();
  function Fixture() {
    const [ids, setIds] = useState(selectedIds);
    return <SetupRoster players={players} selectedIds={ids} savedRoster={fictionalWorkspace.roster} locked={false}
      onChange={(value) => { changed(value); setIds(value); }} />;
  }
  render(<Fixture />);
  return changed;
}

function namedPlayers(count: number, name: (index: number) => string): readonly PlayerProfile[] {
  return Array.from({ length: count }, (_, index) => ({
    id: fictionalId(index + 1), displayName: name(index), currentIndex: null, etag: 'player-v1', createdAt: '2026-01-01',
  }));
}

function inEvent() {
  return within(screen.getByRole('list', { name: 'In this event' }));
}

function toAdd() {
  return within(screen.getByRole('list', { name: 'Add from your golfers' }));
}

describe('setup roster selection', () => {
  it('lists chosen golfers by surname first and keeps the chosen order when adding', async () => {
    const players = ['Amy Zulu', 'Zoe Adams', 'Chris Baker'].map((displayName, index) => ({
      ...fictionalPlayers[0], id: fictionalId(index + 1), displayName, currentIndex: null, etag: 'v1', createdAt: '2026-01-01',
    }));
    const changed = renderRoster([fictionalId(1), fictionalId(3)], players);
    expect(inEvent().getAllByRole('listitem').map((row) => row.textContent))
      .toEqual(['CBChris BakerHI unknown×', 'AZAmy ZuluHI unknown×']);
    await userEvent.setup().click(toAdd().getByRole('button', { name: 'Add Zoe Adams, HI unknown' }));
    expect(changed).toHaveBeenLastCalledWith([fictionalId(1), fictionalId(3), fictionalId(2)]);
    expect(inEvent().getByRole('button', { name: 'Remove Zoe Adams' })).toBeVisible();
  });

  it('removes a golfer with one tap and moves them back to the golfers to add', async () => {
    const changed = renderRoster([fictionalId(1), fictionalId(2)]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Remove Fictional Player 1' }));
    expect(changed).toHaveBeenLastCalledWith([fictionalId(2)]);
    expect(toAdd().getByRole('button', { name: /^Add Fictional Player 1,/ })).toBeVisible();
    expect(screen.getByText('Saved player roster (1 selected)')).toBeInTheDocument();
  });

  it('keeps keyboard focus in the list after Remove and Add, not back at the top of the page', async () => {
    renderRoster([fictionalId(1), fictionalId(2)]);
    const user = userEvent.setup();
    await user.click(inEvent().getByRole('button', { name: 'Remove Fictional Player 1' }));
    expect(inEvent().getByRole('button', { name: 'Remove Fictional Player 2' })).toHaveFocus();
    await user.click(toAdd().getByRole('button', { name: /^Add Fictional Player 3,/ }));
    expect(toAdd().getByRole('button', { name: /^Add Fictional Player 4,/ })).toHaveFocus();
  });

  it('moves focus to the search box when the last golfer to add is added', async () => {
    renderRoster([fictionalId(1), fictionalId(2), fictionalId(3)]);
    await userEvent.setup().click(toAdd().getByRole('button', { name: /^Add Fictional Player 4,/ }));
    expect(screen.getByRole('searchbox', { name: 'Find players' })).toHaveFocus();
  });

  it('shows a saved Handicap Index and marks a missing one as unknown, never zero', () => {
    const index: IndexObservation = { id: fictionalId(301), value: '8.4', effectiveDate: '2026-01-01',
      source: 'Fictional manual report', recordedAt: '2026-01-01T00:00:00Z',
      recordedBy: { tenantId: fictionalId(201), objectId: fictionalId(202) }, previousObservationId: null };
    const [first, second] = fictionalPlayers;
    if (!first || !second) throw new Error('Missing fictional players.');
    renderRoster([first.id, second.id], [{ ...first, currentIndex: index }, second]);
    expect(inEvent().getByText('HI 8.4')).toBeVisible();
    expect(inEvent().getByText('HI unknown')).toBeVisible();
  });

  it('filters golfers to add case-insensitively without touching the chosen ones', async () => {
    renderRoster([fictionalId(3)]);
    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox', { name: 'Find players' }), 'PLAYER 1');
    expect(toAdd().getAllByRole('button')).toHaveLength(1);
    expect(inEvent().getByRole('button', { name: 'Remove Fictional Player 3' })).toBeVisible();
  });

  it('shows no-match results without clearing selections', async () => {
    renderRoster([fictionalId(1)]);
    await userEvent.setup().type(screen.getByRole('searchbox'), 'no fictional match');
    expect(screen.getByText('No other players match your search. Selected players stay above.')).toBeVisible();
    expect(inEvent().getAllByRole('listitem')).toHaveLength(1);
  });

  it('allows a ninth player without imposing a roster cap', async () => {
    const players = namedPlayers(9, (index) => `Fictional Player ${String(index + 1)}`);
    renderRoster(players.slice(0, 8).map((player) => player.id), players);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Add Fictional Player 9, HI unknown' }));
    expect(screen.getByText('Saved player roster (9 selected)')).toBeInTheDocument();
    expect(screen.getByText('In this event · 9')).toBeVisible();
  });

  it('pages both lists of a large roster without losing chosen golfers', async () => {
    const players = namedPlayers(40, (index) => `Fictional golfer ${String(index + 1).padStart(2, '0')}`);
    const changed = renderRoster(players.slice(0, 20).map((player) => player.id), players);
    const user = userEvent.setup();
    expect(inEvent().getAllByRole('listitem')).toHaveLength(12);
    expect(toAdd().getAllByRole('button')).toHaveLength(12);
    await user.click(screen.getByRole('button', { name: 'Next selected players' }));
    expect(inEvent().getByRole('button', { name: 'Remove Fictional golfer 20' })).toBeVisible();
    await user.type(screen.getByRole('searchbox'), '40');
    await user.click(toAdd().getByRole('button', { name: 'Add Fictional golfer 40, HI unknown' }));
    expect(changed).toHaveBeenLastCalledWith([...players.slice(0, 20).map((player) => player.id), fictionalId(40)]);
    await user.click(screen.getByRole('button', { name: 'Previous selected players' }));
    expect(inEvent().getByRole('button', { name: 'Remove Fictional golfer 01' })).toBeVisible();
  });

  it('keeps a locked roster read-only and shows unavailable saved selections explicitly', () => {
    const changed = vi.fn();
    render(<SetupRoster players={fictionalPlayers.slice(0, 3)} selectedIds={fictionalWorkspace.roster.map((player) => player.playerId)}
      savedRoster={fictionalWorkspace.roster} locked onChange={changed} />);
    expect(screen.getByText('Fictional Player 4')).toBeVisible();
    expect(screen.getByText('Saved roster player unavailable in catalog')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(changed).not.toHaveBeenCalled();
  });

  it('lets a locked large roster page through saved selections', async () => {
    const players = namedPlayers(40, (index) => `Fictional golfer ${String(index + 1)}`);
    render(<SetupRoster players={players} selectedIds={players.map((player) => player.id)} savedRoster={[]}
      locked onChange={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Saved player roster (40 selected)' })).toBeDisabled();
    const next = screen.getByRole('button', { name: 'Next selected players' });
    expect(next).toBeEnabled();
    await userEvent.setup().click(next);
    expect(inEvent().getByText('Fictional golfer 13')).toBeVisible();
  });

  it('does not treat a missing catalog as an empty roster and does not submit a form on search Enter', async () => {
    const submit = vi.fn();
    render(<form onSubmit={(event) => { event.preventDefault(); submit(); }}><SetupRoster players={[]}
      selectedIds={[fictionalId(1)]} savedRoster={fictionalWorkspace.roster} locked={false} onChange={vi.fn()} />
      <button>Save</button></form>);
    expect(screen.getByText('Saved roster player unavailable in catalog')).toBeVisible();
    expect(screen.getByText('No saved players yet. Add a new golfer above.')).toBeVisible();
    expect(screen.queryByText('No players selected.')).not.toBeInTheDocument();
    await userEvent.setup().type(screen.getByRole('searchbox'), 'Fictional{Enter}');
    expect(submit).not.toHaveBeenCalled();
  });
});
