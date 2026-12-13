import type { GameTemplate } from './game-templates';

interface GameTemplatePickerProps {
  readonly templates: readonly GameTemplate[];
  readonly onPick: (template: GameTemplate) => void;
}

/** One-tap starting points for a new game. Picking one fills the form below; nothing is saved yet. */
export function GameTemplatePicker({ templates, onPick }: GameTemplatePickerProps) {
  if (templates.length === 0) return null;
  return (
    <section className="game-templates" aria-label="Start from a template">
      <h3>Start from a template</h3>
      <ul>
        {templates.map((template) => <li key={template.id}>
          <button type="button" onClick={() => { onPick(template); }}>
            <span className="game-template-label">{template.label}</span>
            <span className="game-template-detail">{template.detail}</span>
          </button>
        </li>)}
      </ul>
    </section>
  );
}
