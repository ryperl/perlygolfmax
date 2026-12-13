import { useId } from 'react';
import type { GameDraft } from './game-draft';

interface PointStakeFieldProps {
  readonly draft: GameDraft;
  readonly onChange: (draft: GameDraft) => void;
}

/** The optional Nines, Sixes and 3s stake per point, typed in dollars. */
export function PointStakeField({ draft, onChange }: PointStakeFieldProps) {
  const stakeHint = useId();
  return <>
    <label>Stake per point ($)
      <input inputMode="decimal" value={draft.stake ?? ''} aria-describedby={stakeHint} placeholder="Points only"
        onChange={(event) => { onChange({ ...draft, stake: event.target.value }); }} />
    </label>
    <small id={stakeHint}>Each golfer settles the point difference with each other golfer once. Leave blank for points only.</small>
  </>;
}
