import { useId, useState } from 'react';
import { templateGameSettings } from '../../contracts/game-templates';
import { sameJsonValue } from '../../contracts/round-context';
import type { RoundGameDefinition } from '../../domain/games';
import { gameTemplateBlockReason } from '../../domain/game-templates';
import { SaveAsTemplate } from './SaveAsTemplate';
import type { GameTemplateLibrary } from './template-library';
import { useSavedTemplates } from './use-saved-templates';
import { TemplatesLoadError } from './YourTemplates';

interface SaveTemplatePromptProps {
  /** The new game just saved to the round. */
  readonly game: RoundGameDefinition;
  readonly library: GameTemplateLibrary;
  readonly onClose: () => void;
  /** Told while a template write is pending, so the panel keeps this card until the write settles. */
  readonly onBusyChange: (busy: boolean) => void;
}

/**
 * Right after a new game is saved, offers to keep its setup as a template, open and named after the game, so
 * the next round starts from it in one tap. Nothing is offered when a saved template already holds exactly
 * these settings, or when this kind of game cannot be a template.
 */
export function SaveTemplatePrompt({ game, library, onClose, onBusyChange }: SaveTemplatePromptProps) {
  const saved = useSavedTemplates(library);
  const titleId = useId();
  // Once saved here, the new template matches this game; keep the card to confirm it rather than vanish.
  const [savedName, setSavedName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyChange = (value: boolean) => { setBusy(value); onBusyChange(value); };
  if (savedName !== null) return <section className="save-template-prompt" aria-labelledby={titleId}>
    <h3 id={titleId}>Template saved</h3>
    <p role="status">Saved {savedName} to your templates. Start your next round from it under Your templates.</p>
    <button type="button" onClick={onClose}>Done</button>
  </section>;
  const settings = templateGameSettings(game);
  if (settings === null || gameTemplateBlockReason(game) !== null) return null;
  const known = saved.state.status === 'ready' && saved.state.templates.some((template) =>
    template.content.kind === 'game' && sameJsonValue(template.content.game, settings));
  if (known) return null;
  return <section className="save-template-prompt" aria-labelledby={titleId}>
    <h3 id={titleId}>Save this setup as a template?</h3>
    <p>Next time, start from it in one tap under Your templates. Golfers and groups stay with this round.</p>
    <SaveAsTemplate game={game} suggestedName={game.name} library={library} saved={saved} open
      onSaved={(template) => { setSavedName(template.name); }} onBusyChange={busyChange} />
    {saved.state.status === 'error' && <TemplatesLoadError message={saved.state.message} retry={saved.retry} />}
    {/* Closing mid-save would lose the confirmation and the retry identity, so wait for the write to settle. */}
    <button type="button" disabled={busy} onClick={onClose}>Not now</button>
  </section>;
}
