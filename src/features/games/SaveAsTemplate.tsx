import { useId, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { isGameTemplateName, templateGameSettings } from '../../contracts/game-templates';
import type { RoundGameDefinition } from '../../domain/games';
import type { GameTemplateInput, TemplateGameSettings } from '../../domain/game-templates';
import { gameTemplateBlockReason, maximumGameTemplateNameLength } from '../../domain/game-templates';
import type { GameTemplateLibrary } from './template-library';
import type { SavedTemplates } from './use-saved-templates';
import { nextRetryId } from './use-saved-templates';

interface SaveAsTemplateProps {
  /** The game as the form would save it, or null while the form is incomplete. */
  readonly game: RoundGameDefinition | null;
  readonly suggestedName: string;
  readonly library: GameTemplateLibrary;
  readonly saved: SavedTemplates;
  /** Starts expanded, as it does when offered right after a new game is saved. */
  readonly open?: boolean;
  /** Told about each acknowledged save, so a caller can confirm it after this form goes away. */
  readonly onSaved?: (template: { readonly name: string }) => void;
  /** Told when a template write starts and settles, so a caller can keep this form until it does. */
  readonly onBusyChange?: (busy: boolean) => void;
}

type Templatable =
  | { readonly ok: true; readonly settings: TemplateGameSettings }
  | { readonly ok: false; readonly reason: string };

const incomplete = 'Finish this game\'s settings to save them as a template.';

function templatable(game: RoundGameDefinition | null): Templatable {
  if (game === null) return { ok: false, reason: incomplete };
  const blocked = gameTemplateBlockReason(game);
  if (blocked !== null) return { ok: false, reason: blocked };
  const settings = templateGameSettings(game);
  if (settings === null) return { ok: false, reason: incomplete };
  return { ok: true, settings };
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'The template could not be confirmed. Try again.';
}

/**
 * Saves this game's settings to the organizer's account as a template: its rules, stakes and specials, never its
 * golfers, group, sides or order. Saving a template does not save the game.
 */
export function SaveAsTemplate({ game, suggestedName, library, saved, open = false, onSaved, onBusyChange }: SaveAsTemplateProps) {
  const nameId = useId();
  // A game name can be longer than a template name may be, so the suggestion starts within the limit.
  const [name, setName] = useState(suggestedName.slice(0, maximumGameTemplateNameLength).trimEnd());
  const [offered, setOffered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<{ readonly payload: string; readonly id: string } | null>(null);
  const check = templatable(game);
  const trimmed = name.trim();
  const ready = check.ok && isGameTemplateName(trimmed) && saved.state.status === 'ready';

  async function save() {
    if (!check.ok || !ready || busy) return;
    const input: GameTemplateInput = {
      name: trimmed, content: { kind: 'game', game: check.settings }, usableInQuickRounds: offered,
    };
    const next = nextRetryId(attempt, JSON.stringify(input));
    setAttempt(next);
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    setStatus(null);
    try {
      const template = await library.create(input, next.id, new AbortController().signal);
      saved.saved(template);
      setAttempt(null);
      setStatus(`Saved ${template.name} to your templates.`);
      onSaved?.(template);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    // The field sits inside the game form; Enter saves the template, never the game.
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void save();
  }

  return <details className="save-as-template" open={open}>
    <summary>Save as template</summary>
    {!check.ok && <p>{check.reason}</p>}
    {check.ok && <>
      <label htmlFor={nameId}>Template name</label>
      <input id={nameId} value={name} maxLength={maximumGameTemplateNameLength} disabled={busy}
        onChange={(event) => { setName(event.target.value); }} onKeyDown={keyDown} />
      <small>Keeps the rules, stakes and specials. Golfers, groups, sides and order stay with this round.</small>
      <label className="save-as-template-share"><input type="checkbox" checked={offered} disabled={busy}
        onChange={(event) => { setOffered(event.target.checked); }} />Offer in Quick rounds</label>
      <small>Anyone setting up a Quick round can start from it. Only its name and settings are shown.</small>
      <button type="button" disabled={!ready || busy} onClick={() => { void save(); }}>
        {busy ? 'Saving template…' : 'Save template'}
      </button>
    </>}
    {saved.state.status === 'loading' && <p role="status">Loading your templates…</p>}
    {status !== null && <p role="status">{status}</p>}
    {error !== null && <p role="alert">{error}</p>}
  </details>;
}
