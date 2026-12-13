import type { EventSetupInput } from '../../domain/setup';
import { setupStepSummary, setupSteps, type SetupStep } from './setup-steps';

/**
 * The progress row at the top of event setup. Any step can be opened at any time: the steps share one draft and one
 * save, so this only changes which part of the form is shown.
 */
export function SetupSteps({ current, draft, onSelect }: {
  readonly current: SetupStep;
  readonly draft: EventSetupInput;
  readonly onSelect: (step: SetupStep) => void;
}) {
  return <nav className="setup-steps" aria-label="Setup steps">
    <ol>
      {setupSteps.map((choice, index) => {
        const active = choice.step === current;
        return <li key={choice.step}>
          <button type="button" aria-current={active ? 'step' : undefined} onClick={() => { onSelect(choice.step); }}>
            <span className="setup-step-bar" aria-hidden="true" />
            <span className="setup-step-name">{index + 1}. {choice.label}</span>
            <span className="setup-step-summary">{setupStepSummary(choice.step, draft)}</span>
          </button>
        </li>;
      })}
    </ol>
  </nav>;
}
