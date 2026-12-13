import type { RoundGroup } from '../../domain/setup';
import { DotsStakeField } from '../dots';
import type { GameDraft } from './game-draft';
import { PointStakeField } from './PointStakeField';
import { hasStakeQuestion } from './stake-question';

interface GameStakeFieldsProps {
  readonly draft: GameDraft;
  readonly groups: readonly RoundGroup[];
  readonly onChange: (draft: GameDraft) => void;
}

/** The stake bets of a Nassau (front, back, overall) or Match Play (one match), in their saved slots. */
function matchStakeBets(draft: GameDraft): readonly { readonly label: string; readonly index: number }[] {
  if (draft.kind === 'match-play') return [{ label: 'Match', index: 2 }];
  return ['Front', 'Back', 'Overall'].map((label, index) => ({ label, index }));
}

function MatchStakeFields({ draft, onChange }: Omit<GameStakeFieldsProps, 'groups'>) {
  function changeStake(index: number, value: string) {
    const nassauStakes = [0, 1, 2].map((position) => {
      if (position === index) return value;
      return draft.nassauStakes?.[position] ?? '';
    });
    onChange({ ...draft, nassauStakes });
  }
  return <>
    {matchStakeBets(draft).map(({ label, index }) => <label key={label}>{label} stake per side · $
      <input inputMode="decimal" value={draft.nassauStakes?.[index] ?? ''}
        onChange={(event) => { changeStake(index, event.target.value); }} />
    </label>)}
    <button type="button" onClick={() => { onChange({ ...draft, nassauStakes: ['0', '0', '0'] }); }}>
      No planned money</button>
    <small>Enter dollars and cents, including explicit 0. No default stake or payment. Presses inherit their
      parent&apos;s stake and end hole.</small>
  </>;
}

function WolfStakeField({ draft, onChange }: Omit<GameStakeFieldsProps, 'groups'>) {
  return <>
    <label>$ per dot difference<span>$ <input aria-label="$ per dot difference" inputMode="decimal"
      value={draft.stake ?? ''} onChange={(event) => { onChange({ ...draft, stake: event.target.value }); }} />
    </span></label>
    <small>Optional dollars and cents. Blank or 0 means points-only; one individual settlement per opponent.</small>
  </>;
}

/** How each Churchie version settles its rate per dot. */
function churchieStakeHint(version: GameDraft['churchieVersion']): string {
  if (version === 3) return 'Per-opponent planned settlement; blank or 0 is points-only. Nothing paid.';
  if (version === 2) return 'Per-opponent planned settlement; 0 is points-only. Nothing paid.';
  return 'Dollars and cents: 1.00 = $1 per dot; 0 = no planned money. Planned shared pot only, no payments.';
}

function ChurchieStakeField({ draft, onChange }: Omit<GameStakeFieldsProps, 'groups'>) {
  return <>
    <label>$ per dot<input aria-label="$ per dot" inputMode="decimal" value={draft.amountPerDotMinor ?? ''}
      onChange={(event) => { onChange({ ...draft, amountPerDotMinor: event.target.value }); }} /></label>
    <small>{churchieStakeHint(draft.churchieVersion)}</small>
  </>;
}

/** The stake of one game, in that game's own unit: per side, per dot or per point. */
export function GameStakeFields({ draft, groups, onChange }: GameStakeFieldsProps) {
  if (!hasStakeQuestion(draft, groups)) return null;
  switch (draft.kind) {
    case 'nassau':
    case 'match-play':
      return <MatchStakeFields draft={draft} onChange={onChange} />;
    case 'wolf':
      return <WolfStakeField draft={draft} onChange={onChange} />;
    case 'churchy':
      return <ChurchieStakeField draft={draft} onChange={onChange} />;
    case 'dots':
      return <DotsStakeField draft={draft} onChange={(patch) => { onChange({ ...draft, ...patch }); }} />;
    default:
      return <PointStakeField draft={draft} onChange={onChange} />;
  }
}
