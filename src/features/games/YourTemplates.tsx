import type { SavedGameSettingsTemplate } from './saved-game-templates';
import { isGameSettingsTemplate, savedTemplateDetail } from './saved-game-templates';
import type { SavedTemplates } from './use-saved-templates';

interface YourTemplatesProps {
  readonly saved: SavedTemplates;
  /** Whether a template's game can be set up in this round (same rules as the built-in templates). */
  readonly available: (template: SavedGameSettingsTemplate) => boolean;
  readonly onPick: (template: SavedGameSettingsTemplate) => void;
}

function TemplateButton({ template, available, onPick }: {
  readonly template: SavedGameSettingsTemplate;
  readonly available: boolean;
  readonly onPick: (template: SavedGameSettingsTemplate) => void;
}) {
  const detail = available ? savedTemplateDetail(template.content.game) : 'Not offered in this round';
  return <button type="button" disabled={!available} onClick={() => { onPick(template); }}>
    <span className="game-template-label">{template.name}</span>
    <span className="game-template-detail">{detail}</span>
  </button>;
}

/** A failed template list read, with its retry; built-in templates keep working meanwhile. */
export function TemplatesLoadError({ message, retry }: { readonly message: string; readonly retry: () => void }) {
  return <div className="game-templates-error">
    <p role="alert">{message}</p>
    <button type="button" onClick={retry}>Retry loading templates</button>
  </div>;
}

/**
 * The organizer's own game templates, listed above the built-in ones. Picking one fills the form below, as a
 * built-in template does; nothing is saved and nothing stays linked to the template.
 */
export function YourTemplates({ saved, available, onPick }: YourTemplatesProps) {
  const { state } = saved;
  if (state.status === 'unavailable') return null;
  if (state.status === 'loading') return <p role="status">Loading your templates…</p>;
  if (state.status === 'error') return <TemplatesLoadError message={state.message} retry={saved.retry} />;
  const games = state.templates.filter(isGameSettingsTemplate);
  if (games.length === 0) return null;
  const sorted = [...games].sort((left, right) => left.name.localeCompare(right.name));
  return <div className="game-templates-yours">
    <h4>Your templates</h4>
    <ul aria-label="Your templates">
      {sorted.map((template) => <li key={template.id}>
        <TemplateButton template={template} available={available(template)} onPick={onPick} />
      </li>)}
    </ul>
    <h4>Built-in</h4>
  </div>;
}
