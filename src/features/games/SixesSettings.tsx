import { useId } from 'react';
import { sixesPlayerCount } from '../../domain/sixes';
import type { RoundGroup } from '../../domain/setup';
import type { GameDraft } from './game-draft';
import { sixesDraftProblem, sixesGameName } from './game-draft';

interface SixesSettingsProps {
  readonly draft: GameDraft;
  readonly groups: readonly RoundGroup[];
  readonly playerIds: readonly string[];
  readonly playerName: (playerId: string) => string;
  readonly onChange: (draft: GameDraft) => void;
}

/** The pairing each first-team method starts with, as golfers read it on the first tee. */
function firstTeamsHint(orderMode: 'tee-flip' | 'approach'): string {
  if (orderMode === 'approach') {
    return 'On the first played hole, rank approaches closest to farthest. Closest + farthest play the middle two, '
      + 'then 1+3 vs 2+4, then 1+2 vs 3+4.';
  }
  return 'On the first tee, flip for order. First + second play third + fourth, then 1+3 vs 2+4, then 1+4 vs 2+3.';
}

/**
 * Sixes- and 3s-only settings: the saved foursome, how the first teams are chosen, High/Low Sweep
 * and an optional stake per point. Gross or net uses the shared score basis and handicap controls.
 */
export function SixesSettings({ draft, groups, playerIds, playerName, onChange }: SixesSettingsProps) {
  const stakeHint = useId();
  const sweepHint = useId();
  const eligibleGroups = groups.filter((group) => group.playerIds.length === sixesPlayerCount);
  const golfers = draft.sixesPlayers ?? [];
  const rotationHoles = draft.sixesRotationHoles ?? 6;
  const orderMode = draft.sixesOrderMode ?? 'tee-flip';
  const problem = sixesDraftProblem(draft, playerIds, groups);
  // If round setup changed this group's golfers, show the placeholder so choosing the group again copies them.
  const selectedGroup = eligibleGroups.find((group) => group.number === draft.groupNumber);
  const selectionCurrent = selectedGroup !== undefined && sameGolfers(selectedGroup.playerIds, golfers);

  function chooseGroup(value: string) {
    const group = eligibleGroups.find((entry) => entry.number === Number(value));
    if (group) onChange({ ...draft, groupNumber: group.number, sixesPlayers: group.playerIds });
  }

  return <section aria-label={`${sixesGameName(rotationHoles)} setup`}>
    <label>Saved foursome
      <select value={selectionCurrent ? selectedGroup.number : ''} onChange={(event) => { chooseGroup(event.target.value); }}>
        <option value="">Choose a saved foursome</option>
        {eligibleGroups.map((group) => <option key={group.number} value={group.number}>Group {group.number}</option>)}
      </select>
    </label>
    {selectionCurrent && <p>{golfers.map(playerName).join(' · ')}</p>}
    <label>Choose first teams by
      <select value={orderMode} onChange={(event) => {
        const method = event.target.value;
        if (method === 'tee-flip' || method === 'approach') onChange({ ...draft, sixesOrderMode: method });
      }}>
        <option value="tee-flip">Tee flip · Choose first through fourth</option>
        <option value="approach">Approach rank · Closest through farthest</option>
      </select>
    </label>
    <small>{firstTeamsHint(orderMode)} Partners change every {rotationHoles} played holes.
      Golfers are chosen in score entry, not here.</small>
    <label><input type="checkbox" checked={draft.sixesHighLowSweep === true} aria-describedby={sweepHint}
      onChange={(event) => { onChange({ ...draft, sixesHighLowSweep: event.target.checked }); }} /> High/Low Sweep</label>
    <small id={sweepHint}>One extra point each when the same partners win both High and Low on a hole.</small>
    <label>Stake per point (USD)
      <input inputMode="decimal" value={draft.stake ?? ''} aria-describedby={stakeHint} placeholder="Points only"
        onChange={(event) => { onChange({ ...draft, stake: event.target.value }); }} />
    </label>
    <small id={stakeHint}>Each golfer settles the point difference with each other golfer once. Leave blank for points only.</small>
    <p>Each hole, High compares each pair’s higher ball and Low each pair’s lower ball: 1 point to each winning
      teammate. Ties push, with no carry. A pickup, X7 or DNF loses High; its partner’s ball still plays Low.</p>
    {problem && <p role="status">{problem}</p>}
  </section>;
}

function sameGolfers(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}
