import type { HoleScore } from '../../domain/scoring';

// One tap for the usual results. Anything else (eagle, triple, a pickup's number) uses the stepper above.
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
}

/** The number this score shows on the quick buttons, keeping a pickup's reported strokes. */
function shownStrokes(score: HoleScore | null): number | undefined {
  if (score?.kind === 'strokes') return score.strokes;
  if (score?.kind === 'picked-up') return score.reportedStrokes;
  return undefined;
}

/**
 * Birdie, Par, Bogey and Double for one golfer, against their personal par. While the golfer is marked as a
 * pickup, a tap keeps the pickup and sets its reported number (X5), so a pickup never turns into a score.
 */
export function QuickScores({ displayName, par, score, disabled, onPick }: QuickScoresProps) {
  const pickedUp = score?.kind === 'picked-up';
  const prefix = pickedUp ? 'X' : '';
  const unit = pickedUp ? 'pickup' : 'strokes';
  const current = shownStrokes(score);
  const choices = quickScoreNames.map((choice) => ({ ...choice, value: par + choice.offset }))
    .filter((choice) => choice.value > 0);
  return <div className="quick-scores" aria-label={`Quick scores for ${displayName}`}>{choices.map((choice) =>
    <button type="button" key={choice.name} aria-pressed={current === choice.value}
      aria-label={`${choice.name}: ${prefix}${String(choice.value)} ${unit} for ${displayName}`}
      disabled={disabled} onClick={() => { onPick(`${prefix}${String(choice.value)}`); }}>
      <span className="quick-score-value">{prefix}{choice.value}</span>
      <small>{choice.name}</small>
    </button>)}</div>;
}
