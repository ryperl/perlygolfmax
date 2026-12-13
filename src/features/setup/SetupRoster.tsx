import { useState } from 'react';
import type { PlayerProfile } from '../../domain/catalog';
import type { EventRosterPlayer } from '../../domain/setup';
import { SetupPager } from './SetupPager';
import { comparePlayerNames } from '../../domain/player-order';
import { golferInitials, indexText } from './roster-labels';

/** Twelve rows keep a page of golfers on about one phone screen. */
const pageSize = 12;

function lastPage(count: number): number {
  return Math.max(0, Math.ceil(count / pageSize) - 1);
}

function pageOf<T>(items: readonly T[], page: number): readonly T[] {
  return items.slice(page * pageSize, (page + 1) * pageSize);
}

/**
 * The Players step: who is in this event first, each with Remove, then the rest of the organizer's golfers to add.
 * Selection order is kept as chosen; only the display is sorted by surname.
 */
export function SetupRoster({ players, selectedIds, savedRoster, locked, onChange }: {
  readonly players: readonly PlayerProfile[];
  readonly selectedIds: readonly string[];
  readonly savedRoster: readonly EventRosterPlayer[];
  readonly locked: boolean;
  readonly onChange: (ids: readonly string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedPage, setSelectedPage] = useState(0);
  const [availablePage, setAvailablePage] = useState(0);
  const term = query.trim().toLowerCase();
  const selected = players.filter((player) => selectedIds.includes(player.id)).sort(comparePlayerNames);
  const unavailable = selectedIds.filter((id) => !players.some((player) => player.id === id));
  const available = players
    .filter((player) => !selectedIds.includes(player.id) && player.displayName.toLowerCase().includes(term))
    .sort(comparePlayerNames);
  const selectedOffset = Math.min(selectedPage, lastPage(selected.length));
  const availableOffset = Math.min(availablePage, lastPage(available.length));

  function remove(id: string) {
    onChange(selectedIds.filter((selectedId) => selectedId !== id));
  }

  function add(id: string) {
    onChange([...selectedIds, id]);
  }

  function unavailableName(id: string): string {
    return savedRoster.find((player) => player.playerId === id)?.displayName ?? 'Unavailable player';
  }

  return <><fieldset className="setup-roster" disabled={locked}>
    <legend>Saved player roster ({selectedIds.length} selected)</legend>
    {locked && <p>Roster locked because scoring has started in a saved round.</p>}
    <h4 className="setup-roster-heading">In this event · {selectedIds.length}</h4>
    {selectedIds.length === 0 && <p>No players selected.</p>}
    <ul className="setup-roster-list" aria-label="In this event">
      {unavailable.map((id) => <li key={id}>
        <span className="setup-avatar" aria-hidden="true">?</span>
        <span className="setup-roster-name">{unavailableName(id)}
          <small>Saved roster player unavailable in catalog</small></span>
        {!locked && <button type="button" className="setup-remove" aria-label={`Remove ${unavailableName(id)}`}
          onClick={() => { remove(id); }}>×</button>}
      </li>)}
      {pageOf(selected, selectedOffset).map((player) => <li key={player.id}>
        <span className="setup-avatar" aria-hidden="true">{golferInitials(player.displayName)}</span>
        <span className="setup-roster-name">{player.displayName}
          <small data-missing={player.currentIndex ? undefined : 'true'}>{indexText(player)}</small></span>
        {!locked && <button type="button" className="setup-remove" aria-label={`Remove ${player.displayName}`}
          onClick={() => { remove(player.id); }}>×</button>}
      </li>)}
    </ul>
    {!locked && <>
      <h4 className="setup-roster-heading">Add from your golfers</h4>
      <label>Find players<input type="search" value={query} onChange={(event) => {
        setQuery(event.target.value);
        setAvailablePage(0);
      }} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} /></label>
      <ul className="setup-add-list" aria-label="Add from your golfers">
        {pageOf(available, availableOffset).map((player) => <li key={player.id}>
          <button type="button" aria-label={`Add ${player.displayName}, ${indexText(player)}`}
            onClick={() => { add(player.id); }}>
            <span className="setup-avatar" aria-hidden="true">{golferInitials(player.displayName)}</span>
            <span className="setup-add-name">{player.displayName}<small>{indexText(player)}</small></span>
            <span aria-hidden="true">+</span>
          </button>
        </li>)}
      </ul>
      <SetupPager page={availableOffset} count={available.length} size={pageSize} label="available players"
        onChange={setAvailablePage} />
      {players.length === 0 && <p>No saved players yet. Add a new golfer above.</p>}
      {players.length > 0 && available.length === 0 && <p>{term
        ? 'No other players match your search. Selected players stay above.'
        : 'All saved players are selected.'}</p>}
    </>}
  </fieldset>
    <SetupPager page={selectedOffset} count={selected.length} size={pageSize} label="selected players"
      onChange={setSelectedPage} />
  </>;
}
