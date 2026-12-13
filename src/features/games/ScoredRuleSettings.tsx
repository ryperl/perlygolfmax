import type { GameDraft } from './game-draft';
import type { BasisContext } from './handicap-basis';
import { HandicapBasisChoice } from './HandicapBasisChoice';
import { hasEditableHandicap, hasEditableSweep, hasScoredRuleSettings, sweepChecked, withSweep } from './scored-rule-fields';

interface ScoredRuleSettingsProps {
  readonly draft: GameDraft;
  readonly disabled: boolean;
  readonly gameHandicapsSupported: boolean;
  readonly wolfHighLowSweepSupported: boolean;
  /** A linked Dots game still uses the legacy automatic Sweep, so Wolf's own High/Low Sweep stays off. */
  readonly legacyWolfSweep: boolean;
  readonly onChange: (draft: GameDraft) => void;
}

/**
 * After the first saved score, the golfers, sides and order of a money game are locked, but its score
 * basis, net handicap rule and High/Low Sweep can still change. Results for holes already played are
 * recalculated with the new rules.
 */
/**
 * These rules stay open after scoring, so the shared basis choice treats setup as unlocked here: every
 * basis and rule is reachable, as with the old selects, and only an API without explicit rules locks the rule.
 */
function scoredRuleContext(gameHandicapsSupported: boolean): BasisContext {
  return { gameHandicapsSupported, setupLocked: false, scoredSettingsSupported: true };
}

export function ScoredRuleSettings({ draft, disabled, gameHandicapsSupported, wolfHighLowSweepSupported, legacyWolfSweep,
  onChange }: ScoredRuleSettingsProps) {
  if (!hasScoredRuleSettings(draft)) return null;
  const pressGame = draft.kind === 'nassau' || draft.kind === 'match-play';
  const sweepUnavailable = draft.kind === 'wolf' && (!wolfHighLowSweepSupported || legacyWolfSweep && !sweepChecked(draft));
  return (
    <fieldset disabled={disabled} className="locked-stake-settings">
      <legend>Rules</legend>
      {hasEditableHandicap(draft) && <HandicapBasisChoice draft={draft} context={scoredRuleContext(gameHandicapsSupported)}
        label="Score basis" onChange={onChange} />}
      {hasEditableSweep(draft) && <label><input type="checkbox" checked={sweepChecked(draft)} disabled={sweepUnavailable}
        onChange={(event) => { onChange(withSweep(draft, event.target.checked)); }} /> High/Low Sweep</label>}
      <small>
        Changing these recalculates results for holes already played.
        {pressGame && ' A game with a manual press keeps its score basis and handicap rule.'}
      </small>
    </fieldset>
  );
}
