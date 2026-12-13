import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlayerProfile } from '../../domain/catalog';
import type { RoundGroup } from '../../domain/setup';
import { GroupsBoard } from './GroupsBoard';
import { boardGroupOf, golferOnBoard, placeOnBoard } from './groups-board.test-support';

const players: readonly PlayerProfile[] = Array.from({ length: 9 }, (_, index) => ({
  id: `p${String(index + 1)}`, displayName: `Fictional Golfer ${String(index + 1)}`,
  currentIndex: null, etag: 'player-v1', createdAt: '2026-01-01',
}));
const ids = (from: number, to: number) => players.slice(from - 1, to).map((player) => player.id);

/** Renders one round's board over a stateful draft and records every change it makes. */
function renderBoard(initial: readonly RoundGroup[], options: {
  readonly rosterIds?: readonly string[];
  readonly roundNumber?: number;
  readonly firstRoundGroups?: readonly RoundGroup[];
  readonly locked?: boolean;
} = {}) {
  const changed = vi.fn<(groups: readonly RoundGroup[]) => void>();
  function Fixture() {
    const [groups, setGroups] = useState(initial);
    return <GroupsBoard roundNumber={options.roundNumber ?? 1} groups={groups}
      rosterIds={options.rosterIds ?? ids(1, 9)} players={players} locked={options.locked ?? false} firstRoundGroups={options.firstRoundGroups} firstHole={1}
      onChange={(value) => { changed(value); setGroups(value); }} />;
  }
  render(<Fixture />);
  return { changed, user: userEvent.setup() };
}

function groupCard(number: number) {
  return within(screen.getByRole('region', { name: `Group ${String(number)}` }));
}

describe('groups board', () => {
  it('lists golfers not in a group by name with an avatar and shows each group\'s count', () => {
    renderBoard([{ number: 1, playerIds: ids(1, 4) }, { number: 2, playerIds: ids(5, 6), startingHole: 10 }]);
    const waiting = within(screen.getByRole('region', { name: 'Round 1 golfers not in a group' }));
    expect(waiting.getByRole('heading', { name: 'Not in a group · 3' })).toBeVisible();
    expect(waiting.getByRole('button', { name: 'Fictional Golfer 7' })).toHaveTextContent('F7Fictional Golfer 7');
    expect(groupCard(1).getByText('4 of 4')).toBeVisible();
    expect(groupCard(2).getByText('2 of 4')).toBeVisible();
    expect(groupCard(2).getByText('Starts hole 10')).toBeVisible();
    expect(groupCard(1).queryByText(/Starts hole/)).not.toBeInTheDocument();
  });

  it('places a picked golfer with a second tap and announces where they went', async () => {
    const { changed, user } = renderBoard([{ number: 1, playerIds: ids(1, 4) }, { number: 2, playerIds: ids(5, 6) }]);
    await user.click(golferOnBoard('Fictional Golfer 7'));
    expect(golferOnBoard('Fictional Golfer 7')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Choose a group for Fictional Golfer 7/)).toBeVisible();
    // A full group offers no place to go; only groups with room do.
    expect(groupCard(1).queryByRole('button', { name: /^Place / })).not.toBeInTheDocument();
    expect(groupCard(1).getByText('Full')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Place Fictional Golfer 7 in Group 2' }));
    expect(changed).toHaveBeenLastCalledWith([
      { number: 1, playerIds: ids(1, 4) },
      { number: 2, playerIds: ids(5, 7) },
    ]);
    expect(screen.getByRole('status')).toHaveTextContent('Fictional Golfer 7 is in Group 2.');
    expect(golferOnBoard('Fictional Golfer 7')).toHaveFocus();
    expect(golferOnBoard('Fictional Golfer 7')).toHaveAttribute('aria-pressed', 'false');
  });

  it('works from the keyboard alone, and Escape puts a pick down', async () => {
    const { changed, user } = renderBoard([{ number: 1, playerIds: ids(1, 3) }]);
    golferOnBoard('Fictional Golfer 9').focus();
    await user.keyboard('{Enter}');
    expect(golferOnBoard('Fictional Golfer 9')).toHaveAttribute('aria-pressed', 'true');
    await user.keyboard('{Escape}');
    expect(golferOnBoard('Fictional Golfer 9')).toHaveAttribute('aria-pressed', 'false');
    expect(golferOnBoard('Fictional Golfer 9')).toHaveFocus();
    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'Place Fictional Golfer 9 in Group 1' }).focus();
    await user.keyboard(' ');
    expect(changed).toHaveBeenLastCalledWith([{ number: 1, playerIds: [...ids(1, 3), 'p9'] }]);
  });

  it('moves a golfer to a new group, back out of every group, and drops groups it empties', async () => {
    const { changed, user } = renderBoard([{ number: 1, playerIds: ids(1, 4) }]);
    await placeOnBoard(user, 'Fictional Golfer 1', 'new');
    expect(boardGroupOf('Fictional Golfer 1')).toBe('Group 2');
    expect(groupCard(1).getByText('3 of 4')).toBeVisible();
    // A golfer alone in a group gets no "New group": it would only renumber them.
    await user.click(golferOnBoard('Fictional Golfer 1'));
    expect(screen.queryByRole('button', { name: /in new Group/ })).not.toBeInTheDocument();
    await user.click(golferOnBoard('Fictional Golfer 1'));
    await placeOnBoard(user, 'Fictional Golfer 1', 'none');
    expect(boardGroupOf('Fictional Golfer 1')).toBe('none');
    expect(changed).toHaveBeenLastCalledWith([{ number: 1, playerIds: ids(2, 4) }]);
  });

  it('fills open spots in order, then new foursomes, without moving placed golfers', async () => {
    const { changed, user } = renderBoard([{ number: 1, playerIds: ['p9', 'p8'] }]);
    await user.click(screen.getByRole('button', { name: 'Fill in order' }));
    expect(changed).toHaveBeenLastCalledWith([
      { number: 1, playerIds: ['p9', 'p8', 'p1', 'p2'] },
      { number: 2, playerIds: ids(3, 6) },
      { number: 3, playerIds: ids(7, 7) },
    ]);
    expect(screen.getByRole('status')).toHaveTextContent('Placed 7 golfers in order.');
    expect(screen.getByRole('button', { name: 'Fill in order' })).toBeDisabled();
  });

  it('shuffles everyone into even groups and Undo restores the board before it', async () => {
    const before: readonly RoundGroup[] = [{ number: 1, playerIds: ids(1, 4) }, { number: 2, playerIds: ids(5, 6) }];
    const { changed, user } = renderBoard(before);
    await user.click(screen.getByRole('button', { name: 'Shuffle' }));
    const shuffled = changed.mock.lastCall?.[0] ?? [];
    expect(shuffled.map((group) => group.playerIds.length)).toEqual([3, 3, 3]);
    expect(shuffled.flatMap((group) => group.playerIds).sort()).toEqual(ids(1, 9).sort());
    expect(screen.getByRole('status')).toHaveTextContent('Shuffled 9 golfers into 3 groups.');
    await user.click(screen.getByRole('button', { name: 'Undo shuffle' }));
    expect(changed).toHaveBeenLastCalledWith(before);
    expect(screen.queryByRole('button', { name: /^Undo/ })).not.toBeInTheDocument();
  });

  it('forgets Undo once a golfer is moved by hand, so a later Undo never reverts that move', async () => {
    const { user } = renderBoard([{ number: 1, playerIds: ids(1, 4) }]);
    await user.click(screen.getByRole('button', { name: 'Fill in order' }));
    expect(screen.getByRole('button', { name: 'Undo fill in order' })).toBeVisible();
    await placeOnBoard(user, 'Fictional Golfer 1', 'new');
    expect(screen.queryByRole('button', { name: /^Undo/ })).not.toBeInTheDocument();
  });

  it('undoes with the round\'s current starting holes, so a group the shuffle removed starts on hole 1', async () => {
    // Groups 1 and 2 start on holes 1 and 5; Group 3, which the shuffle of five golfers removes, on hole 18.
    const before: readonly RoundGroup[] = [
      { number: 1, playerIds: ids(1, 2), startingHole: 1 },
      { number: 2, playerIds: ids(3, 4), startingHole: 5 },
      { number: 3, playerIds: ids(5, 5), startingHole: 18 },
    ];
    const { changed, user } = renderBoard(before, { rosterIds: ids(1, 5) });
    await user.click(screen.getByRole('button', { name: 'Shuffle' }));
    await user.click(screen.getByRole('button', { name: 'Undo shuffle' }));
    expect(changed).toHaveBeenLastCalledWith([before[0], before[1], { number: 3, playerIds: ids(5, 5) }]);
  });

  it('withdraws Undo when the round changes after a shuffle, such as a new starting hole', async () => {
    const changed = vi.fn<(groups: readonly RoundGroup[]) => void>();
    // The parent edits a starting hole outside the board, as the Shotgun start section does. Starting in Group 2
    // makes any shuffle a change (it deals into Group 1), so Undo is always offered.
    function Fixture() {
      const [groups, setGroups] = useState<readonly RoundGroup[]>([{ number: 2, playerIds: ids(1, 4) }]);
      return <>
        <GroupsBoard roundNumber={1} groups={groups} rosterIds={ids(1, 4)} players={players} locked={false}
          onChange={(value) => { changed(value); setGroups(value); }} />
        <button type="button" onClick={() => {
          setGroups(groups.map((group) => ({ ...group, startingHole: 10 })));
        }}>Start on hole 10</button>
      </>;
    }
    render(<Fixture />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Shuffle' }));
    expect(screen.getByRole('button', { name: 'Undo shuffle' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Start on hole 10' }));
    expect(screen.queryByRole('button', { name: 'Undo shuffle' })).not.toBeInTheDocument();
  });

  it('copies round 1\'s groups into a later round, leaving golfers round 1 has not placed', async () => {
    const roundOne: readonly RoundGroup[] = [{ number: 1, playerIds: ids(1, 4) }, { number: 2, playerIds: ids(5, 7) }];
    const { changed, user } = renderBoard([{ number: 1, playerIds: ['p9'], startingHole: 5 }],
      { roundNumber: 2, firstRoundGroups: roundOne });
    await user.click(screen.getByRole('button', { name: 'Copy from round 1' }));
    expect(changed).toHaveBeenLastCalledWith([{ number: 1, playerIds: ids(1, 4), startingHole: 5 }, roundOne[1]]);
    expect(screen.getByRole('status')).toHaveTextContent('Copied round 1\'s groups. 2 golfers not in a group.');
    await user.click(screen.getByRole('button', { name: 'Copy from round 1' }));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('No changes needed.');
  });

  it('offers Copy from round 1 only on later rounds once round 1 has groups', () => {
    renderBoard([], { roundNumber: 1, firstRoundGroups: [{ number: 1, playerIds: ids(1, 4) }] });
    renderBoard([], { roundNumber: 2, firstRoundGroups: [] });
    expect(screen.queryByRole('button', { name: 'Copy from round 1' })).not.toBeInTheDocument();
  });

  it('shows a locked round\'s groups by name without any controls', () => {
    renderBoard([{ number: 1, playerIds: ids(1, 4) }], { rosterIds: ids(1, 4), locked: true });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(groupCard(1).getByText('Fictional Golfer 1')).toBeVisible();
  });

  it('keeps an over-full group from older data visible until someone moves out', async () => {
    const { user } = renderBoard([{ number: 1, playerIds: ids(1, 5) }, { number: 2, playerIds: ids(6, 7) }]);
    expect(groupCard(1).getByText('5 of 4')).toBeVisible();
    expect(screen.getByText('Group 1 has 5 players; maximum four. Move someone out.')).toBeVisible();
    await placeOnBoard(user, 'Fictional Golfer 5', 2);
    expect(screen.queryByText(/has 5 players/)).not.toBeInTheDocument();
    expect(groupCard(1).getByText('4 of 4')).toBeVisible();
  });

  it('names a golfer the catalog no longer lists instead of showing a blank chip', () => {
    renderBoard([{ number: 1, playerIds: ['gone'] }], { rosterIds: ['gone'] });
    expect(groupCard(1).getByRole('button', { name: 'Saved player' })).toHaveTextContent('?Saved player');
  });
});
