import type { MouseEvent } from 'react';
import { scoreEntryText } from '../../contracts/scoring';
import type { HoleScore } from '../../domain/scoring';

// One tap for the usual results. Anything else (eagle, triple, a pickup's number) uses Other or the stepper above.
const quickScoreNames = [
  { offset: -1, name: 'Birdie' },
  { offset: 0, name: 'Par' },
  { offset: 1, name: 'Bogey' },
  { offset: 2, name: 'Double' },
] as const;

export interface QuickScoresProps {
  readonly displayName: string;
  readonly par: number;
  readonly score: HoleScore | null;
  readonly disabled: boolean;
  /** Receives the entry text: the number, or X and the number when the golfer picked up. */
  readonly onPick: (text: string) => void;
  /** Opens the Other score sheet from its button; without it there is no Other button. */
  readonly onOther?: ((opener: HTMLButtonElement) => void) | undefined;
}

/** The number this score shows on the quick buttons, keeping a pickup's reported strokes. */
function shownStrokes(score: HoleScore | null): number | undefined {
  if (score?.kind === 'strokes') return score.strokes;
  if (score?.kind === 'picked-up') return score.reportedStrokes;
  return undefined;
}

/** The score Other stands for: a typed or saved one none of the four buttons shows, such as X7, 8 or DNF. */
function otherShown(score: HoleScore | null, quickValues: readonly number[]): string | null {
  if (score === null || score.kind === 'unplayed') return null;
  const strokes = shownStrokes(score);
  if (strokes !== undefined && quickValues.includes(strokes)) return null;
  return scoreEntryText(score);
}

/**
 * Birdie, Par, Bogey and Double for one golfer, against their personal par. While the golfer is marked as a
 * pickup, a tap keeps the pickup and sets its reported number (X5), so a pickup never turns into a score.
 */
export function QuickScores({ displayName, par, score, disabled, onPick, onOther }: QuickScoresProps) {
  const pickedUp = score?.kind === 'picked-up';
  const prefix = pickedUp ? 'X' : '';
  const unit = pickedUp ? 'pickup' : 'strokes';
  const current = shownStrokes(score);
  const choices = quickScoreNames.map((choice) => ({ ...choice, value: par + choice.offset }))
    .filter((choice) => choice.value > 0);
  const other = otherShown(score, choices.map((choice) => choice.value));
  return <div className="quick-scores" data-other={onOther ? true : undefined}
    aria-label={`Quick scores for ${displayName}`}>{choices.map((choice) =>
    <button type="button" key={choice.name} aria-pressed={current === choice.value}
      aria-label={`${choice.name}: ${prefix}${String(choice.value)} ${unit} for ${displayName}`}
      disabled={disabled} onClick={() => { onPick(`${prefix}${String(choice.value)}`); }}>
      <span className="quick-score-value">{prefix}{choice.value}</span>
      <small>{choice.name}</small>
    </button>)}
    {onOther && <button type="button" className="quick-score-other" aria-pressed={other !== null}
      aria-haspopup="dialog" aria-label={otherLabel(displayName, other)} disabled={disabled}
      onClick={(event: MouseEvent<HTMLButtonElement>) => { onOther(event.currentTarget); }}>
      {other !== null && <span className="quick-score-value">{other}</span>}
      <small>Other</small>
    </button>}
  </div>;
}

function otherLabel(displayName: string, shown: string | null): string {
  if (shown === null) return `Other score for ${displayName}`;
  return `Other score for ${displayName}, now ${shown}`;
}
