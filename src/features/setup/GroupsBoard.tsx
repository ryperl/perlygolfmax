import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { PlayerProfile } from '../../domain/catalog';
import { comparePlayerNames } from '../../domain/player-order';
import type { RoundGroup } from '../../domain/setup';
import {
  copyGroups, fillInOrder, groupCapacity, groupNumberOf, hasRoom, nextGroupNumber, placeGolfer, sameGroups,
  shuffleGroups, sortedGroups, type GroupTarget,
} from './group-board';
import { golferInitials } from './roster-labels';

/** A whole-board change that Undo can take back, such as a shuffle. */
interface BulkChange {
  readonly label: string;
  readonly before: readonly RoundGroup[];
  /** The groups the change produced. Undo is offered only while the round still has exactly these. */
  readonly after: readonly RoundGroup[];
}

interface Golfer {
  readonly id: string;
  readonly name: string;
}

/** Stands in for a golfer the catalog no longer lists, so the board never shows an empty chip. */
const unknownName = 'Saved player';

/**
 * The Groups step board for one round: golfers not yet in a group, then one card per playing group. Tap (or press)
 * a golfer, then tap Place on a group. Fill in order, Shuffle and Copy from round 1 change the whole board, and Undo
 * takes the last of those back. It only edits the draft; saving stays with Save event workspace.
 */
export function GroupsBoard({
  roundNumber, groups, rosterIds, players, locked, firstRoundGroups, firstHole, onChange,
}: {
  readonly roundNumber: number;
  readonly groups: readonly RoundGroup[];
  readonly rosterIds: readonly string[];
  readonly players: readonly PlayerProfile[];
  readonly locked: boolean;
  /** Round 1's draft groups, offered to later rounds by "Copy from round 1". Omitted for round 1. */
  readonly firstRoundGroups?: readonly RoundGroup[] | undefined;
  /** The first hole of the round's layout, so a shotgun start on another hole can be shown on its card. */
  readonly firstHole?: number | undefined;
  readonly onChange: (groups: readonly RoundGroup[]) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lastBulk, setLastBulk] = useState<BulkChange | null>(null);
  const [status, setStatus] = useState('');
  const board = useRef<HTMLDivElement>(null);
  // A moved golfer's button is replaced by one in its new group; keyboard focus follows it there.
  const focusGolfer = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = focusGolfer.current;
    if (!id) return;
    focusGolfer.current = null;
    board.current?.querySelector<HTMLButtonElement>(`button[data-golfer-id="${CSS.escape(id)}"]`)?.focus();
  });

  const golfers = rosterIds.map((id) => golferFor(id, players));
  const unassigned = golfers.filter((golfer) => groupNumberOf(groups, golfer.id) === undefined)
    .sort((left, right) => comparePlayerNames(
      { id: left.id, displayName: left.name }, { id: right.id, displayName: right.name }));
  const selected = golfers.find((golfer) => golfer.id === selectedId) ?? null;
  const selectedGroup = selected ? groupNumberOf(groups, selected.id) : undefined;

  function place(golfer: Golfer, target: GroupTarget) {
    const next = placeGolfer(groups, golfer.id, target);
    setSelectedId(null);
    setLastBulk(null);
    focusGolfer.current = golfer.id;
    setStatus(placedMessage(golfer, groupNumberOf(next, golfer.id)));
    onChange(next);
  }

  function toggle(golfer: Golfer) {
    if (selectedId === golfer.id) {
      setSelectedId(null);
      setStatus('');
      return;
    }
    // The picked band below names the golfer and the choice; the status line stays for finished changes.
    setSelectedId(golfer.id);
    setStatus('');
  }

  function applyBulk(label: string, next: readonly RoundGroup[], message: string) {
    setSelectedId(null);
    if (sameGroups(next, groups)) {
      setStatus('No changes needed.');
      return;
    }
    setLastBulk({ label, before: groups, after: next });
    setStatus(message);
    onChange(next);
  }

  // Any later edit, such as a starting hole or a new layout that resets them, withdraws Undo, so it can never bring
  // back a starting hole the round no longer has.
  const undoable = lastBulk && sameGroups(groups, lastBulk.after) ? lastBulk : null;

  function undo() {
    if (!undoable) return;
    const restored = restoredGroups(undoable.before, groups, rosterIds);
    setLastBulk(null);
    setSelectedId(null);
    setStatus(`Undid ${undoable.label}.`);
    onChange(restored);
  }

  function fill() {
    const next = fillInOrder(groups, unassigned.map((golfer) => golfer.id));
    applyBulk('fill in order', next, `Placed ${countGolfers(unassigned.length)} in order.`);
  }

  function shuffle() {
    const next = shuffleGroups(groups, rosterIds);
    applyBulk('shuffle', next, `Shuffled ${countGolfers(rosterIds.length)} into ${countGroups(next.length)}.`);
  }

  function copyFirstRound(source: readonly RoundGroup[]) {
    const next = copyGroups(source, groups, rosterIds);
    const placed = next.reduce((total, group) => total + group.playerIds.length, 0);
    const left = rosterIds.length - placed;
    const remainder = left > 0 ? ` ${countGolfers(left)} not in a group.` : '';
    applyBulk('copy from round 1', next, `Copied round 1's groups.${remainder}`);
  }

  /** Puts the pick down and returns focus to the golfer who was picked. */
  function cancelPick() {
    if (!selected) return;
    focusGolfer.current = selected.id;
    setSelectedId(null);
    setStatus('');
  }

  function cancelOnEscape(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape' || !selected) return;
    event.preventDefault();
    cancelPick();
  }

  function golferButton(golfer: Golfer) {
    const initials = golfer.name === unknownName ? '?' : golferInitials(golfer.name);
    const content = <>
      <span className="setup-avatar" aria-hidden="true">{initials}</span>
      <span className="group-golfer-name">{golfer.name}</span>
    </>;
    // A locked round shows who plays where without controls that cannot be used.
    if (locked) return <span className="group-golfer">{content}</span>;
    return <button type="button" className="group-golfer" data-golfer-id={golfer.id}
      aria-pressed={golfer.id === selectedId} onClick={() => { toggle(golfer); }}>{content}</button>;
  }

  /** The Place button, or "Full", on a group the picked golfer is not already in. */
  function placeControl(group: RoundGroup) {
    if (!selected || selectedGroup === group.number) return null;
    if (!hasRoom(group)) return <p className="group-card-full">Full</p>;
    return <button type="button" className="group-place"
      aria-label={`Place ${selected.name} in Group ${String(group.number)}`}
      onClick={() => { place(selected, group.number); }}>+ Place here</button>;
  }

  function groupCard(group: RoundGroup) {
    const start = startText(group, firstHole);
    const overFull = group.playerIds.length > groupCapacity;
    return <li key={group.number} className="card group-card">
      <section aria-label={`Group ${String(group.number)}`}>
        <div className="group-card-header">
          <h4>Group {group.number}</h4>
          {start && <span className="group-card-start">{start}</span>}
          <span className="group-card-count" data-over={overFull ? 'true' : undefined}>
            {group.playerIds.length} of {groupCapacity}</span>
        </div>
        {overFull && <p className="group-card-over">
          Group {group.number} has {group.playerIds.length} players; maximum four. Move someone out.</p>}
        <ul className="group-golfers">
          {group.playerIds.map((id) => <li key={id}>{golferButton(golferFor(id, players))}</li>)}
        </ul>
        {placeControl(group)}
      </section>
    </li>;
  }

  const copySource = roundNumber > 1 && firstRoundGroups && firstRoundGroups.length > 0 ? firstRoundGroups : undefined;
  const aloneInGroup = selectedGroup !== undefined
    && groups.find((group) => group.number === selectedGroup)?.playerIds.length === 1;
  const showUnassigned = unassigned.length > 0 || selectedGroup !== undefined;

  return <div ref={board} className="group-board" onKeyDown={cancelOnEscape}>
    {!locked && <div className="group-board-actions">
      <button type="button" className="button-tonal" disabled={unassigned.length === 0} onClick={fill}>
        Fill in order</button>
      <button type="button" className="button-tonal" disabled={rosterIds.length === 0} onClick={shuffle}>
        Shuffle</button>
      {copySource && <button type="button" className="button-tonal" onClick={() => { copyFirstRound(copySource); }}>
        Copy from round 1</button>}
      {undoable && <button type="button" className="button-ghost" onClick={undo}>Undo {undoable.label}</button>}
    </div>}
    <p className="group-board-status" role="status">{status}</p>
    {selected && <div className="group-board-picked">
      <span className="group-board-picked-text">
        Choose a group for {selected.name} · {pickedWhere(selectedGroup)}
      </span>
      <button type="button" className="button-ghost" onClick={cancelPick}>Cancel</button>
    </div>}
    {rosterIds.length === 0 && <p>Select the event players first.</p>}
    {showUnassigned && <section className="group-unassigned"
      aria-label={`Round ${String(roundNumber)} golfers not in a group`}>
      <h4 className="setup-roster-heading">Not in a group · {unassigned.length}</h4>
      <ul className="group-golfers">{unassigned.map((golfer) => <li key={golfer.id}>{golferButton(golfer)}</li>)}</ul>
      {selected && selectedGroup !== undefined && <button type="button" className="button-tonal group-place"
        aria-label={`Take ${selected.name} out of Group ${String(selectedGroup)}`}
        onClick={() => { place(selected, 'none'); }}>Take out of group</button>}
    </section>}
    {groups.length > 0 && <ul className="group-cards" aria-label={`Round ${String(roundNumber)} playing groups`}>
      {sortedGroups(groups).map(groupCard)}
    </ul>}
    {selected && !aloneInGroup && <button type="button" className="button-tonal group-place group-new"
      aria-label={`Place ${selected.name} in new Group ${String(nextGroupNumber(groups))}`}
      onClick={() => { place(selected, 'new'); }}>+ New group</button>}
  </div>;
}

/**
 * The groups from before a bulk change, for Undo. Golfers removed from the event since stay removed. Starting holes
 * come from the round as it is now, never from the snapshot: the layout may have changed since, so a group the change
 * removed comes back on the round's first hole rather than one the layout may no longer have.
 */
function restoredGroups(before: readonly RoundGroup[], current: readonly RoundGroup[],
  rosterIds: readonly string[]): readonly RoundGroup[] {
  return before
    .map((group) => {
      const restored: RoundGroup = { number: group.number,
        playerIds: group.playerIds.filter((id) => rosterIds.includes(id)) };
      const startingHole = current.find((item) => item.number === group.number)?.startingHole;
      if (startingHole === undefined) return restored;
      return { ...restored, startingHole };
    })
    .filter((group) => group.playerIds.length > 0);
}

function golferFor(id: string, players: readonly PlayerProfile[]): Golfer {
  return { id, name: players.find((player) => player.id === id)?.displayName ?? unknownName };
}

/** "Starts hole 10" for a shotgun start; nothing when the group starts on the round's first hole. */
function startText(group: RoundGroup, firstHole: number | undefined): string {
  if (group.startingHole === undefined || firstHole === undefined) return '';
  if (group.startingHole === firstHole) return '';
  return `Starts hole ${String(group.startingHole)}`;
}

function placedMessage(golfer: Golfer, groupNumber: number | undefined): string {
  if (groupNumber === undefined) return `${golfer.name} is not in a group.`;
  return `${golfer.name} is in Group ${String(groupNumber)}.`;
}

function pickedWhere(groupNumber: number | undefined): string {
  if (groupNumber === undefined) return 'not in a group yet';
  return `now in Group ${String(groupNumber)}`;
}

function countGolfers(count: number): string {
  return `${String(count)} ${count === 1 ? 'golfer' : 'golfers'}`;
}

function countGroups(count: number): string {
  return `${String(count)} ${count === 1 ? 'group' : 'groups'}`;
}
