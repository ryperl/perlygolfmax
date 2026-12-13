import './setup-steps.css';

/** One entry in a setup progress row: its name and the short progress note under it. */
export interface SetupStepItem<Step extends string> {
  readonly step: Step;
  readonly label: string;
  readonly summary: string;
  readonly disabled?: boolean | undefined;
}

/**
 * The progress row at the top of event and Quick round setup. In event setup any step can be opened at any time:
 * the steps share one draft and one save, so this only changes which part of the form is shown.
 */
export function SetupSteps<Step extends string>({ steps, current, onSelect }: {
  readonly steps: readonly SetupStepItem<Step>[];
  readonly current: Step;
  readonly onSelect: (step: Step) => void;
}) {
  return <nav className="setup-steps" aria-label="Setup steps">
    <ol>
      {steps.map((choice, index) => {
        const active = choice.step === current;
        return <li key={choice.step}>
          <button type="button" aria-current={active ? 'step' : undefined} disabled={choice.disabled === true}
            onClick={() => { onSelect(choice.step); }}>
            <span className="setup-step-bar" aria-hidden="true" />
            <span className="setup-step-name">{index + 1}. {choice.label}</span>
            <span className="setup-step-summary">{choice.summary}</span>
          </button>
        </li>;
      })}
    </ol>
  </nav>;
}
