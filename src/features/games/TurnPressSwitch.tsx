import { useId } from 'react';
import type { GameDraft } from './game-draft';
import { setTurnPress } from './game-draft';

/**
 * The Nassau "Press the back at the turn" setting: off by default, and only offered when the API advertises the
 * turn press. It sits inside the game form, so it locks with the rest of setup once scoring starts.
 */
export function TurnPressSwitch({ draft, supported, onChange }: {
  readonly draft: GameDraft;
  readonly supported: boolean;
  readonly onChange: (draft: GameDraft) => void;
}) {
  const hintId = useId();
  const on = draft.turnPress !== undefined;
  return <label className="game-switch">
    <span>
      <b>Press the back at the turn</b>
      <small id={hintId}>{turnPressHint(supported)}</small>
    </span>
    <input type="checkbox" role="switch" checked={on} disabled={!supported} aria-describedby={hintId}
      onChange={(event) => { onChange(setTurnPress(draft, event.target.checked)); }} />
  </label>;
}

function turnPressHint(supported: boolean): string {
  if (!supported) return 'Temporarily unavailable in this app version.';
  return 'The side 1 down after the first nine may double the second nine and its presses. '
    + 'Nines follow each group\'s starting hole.';
}
