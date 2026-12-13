import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CatalogClient } from '../../client/catalog';
import type { PlayerProfile } from '../../domain/catalog';
import { golferAttempt, isExpiredSession, isTooManyRequests, provesNothingCreated, type GolferAttempt }
  from './golfer-create';
import { lineKey, newGolferKey, pasteAdditions, previewPastedGolfers, type MatchedLine, type NewGolferEntry,
  type PasteAdditions, type PastedIndex, type PastedLine, type PastePreview, type SimilarChoice, type SimilarLine }
  from './pasted-golfers';
import { indexText } from './roster-labels';

/** Why a new golfer from the list was not added: refused for sure, or possibly created already. */
interface CreateProblem {
  readonly unconfirmed: boolean;
  readonly message: string;
}

type CreateOutcome = 'created' | 'refused' | 'uncertain' | 'stopped';

type FocusTarget = 'heading' | 'preview' | 'text' | 'trigger';

function newIndexText(golfer: NewGolferEntry): string {
  if (golfer.index === null) return 'NH';
  return `HI ${golfer.index}`;
}

function pastedIndexText(index: PastedIndex): string {
  if (index.kind === 'index') return `HI ${index.value}`;
  if (index.kind === 'no-handicap') return 'NH';
  return '';
}

function matchedNote(line: MatchedLine): string {
  if (line.alreadyInEvent) return 'Already in this event';
  if (!line.differentIndex) return '';
  return `Saved ${indexText(line.player)} kept; pasted ${pastedIndexText(line.differentIndex)}`;
}

function golfersWord(count: number): string {
  if (count === 1) return '1 golfer';
  return `${String(count)} golfers`;
}

function addLabel(count: number, adding: boolean, retrying: boolean): string {
  if (adding) return 'Adding…';
  if (retrying) return 'Try again';
  return `Add ${golfersWord(count)}`;
}

/** How many golfers the Add button acts on: the owed creates on a retry, else the preview's additions. */
function actionCount(additions: PasteAdditions, retryQueue: readonly NewGolferEntry[] | null): number {
  if (retryQueue) return retryQueue.length;
  return additions.savedIds.length + additions.newGolfers.length;
}

/** Only the refusals: notes for unconfirmed creates show with the retry list instead. */
function refusals(problems: ReadonlyMap<string, CreateProblem>): ReadonlyMap<string, CreateProblem> {
  return new Map([...problems].filter(([, problem]) => !problem.unconfirmed));
}

function triggerLabel(unconfirmed: boolean): string {
  if (unconfirmed) return 'Finish pasted list';
  return 'Paste a list';
}

function linesOf<K extends PastedLine['kind']>(preview: PastePreview, kind: K)
  : readonly Extract<PastedLine, { kind: K }>[] {
  return preview.lines.filter((line): line is Extract<PastedLine, { kind: K }> => line.kind === kind);
}

function choiceValue(choice: SimilarChoice | undefined): string {
  if (choice === undefined || choice === 'leave-out') return 'leave-out';
  if (choice === 'new') return 'new';
  return choice.playerId;
}

function choiceFrom(value: string): SimilarChoice {
  if (value === 'leave-out' || value === 'new') return value;
  return { playerId: value };
}

/**
 * "Paste a list" in the Players step: one golfer per line ("Name, HI" or "Name NH"), previewed against the saved
 * golfers before anything is added. Saved golfers join the draft; new golfers are created in the catalog one at a
 * time, each with a request id a retry reuses, then join the draft. The event roster saves with the workspace.
 */
export function PasteGolfers({ client, players, selectedIds, disabled, onAddSaved, onCreated, onBusyChange,
  onSessionExpired }: {
  readonly client: CatalogClient;
  /** The organizer's selectable saved golfers. */
  readonly players: readonly PlayerProfile[];
  readonly selectedIds: readonly string[];
  readonly disabled: boolean;
  readonly onAddSaved: (ids: readonly string[]) => void;
  readonly onCreated: (player: PlayerProfile) => void;
  /** True while creates are waiting, so the workspace holds Save and Refresh. */
  readonly onBusyChange: (busy: boolean) => void;
  readonly onSessionExpired: (failure: Error) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [checkedText, setCheckedText] = useState<string | null>(null);
  const [choices, setChoices] = useState<ReadonlyMap<string, SimilarChoice>>(new Map());
  const [problems, setProblems] = useState<ReadonlyMap<string, CreateProblem>>(new Map());
  const [adding, setAdding] = useState(false);
  /**
   * The creates still owed after an uncertain answer, kept apart from the live preview: once a golfer is created,
   * a pasted name may read as "close to a saved golfer" instead of new, and the retry must still send it.
   */
  const [retryQueue, setRetryQueue] = useState<readonly NewGolferEntry[] | null>(null);
  const [result, setResult] = useState('');
  const attempts = useRef(new Map<string, GolferAttempt>());
  /** Golfers added since the list was pasted, across a first run and its retries, for the closing message. */
  const addedSoFar = useRef(0);
  /** Golfers the catalog refused, by `newGolferKey`, kept across retries until created or the list is edited. */
  const refused = useRef(new Set<string>());
  const pending = useRef<AbortController | null>(null);
  const focusTarget = useRef<FocusTarget | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const hintId = useId();
  // Creates can outlive other roster edits; the latest callbacks add to the draft as it is when each finishes.
  const callbacks = useRef({ onAddSaved, onCreated, onSessionExpired });
  useLayoutEffect(() => { callbacks.current = { onAddSaved, onCreated, onSessionExpired }; });
  useEffect(() => { onBusyChange(adding); }, [adding, onBusyChange]);
  useEffect(() => () => { pending.current?.abort(); }, []);
  useEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === 'heading') heading.current?.focus();
    if (target === 'preview') previewHeading.current?.focus();
    if (target === 'text') textArea.current?.focus();
    if (target === 'trigger') trigger.current?.focus();
  });

  const preview = checkedText === null ? null : previewPastedGolfers(checkedText, players, selectedIds);
  const additions = preview ? pasteAdditions(preview, choices, selectedIds) : { savedIds: [], newGolfers: [] };
  const unconfirmed = retryQueue !== null;
  const additionCount = actionCount(additions, retryQueue);

  function show(target: FocusTarget) {
    focusTarget.current = target;
  }

  function openForm() {
    setOpen(true);
    setResult('');
    show(checkedText === null ? 'heading' : 'preview');
  }

  function check() {
    if (text.trim() === '') return;
    setCheckedText(text);
    setChoices(new Map());
    show('preview');
  }

  function editList() {
    refused.current.clear();
    setCheckedText(null);
    setProblems(new Map());
    show('text');
  }

  /** Clears everything after a full add. Nothing is left to retry. */
  function finish(message: string) {
    attempts.current.clear();
    addedSoFar.current = 0;
    refused.current.clear();
    setOpen(false);
    setText('');
    setCheckedText(null);
    setChoices(new Map());
    setProblems(new Map());
    setRetryQueue(null);
    setResult(message);
    show('trigger');
  }

  /** Cancel. An unconfirmed create keeps the checked list, because the golfer may already exist. */
  function close() {
    if (unconfirmed) {
      setOpen(false);
      show('trigger');
      return;
    }
    finish('');
  }

  function choose(line: SimilarLine, value: string) {
    setChoices((previous) => new Map(previous).set(lineKey(line), choiceFrom(value)));
    // A refused new golfer the organizer no longer wants to create is nothing left to correct.
    if (value === 'new' || !line.golfer) return;
    const key = newGolferKey(line.golfer);
    refused.current.delete(key);
    setProblems((previous) => withoutKey(previous, key));
  }

  async function createGolfer(golfer: NewGolferEntry, signal: AbortSignal): Promise<CreateOutcome> {
    const key = newGolferKey(golfer);
    const earlierTryUncertain = problems.get(key)?.unconfirmed ?? false;
    const attempt = golferAttempt(golfer.name, golfer.index ?? '', attempts.current.get(key));
    attempts.current.set(key, attempt);
    try {
      const player = attempt.initialIndex
        ? await client.createPlayer(attempt.displayName, attempt.requestId, signal, attempt.initialIndex)
        : await client.createPlayer(attempt.displayName, attempt.requestId, signal);
      if (signal.aborted) return 'stopped';
      attempts.current.delete(key);
      refused.current.delete(key);
      callbacks.current.onCreated(player);
      return 'created';
    } catch (failure) {
      if (signal.aborted) return 'stopped';
      if (isExpiredSession(failure)) {
        callbacks.current.onSessionExpired(failure);
        return 'stopped';
      }
      if (provesNothingCreated(failure, attempt, earlierTryUncertain)) {
        attempts.current.delete(key);
        refused.current.add(key);
        const message = "Couldn't add this golfer. Check the name and HI.";
        setProblems((previous) => new Map(previous).set(key, { unconfirmed: false, message }));
        return 'refused';
      }
      setProblems((previous) => new Map(previous).set(key, { unconfirmed: true, message: unconfirmedMessage(failure) }));
      return 'uncertain';
    }
  }

  /**
   * Creates the new golfers in order. An uncertain answer stops the run, since the rest would likely fail too;
   * it and the golfers not yet tried are returned as still owed. A refused golfer is not owed.
   */
  async function createAll(golfers: readonly NewGolferEntry[], signal: AbortSignal) {
    let created = 0;
    for (const [position, golfer] of golfers.entries()) {
      const outcome = await createGolfer(golfer, signal);
      if (outcome === 'stopped') return undefined;
      if (outcome === 'created') {
        created += 1;
        setProblems((previous) => withoutKey(previous, newGolferKey(golfer)));
      }
      if (outcome === 'uncertain') return { created, owed: golfers.slice(position) };
    }
    return { created, owed: [] };
  }

  async function add() {
    if (pending.current || additionCount === 0) return;
    // A retry sends only what the last run still owes; its saved golfers were added already.
    const savedIds = retryQueue ? [] : additions.savedIds;
    const golfers = retryQueue ?? additions.newGolfers;
    if (savedIds.length > 0) callbacks.current.onAddSaved(savedIds);
    const controller = new AbortController();
    pending.current = controller;
    setAdding(true);
    try {
      const outcome = await createAll(golfers, controller.signal);
      if (!outcome) return;
      addedSoFar.current += savedIds.length + outcome.created;
      // The list closes only when nothing is owed and no refusal from this or an earlier run is left to correct.
      if (outcome.owed.length === 0 && refused.current.size === 0) {
        finish(`Added ${golfersWord(addedSoFar.current)}. Save event workspace to keep them in this event.`);
        return;
      }
      setRetryQueue(outcome.owed.length > 0 ? outcome.owed : null);
      show('preview');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setAdding(false);
    }
  }

  return <div className="setup-paste">
    <button ref={trigger} type="button" className="button-tonal" disabled={disabled || open}
      onClick={openForm}>{triggerLabel(unconfirmed)}</button>
    {result && !open && <p role="status" className="setup-paste-result">{result}</p>}
    {unconfirmed && !open && <p role="status">Some golfers from the list may not have been added yet. Open it to
      try again.</p>}
    {open && <section className="setup-paste-form" aria-labelledby={titleId} aria-busy={adding}>
      <h4 ref={heading} id={titleId} tabIndex={-1}>Paste a list</h4>
      {preview === null && <>
        <label>One golfer per line
          <textarea ref={textArea} rows={6} value={text} autoComplete="off" spellCheck={false}
            aria-describedby={hintId} onChange={(event) => { setText(event.target.value); }} /></label>
        <p id={hintId} className="setup-hint">Name and HI, such as “Sam Ortiz, 8.4”, or NH for no handicap.
          A saved golfer needs only a name.</p>
        <div className="setup-new-golfer-actions">
          <button type="button" className="button-primary" disabled={text.trim() === ''} onClick={check}>
            Check list</button>
          <button type="button" className="button-ghost" onClick={close}>Cancel</button>
        </div>
      </>}
      {preview !== null && <>
        <h5 ref={previewHeading} tabIndex={-1} className="setup-paste-title">Check the list</h5>
        {retryQueue && <RetryQueueList golfers={retryQueue} problems={problems} />}
        <PastePreviewLists preview={preview} choices={choices} problems={refusals(problems)}
          disabled={adding || unconfirmed} onChoose={choose} />
        {additions.newGolfers.length > 0 && <p className="setup-hint">
          New golfers are saved to your golfers when you add them. The event roster saves with Save event
          workspace.</p>}
        {problems.size > 0 && <p role="alert">Not every golfer was added. Check the notes above, then try again
          {unconfirmed ? '; the names and HIs stay as sent.' : ' or edit the list.'}</p>}
        <div className="setup-new-golfer-actions">
          <button type="button" className="button-primary" disabled={adding || additionCount === 0}
            onClick={() => { void add(); }}>{addLabel(additionCount, adding, unconfirmed)}</button>
          <button type="button" className="button-ghost" disabled={adding || unconfirmed} onClick={editList}>
            Edit list</button>
          <button type="button" className="button-ghost" disabled={adding} onClick={close}>Cancel</button>
        </div>
      </>}
    </section>}
  </div>;
}

function withoutKey<V>(map: ReadonlyMap<string, V>, key: string): ReadonlyMap<string, V> {
  if (!map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}

function unconfirmedMessage(failure: unknown): string {
  if (isTooManyRequests(failure)) return 'Too many requests. Wait a moment, then try again.';
  return 'May not have been created. Try again to confirm.';
}

/** The preview's four groups: saved golfers, new golfers, names to decide, and lines left out with reasons. */
function PastePreviewLists({ preview, choices, problems, disabled, onChoose }: {
  readonly preview: PastePreview;
  readonly choices: ReadonlyMap<string, SimilarChoice>;
  readonly problems: ReadonlyMap<string, CreateProblem>;
  readonly disabled: boolean;
  readonly onChoose: (line: SimilarLine, value: string) => void;
}) {
  const matched = linesOf(preview, 'matched');
  const added = linesOf(preview, 'new');
  const similar = linesOf(preview, 'similar');
  const leftOut = linesOf(preview, 'problem');
  return <div className="setup-paste-preview">
    {matched.length > 0 && <section aria-label="Saved golfers">
      <h6 className="setup-roster-heading">Saved golfers · {matched.length}</h6>
      <ul className="setup-paste-list">{matched.map((line) => <li key={lineKey(line)}>
        <span className="setup-paste-name">{line.player.displayName}</span>
        <small>{indexText(line.player)}</small>
        {matchedNote(line) && <small className="setup-paste-note">{matchedNote(line)}</small>}
      </li>)}</ul>
    </section>}
    {added.length > 0 && <section aria-label="New golfers">
      <h6 className="setup-roster-heading">New golfers · {added.length}</h6>
      <ul className="setup-paste-list">{added.map((line) => <li key={lineKey(line)}>
        <span className="setup-paste-name">{line.golfer.name}</span>
        <small>{newIndexText(line.golfer)}</small>
        <CreateNote problem={problems.get(newGolferKey(line.golfer))} />
      </li>)}</ul>
    </section>}
    {similar.length > 0 && <section aria-label="Close to a saved golfer">
      <h6 className="setup-roster-heading">Close to a saved golfer · {similar.length}</h6>
      {similar.map((line) => <SimilarChoiceField key={lineKey(line)} line={line} choice={choices.get(lineKey(line))}
        problem={line.golfer ? problems.get(newGolferKey(line.golfer)) : undefined} disabled={disabled}
        onChoose={onChoose} />)}
    </section>}
    {leftOut.length > 0 && <section aria-label="Not added">
      <h6 className="setup-roster-heading">Not added · {leftOut.length}</h6>
      <ul className="setup-paste-list">{leftOut.map((line) => <li key={lineKey(line)}>
        <span className="setup-paste-name">Line {line.line}: {line.text}</span>
        <small className="setup-paste-note" data-problem="true">{line.reason}</small>
      </li>)}</ul>
    </section>}
    {preview.linesNotRead > 0 && <p className="setup-paste-note" data-problem="true">
      {preview.linesNotRead} more {preview.linesNotRead === 1 ? 'line was' : 'lines were'} not read. Paste them after
      adding these.</p>}
    {preview.lines.length === 0 && <p>No golfers in the list.</p>}
  </div>;
}

/** The golfers a retry will send, with their request ids kept, whatever the preview now reads them as. */
function RetryQueueList({ golfers, problems }: {
  readonly golfers: readonly NewGolferEntry[];
  readonly problems: ReadonlyMap<string, CreateProblem>;
}) {
  return <section aria-label="Not confirmed yet" className="setup-paste-preview">
    <h6 className="setup-roster-heading">Not confirmed yet · {golfers.length}</h6>
    <ul className="setup-paste-list">{golfers.map((golfer) => <li key={newGolferKey(golfer)}>
      <span className="setup-paste-name">{golfer.name}</span>
      <small>{newIndexText(golfer)}</small>
      <CreateNote problem={problems.get(newGolferKey(golfer))} />
    </li>)}</ul>
  </section>;
}

function CreateNote({ problem }: { readonly problem: CreateProblem | undefined }) {
  if (!problem) return null;
  return <small className="setup-paste-note" data-problem="true">{problem.message}</small>;
}

function SimilarChoiceField({ line, choice, problem, disabled, onChoose }: {
  readonly line: SimilarLine;
  readonly choice: SimilarChoice | undefined;
  readonly problem: CreateProblem | undefined;
  readonly disabled: boolean;
  readonly onChoose: (line: SimilarLine, value: string) => void;
}) {
  const name = useId();
  const value = choiceValue(choice);
  return <fieldset className="setup-paste-choice" disabled={disabled}>
    <legend>Line {line.line}: {line.name}</legend>
    {line.candidates.map((player) => <label key={player.id} className="setup-check">
      <input type="radio" name={name} value={player.id} checked={value === player.id}
        onChange={() => { onChoose(line, player.id); }} />
      Use saved {player.displayName} ({indexText(player)})</label>)}
    {line.golfer && <label className="setup-check">
      <input type="radio" name={name} value="new" checked={value === 'new'}
        onChange={() => { onChoose(line, 'new'); }} />
      New golfer {line.golfer.name} ({newIndexText(line.golfer)})</label>}
    <label className="setup-check">
      <input type="radio" name={name} value="leave-out" checked={value === 'leave-out'}
        onChange={() => { onChoose(line, 'leave-out'); }} />
      Leave out</label>
    {!line.golfer && <small className="setup-paste-note">Add an HI or NH to the line to make a new golfer.</small>}
    <CreateNote problem={problem} />
  </fieldset>;
}
