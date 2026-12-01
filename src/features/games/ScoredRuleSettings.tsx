import { useId } from 'react';
import type { GameDraft } from './game-draft';

interface ScoredRuleSettingsProps {
  readonly draft: GameDraft;
  readonly disabled: boolean;
  readonly gameHandicapsSupported: boolean;
  readonly wolfHighLowSweepSupported: boolean;
  /** A linked Dots game still uses the legacy automatic Sweep, so Wolf's own High/Low Sweep stays off. */
  readonly legacyWolfSweep: boolean;
  readonly onChange: (draft: GameDraft) => void;
}

/** True when the game has a score basis and handicap rule that stay editable after scoring starts. */
function hasEditableHandicap(draft: GameDraft): boolean {
  switch (draft.kind) {
    case 'nassau':
    case 'match-play':
    case 'nines':
    case 'sixes':
      return true;
    case 'wolf':
      return draft.wolfVersion === 2;
    default:
      return false;
  }
}

/** True when the game has a High/Low Sweep option that stays editable after scoring starts. */
function hasEditableSweep(draft: GameDraft): boolean {
  return draft.kind === 'sixes' || draft.kind === 'wolf' && draft.wolfVersion === 2;
}

/** True when this game shows rules that can still change after scoring starts. */
export function hasScoredRuleSettings(draft: GameDraft): boolean {
  return hasEditableHandicap(draft) || hasEditableSweep(draft);
}

function sweepChecked(draft: GameDraft): boolean {
  if (draft.kind === 'sixes') return draft.sixesHighLowSweep === true;
  return draft.wolfHighLowSweep === true;
}

function withSweep(draft: GameDraft, checked: boolean): GameDraft {
  if (draft.kind === 'sixes') return { ...draft, sixesHighLowSweep: checked };
  return { ...draft, wolfHighLowSweep: checked };
}

/** Strokes off the lowest golfer only applies to net play, so gross falls back to the full handicap rule. */
function withBasis(draft: GameDraft, basis: 'gross' | 'net'): GameDraft {
  if (basis === 'gross' && draft.handicapRule === 'group-low-v1') return { ...draft, basis, handicapRule: 'full-course-v1' };
  return { ...draft, basis };
}

/**
 * After the first saved score, the golfers, sides and order of a money game are locked, but its score
 * basis, net handicap rule and High/Low Sweep can still change. Results for holes already played are
 * recalculated with the new rules.
 */
export function ScoredRuleSettings({ draft, disabled, gameHandicapsSupported, wolfHighLowSweepSupported, legacyWolfSweep,
  onChange }: ScoredRuleSettingsProps) {
  const ruleHint = useId();
  if (!hasScoredRuleSettings(draft)) return null;
  const pressGame = draft.kind === 'nassau' || draft.kind === 'match-play';
  const sweepUnavailable = draft.kind === 'wolf' && (!wolfHighLowSweepSupported || legacyWolfSweep && !sweepChecked(draft));
  return (
    <fieldset disabled={disabled} className="locked-stake-settings">
      <legend>Rules</legend>
      {hasEditableHandicap(draft) && <label>Score basis
        <select value={draft.basis} onChange={(event) => {
          const basis = event.target.value;
          if (basis === 'gross' || basis === 'net') onChange(withBasis(draft, basis));
        }}>
          <option value="gross">Gross</option>
          <option value="net">Net</option>
        </select>
      </label>}
      {hasEditableHandicap(draft) && draft.basis === 'net' && <label>Net handicap rule
        <select value={draft.handicapRule ?? 'legacy'} aria-describedby={ruleHint} disabled={!gameHandicapsSupported}
          onChange={(event) => {
            const rule = event.target.value;
            if (rule === 'full-course-v1' || rule === 'group-low-v1') onChange({ ...draft, handicapRule: rule });
          }}>
          {draft.handicapRule === undefined && <option value="legacy">Saved legacy rule · unchanged</option>}
          <option value="full-course-v1">Full Course Handicap</option>
          <option value="group-low-v1">Strokes off lowest in saved playing group</option>
        </select>
      </label>}
      {hasEditableSweep(draft) && <label><input type="checkbox" checked={sweepChecked(draft)} disabled={sweepUnavailable}
        onChange={(event) => { onChange(withSweep(draft, event.target.checked)); }} /> High/Low Sweep</label>}
      <small id={ruleHint}>
        Changing these recalculates results for holes already played.
        {pressGame && ' A game with a manual press keeps its score basis and handicap rule.'}
      </small>
    </fieldset>
  );
}
