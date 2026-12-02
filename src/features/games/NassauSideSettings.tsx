import type { NassauSide } from '../../domain/nassau';
import type { RoundGroup } from '../../domain/setup';
import type { GameDraft } from './game-draft';

interface NassauSideSettingsProps {
  readonly draft: GameDraft;
  readonly roster: readonly { readonly playerId: string; readonly displayName: string }[];
  readonly groups: readonly RoundGroup[];
  readonly onChange: (draft: GameDraft) => void;
}

/** The heading of one side: Golfer and Opponent in singles, otherwise Golfer or Team with its number. */
function sideLegend(draft: GameDraft, side: NassauSide, sideIndex: number): string {
  if (draft.nassauVariant === 'singles') return sideIndex === 0 ? 'Golfer' : 'Opponent';
  const label = side.playerIds.length === 1 ? 'Golfer' : 'Team';
  return `${label} ${String(sideIndex + 1)}`;
}

/** The label of one golfer picker within a side. */
function golferLabel(draft: GameDraft, side: NassauSide, sideIndex: number, position: number): string {
  if (draft.nassauVariant === 'singles') return sideIndex === 0 ? 'Golfer' : 'Opponent';
  if (side.playerIds.length === 1) return `Golfer ${String(sideIndex + 1)}`;
  return `Team ${String(sideIndex + 1)} golfer ${String(position + 1)}`;
}

function withSide(draft: GameDraft, sideId: string, change: (side: NassauSide) => NassauSide): GameDraft {
  const sides = (draft.nassauSides ?? []).map((side) => side.id === sideId ? change(side) : side);
  return { ...draft, nassauSides: sides };
}

/**
 * Picks the golfers on each Nassau or Match Play side, and team names, from the game's playing group. Used
 * in setup, and after scoring starts when the API lets the sides change.
 */
export function NassauSideSettings({ draft, roster, groups, onChange }: NassauSideSettingsProps) {
  const groupPlayerIds = groups.find((group) => group.number === draft.groupNumber)?.playerIds ?? [];
  const displayName = (playerId: string) => roster.find((entry) => entry.playerId === playerId)?.displayName ?? 'Golfer unavailable';
  const takenElsewhere = (playerId: string, current: string) => playerId !== current
    && (draft.nassauSides ?? []).some((side) => side.playerIds.includes(playerId));
  return <>{(draft.nassauSides ?? []).map((side, sideIndex) => <fieldset key={side.id}>
    <legend>{sideLegend(draft, side, sideIndex)}</legend>
    {side.playerIds.length > 1 && <label>Team {sideIndex + 1} name<input value={side.name} onChange={(event) => {
      onChange(withSide(draft, side.id, (entry) => ({ ...entry, name: event.target.value })));
    }} /></label>}
    {side.playerIds.map((id, position) => <label key={position}>{golferLabel(draft, side, sideIndex, position)}
      <select value={id} onChange={(event) => {
        const chosen = event.target.value;
        onChange(withSide(draft, side.id, (entry) => ({ ...entry,
          playerIds: entry.playerIds.map((playerId, index) => index === position ? chosen : playerId) })));
      }}><option value="">Choose participant</option>
        {groupPlayerIds.map((playerId) => <option key={playerId} value={playerId} disabled={takenElsewhere(playerId, id)}>
          {displayName(playerId)}</option>)}
      </select></label>)}
  </fieldset>)}</>;
}
