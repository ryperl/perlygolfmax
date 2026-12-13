import type { ReactNode } from 'react';
import type { GameTemplate } from './game-templates';

interface GameTemplatePickerProps {
  readonly templates: readonly GameTemplate[];
  readonly onPick: (template: GameTemplate) => void;
  /** The organizer's own templates, shown above the built-in ones. */
  readonly yours?: ReactNode;
}

interface TemplateListProps {
  readonly templates: readonly GameTemplate[];
  readonly onPick: (template: GameTemplate) => void;
  readonly label: string;
}

function TemplateList({ templates, onPick, label }: TemplateListProps) {
  return (
    <ul aria-label={label}>
      {templates.map((template) => <li key={template.id}>
        <button type="button" onClick={() => { onPick(template); }}>
          <span className="game-template-label">{template.label}</span>
          <span className="game-template-detail">{template.detail}</span>
        </button>
      </li>)}
    </ul>
  );
}

/**
 * One-tap starting points for a new game. Picking one fills the form below; nothing is saved yet.
 * Less common templates wait behind "More templates" so the common ones stay on the first screen.
 */
export function GameTemplatePicker({ templates, onPick, yours }: GameTemplatePickerProps) {
  if (templates.length === 0 && yours === undefined) return null;
  const common = templates.filter((template) => template.more !== true);
  const more = templates.filter((template) => template.more === true);
  return (
    <section className="game-templates" aria-label="Start from a template">
      <h3>Start from a template</h3>
      {yours}
      {common.length > 0 && <TemplateList templates={common} onPick={onPick} label="Common templates" />}
      {more.length > 0 && <details className="game-templates-more">
        <summary>More templates · {more.map((template) => template.label).join(', ')}</summary>
        <TemplateList templates={more} onPick={onPick} label="More templates" />
      </details>}
    </section>
  );
}
