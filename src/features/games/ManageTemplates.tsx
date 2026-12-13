import { useId, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { isGameTemplateName } from '../../contracts/game-templates';
import { EventChangedError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import type { SavedGameTemplate } from '../../domain/game-templates';
import { maximumGameTemplateNameLength } from '../../domain/game-templates';
import type { GameTemplateLibrary } from './template-library';
import type { SavedTemplates } from './use-saved-templates';
import { nextRetryId } from './use-saved-templates';

/**
 * One change being made. It keeps the template revision it started from, so a change acknowledged elsewhere
 * meanwhile is reported as a conflict, never silently overwritten. Only an explicit refresh replaces that
 * revision, once, with the one the refresh read.
 */
type Edit =
  | { readonly kind: 'rename'; readonly template: SavedGameTemplate; readonly name: string }
  | { readonly kind: 'delete'; readonly template: SavedGameTemplate };

interface WriteState {
  readonly busy: boolean;
  readonly error: string | null;
  readonly status: string | null;
  readonly attempt: { readonly payload: string; readonly id: string } | null;
  /** The template changed on another device or tab, so the list here is out of date. */
  readonly stale: boolean;
}

const idle: WriteState = { busy: false, error: null, status: null, attempt: null, stale: false };
const changedElsewhere = 'This template was changed or deleted on another device or tab. '
  + 'Refresh your templates, then try again.';
const notFoundStatus = 404;

/** A stale revision (409) or a template deleted elsewhere (404): only a refresh can help. */
function changedElsewhereError(error: unknown): boolean {
  if (error instanceof EventChangedError) return true;
  return error instanceof PrivateRequestError && error.status === notFoundStatus;
}

/** The write's failure as form state; a stale list offers a refresh instead of a retry that can't succeed. */
function failed(error: unknown, attempt: WriteState['attempt']): WriteState {
  if (changedElsewhereError(error)) return { ...idle, error: changedElsewhere, stale: true };
  return { busy: false, error: messageOf(error), status: null, attempt, stale: false };
}

/** Quick rounds offer whole games only, so a specials list is never shown there even when marked. */
function offeredInQuickRounds(template: SavedGameTemplate): boolean {
  return template.usableInQuickRounds && template.content.kind === 'game';
}

function sharingStatus(template: SavedGameTemplate): string {
  if (template.usableInQuickRounds) return `${template.name} is offered in Quick rounds.`;
  return `${template.name} is no longer offered in Quick rounds.`;
}

/** The change being made, moved onto the refreshed revision; it ends if the template is gone. */
function refreshedEdit(current: Edit | null, id: string, fresh: SavedGameTemplate | undefined): Edit | null {
  if (current?.template.id !== id) return current;
  if (fresh === undefined) return null;
  return { ...current, template: fresh };
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'The change could not be confirmed. Try again.';
}

function RenameRow({ edit, busy, onName, onSave, onCancel }: {
  readonly edit: Extract<Edit, { kind: 'rename' }>;
  readonly busy: boolean;
  readonly onName: (name: string) => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
}) {
  const id = useId();
  const valid = isGameTemplateName(edit.name.trim());
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    // The row sits inside the game form; Enter renames instead of saving the game.
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (valid && !busy) onSave();
  }
  return <div className="template-rename">
    <label htmlFor={id}>New name for {edit.template.name}</label>
    <input id={id} value={edit.name} maxLength={maximumGameTemplateNameLength} disabled={busy}
      onChange={(event) => { onName(event.target.value); }} onKeyDown={keyDown} />
    <div className="template-row-actions">
      <button type="button" disabled={busy || !valid} onClick={onSave}>Save name</button>
      <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </div>;
}

function DeleteRow({ template, busy, onDelete, onCancel }: {
  readonly template: SavedGameTemplate;
  readonly busy: boolean;
  readonly onDelete: () => void;
  readonly onCancel: () => void;
}) {
  return <div className="template-delete" role="group" aria-label={`Delete ${template.name}`}>
    <p>Delete {template.name}? Games already set up from it don't change.</p>
    <div className="template-row-actions">
      <button type="button" disabled={busy} onClick={onDelete}>Delete template</button>
      <button type="button" disabled={busy} onClick={onCancel}>Keep it</button>
    </div>
  </div>;
}

/** Rename and delete for the organizer's saved templates, one change at a time. */
export function ManageTemplates({ saved, library }: {
  readonly saved: SavedTemplates;
  readonly library: GameTemplateLibrary;
}) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [write, setWrite] = useState<WriteState>(idle);
  if (saved.state.status !== 'ready' || saved.state.templates.length === 0) return null;
  const templates = [...saved.state.templates].sort((left, right) => left.name.localeCompare(right.name));

  function start(next: Edit) {
    setEdit(next);
    setWrite(idle);
  }

  /**
   * Reads the list again for every open form (one shared read), then moves the change being made onto the
   * revision that read returned, keeping a rename's typed text. A template deleted elsewhere ends the change.
   */
  async function refresh() {
    setWrite(idle);
    library.refresh();
    if (edit === null) return;
    const id = edit.template.id;
    try {
      const fresh = (await library.load(new AbortController().signal)).find((entry) => entry.id === id);
      setEdit((current) => refreshedEdit(current, id, fresh));
    } catch (error) {
      setWrite({ ...idle, error: messageOf(error) });
    }
  }

  async function rename(current: Extract<Edit, { kind: 'rename' }>) {
    const name = current.name.trim();
    const { template } = current;
    const { content, usableInQuickRounds } = template;
    const input = { name, content, usableInQuickRounds };
    const attempt = nextRetryId(write.attempt, `rename:${template.id}:${template.etag}:${name}`);
    setWrite({ ...idle, busy: true, attempt });
    try {
      const renamed = await library.replace(template, input, attempt.id, new AbortController().signal);
      saved.saved(renamed);
      setEdit(null);
      setWrite({ ...idle, status: `Renamed to ${renamed.name}.` });
    } catch (error) {
      setWrite(failed(error, attempt));
    }
  }

  async function remove(template: SavedGameTemplate) {
    const attempt = nextRetryId(write.attempt, `delete:${template.id}:${template.etag}`);
    setWrite({ ...idle, busy: true, attempt });
    try {
      await library.remove(template, attempt.id, new AbortController().signal);
      saved.removed(template.id);
      setEdit(null);
      setWrite({ ...idle, status: `Deleted ${template.name}.` });
    } catch (error) {
      setWrite(failed(error, attempt));
    }
  }

  /** Offers a template in Quick rounds, or stops offering it; the template itself is unchanged. */
  async function setSharing(template: SavedGameTemplate, usableInQuickRounds: boolean) {
    const input = { name: template.name, content: template.content, usableInQuickRounds };
    const attempt = nextRetryId(write.attempt, `share:${template.id}:${template.etag}:${String(usableInQuickRounds)}`);
    setWrite({ ...idle, busy: true, attempt });
    try {
      const changed = await library.replace(template, input, attempt.id, new AbortController().signal);
      saved.saved(changed);
      setWrite({ ...idle, status: sharingStatus(changed) });
    } catch (error) {
      setWrite(failed(error, attempt));
    }
  }

  function cancel() {
    setEdit(null);
    setWrite(idle);
  }

  function row(template: SavedGameTemplate) {
    const editing = edit?.template.id === template.id ? edit : null;
    if (editing?.kind === 'rename') {
      return <RenameRow edit={editing} busy={write.busy}
        onName={(name) => { setEdit({ ...editing, name }); }}
        onSave={() => { void rename(editing); }} onCancel={cancel} />;
    }
    if (editing?.kind === 'delete') {
      return <DeleteRow template={template} busy={write.busy}
        onDelete={() => { void remove(editing.template); }} onCancel={cancel} />;
    }
    return <div className="template-row">
      <span className="template-row-name">{template.name}</span>
      {offeredInQuickRounds(template) && <small className="template-row-shared">Offered in Quick rounds</small>}
      <div className="template-row-actions">
        <button type="button" disabled={write.busy} aria-label={`Rename ${template.name}`}
          onClick={() => { start({ kind: 'rename', template, name: template.name }); }}>Rename</button>
        <button type="button" disabled={write.busy} aria-label={`Delete ${template.name}`}
          onClick={() => { start({ kind: 'delete', template }); }}>Delete</button>
        {/* Quick rounds offer whole-game templates only, so a specials list has nothing to share. */}
        {template.content.kind === 'game' && <button type="button" disabled={write.busy}
          aria-pressed={template.usableInQuickRounds} aria-label={`Offer ${template.name} in Quick rounds`}
          onClick={() => { void setSharing(template, !template.usableInQuickRounds); }}>Quick rounds</button>}
      </div>
    </div>;
  }

  return <details className="manage-templates">
    <summary>Manage your templates</summary>
    <ul aria-label="Your saved templates">
      {templates.map((template) => <li key={template.id}>{row(template)}</li>)}
    </ul>
    {write.busy && <p role="status">Saving…</p>}
    {write.status !== null && <p role="status">{write.status}</p>}
    {write.error !== null && <p role="alert">{write.error}</p>}
    {write.stale && <button type="button" onClick={() => { void refresh(); }}>Refresh templates</button>}
  </details>;
}
