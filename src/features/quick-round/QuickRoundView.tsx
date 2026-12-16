import { useEffect, useRef, useState } from 'react';
import type { QuickCourseVersion, QuickHandicapFixInput, QuickPlayer } from '../../domain/quick-round';
import { PublicPlayerForm } from './PublicPlayerForm';
import { QuickHandicapFix } from './QuickHandicapFix';
import type { FixableGolfer } from './QuickHandicapFix';
import type { QuickRoundClient } from '../../client/quick-round';
import type { EventRosterPlayer, EventSetupInput, EventWorkspace } from '../../domain/setup';
import type { RoundScores } from '../../domain/scoring';
import type { ScoresClient } from '../../client/scoring';
import type { DotPresetStore } from '../../client/dot-presets';
import { EventChangedError } from '../../client/events';
import { ArchivedPlayersError, InactiveCourseError } from '../../client/private-request';
import { RoundGamesPanel, canManageRoundGames } from '../games';
import type { LoadTemplates } from '../games';
import type { QuickRoundGameTemplate } from '../../domain/game-templates';
import { inputFrom, sameSetupInput, setupProblems, SetupSteps } from '../setup';
import { RoundAccent } from '../round-theme';
import { QuickSetupFields, type QuickSetupPart } from './QuickSetupFields';
import { quickStepSummary, quickSteps, type QuickStep } from './quick-steps';
import { useQuickDirectory } from './use-quick-directory';
import './quick-round.css';
import { QuickRoundArchive } from './QuickRoundArchive';
import { roundTee } from '../../domain/round-tee';
import { addGolferToDraft } from './quick-draft';
import { CopyFromQuickRound } from './CopyFromQuickRound';
import { copyQuickRound, quickRoundCopyMessage, type QuickRoundRoster, type QuickRoundSource } from './recent-quick-rounds';
import { LoadingGolfer } from '../loading';

interface SaveAttempt {
  readonly input: EventSetupInput;
  readonly etag?: string;
  readonly requestId: string;
  readonly next: 'games' | 'scores';
}

function failureMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : 'Request failed. Your draft is retained; try again when connected.';
}

/** The loaded directory with this visit's HI fixes applied, so an unstarted round shows the fixed HI at once. */
function withFixedIndexes(players: readonly QuickPlayer[], fixed: ReadonlyMap<string, string>): readonly QuickPlayer[] {
  if (fixed.size === 0) return players;
  return players.map((player) => {
    const value = fixed.get(player.id);
    if (value === undefined) return player;
    return { ...player, handicapIndexValue: value };
  });
}

/** The saved round's golfers with the HI it uses now: captured once scoring started, else the saved HI. */
function fixableGolfers(workspace: EventWorkspace | undefined): readonly FixableGolfer[] {
  const round = workspace?.rounds[0];
  if (!round) return [];
  return round.players.map((player) => ({
    id: player.playerId, displayName: player.displayName, handicapIndexValue: player.handicapIndexValue ?? null,
  }));
}

function requireQuick(workspace: EventWorkspace, eventId: string): EventWorkspace {
  if (workspace.quickRound !== true || workspace.event.id !== eventId || workspace.event.status !== 'active'
    || workspace.rounds.length !== 1) throw new Error('This is not an editable public Quick round.');
  return workspace;
}

function requireQuickScores(round: RoundScores, eventId: string, roundId: string): RoundScores {
  if (round.eventId !== eventId || round.roundId !== roundId || round.eventStatus !== 'active'
    || !canManageRoundGames(round) || round.permissions?.role !== 'public' || round.quickRound !== true) {
    throw new Error('Quick round games are temporarily unavailable in this app version.');
  }
  return round;
}

/** Saved roster golfers the loaded directory does not list, such as archived players. */
function rosterOnlyPlayers(roster: readonly EventRosterPlayer[], listed: readonly QuickPlayer[]): readonly QuickPlayer[] {
  const listedIds = new Set(listed.map((player) => player.id));
  return roster.filter((entry) => !listedIds.has(entry.playerId)).map((entry) => ({
    id: entry.playerId, displayName: entry.displayName, handicapIndexValue: entry.handicapIndexValue ?? null,
  }));
}

export function QuickRoundView({ client, scores, eventId: existingId, presetStore, openGames, recentRounds,
  sharedTemplates }: {
  readonly client: QuickRoundClient;
  readonly scores: ScoresClient;
  readonly eventId?: string | undefined;
  readonly presetStore?: DotPresetStore | undefined;
  /** Reads the templates organizers share with Quick rounds; the Games step offers them when the round does. */
  readonly sharedTemplates?: LoadTemplates<QuickRoundGameTemplate> | undefined;
  /** Open on the Games step once the saved round loads, as the scoring page's Edit games link asks. */
  readonly openGames?: boolean | undefined;
  /** Offers "Copy from a recent round" on the Players step; nothing is read until it is opened. */
  readonly recentRounds?: QuickRoundSource | undefined;
}) {
  const [eventId, setEventId] = useState(() => existingId ?? crypto.randomUUID());
  const [draft, setDraft] = useState<EventSetupInput>(() => ({
    name: '', location: '', playerIds: [], allowPerGolferTees: false,
    rounds: [{ id: crypto.randomUUID(), name: '', courseId: '', courseVersionId: '', teeProfileId: 0, groups: [] }],
  }));
  const [workspace, setWorkspace] = useState<EventWorkspace>();
  const [createdPlayers, setCreatedPlayers] = useState<readonly QuickPlayer[]>([]);
  const [playerFormOpen, setPlayerFormOpen] = useState(false);
  // A Fix HI form is open, perhaps holding an unconfirmed fix; other setup actions wait for it.
  const [fixOpen, setFixOpen] = useState(false);
  const [loading, setLoading] = useState(Boolean(existingId));
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  const [attempt, setAttempt] = useState<SaveAttempt>();
  // The attempt is recorded before its request goes out, so "Retry" waits until that request has ended.
  const [saving, setSaving] = useState(false);
  const [review, setReview] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [setupRefreshError, setSetupRefreshError] = useState('');
  const [full, setFull] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false);
  // A reopened round already has its course, so it opens on its golfers.
  const [step, setStep] = useState<QuickSetupPart>(existingId ? 'players' : 'course');
  // Next and the step row hide the section the focus was in, so focus moves to the newly shown step.
  const focusStep = useRef(false);
  const [nextAction, setNextAction] = useState<'games' | 'scores' | undefined>(openGames === true ? 'games' : undefined);
  const [gameDirty, setGameDirty] = useState(false);
  // A recent round's golfers are being read; saving waits so the copy can't land after the save.
  const [copyBusy, setCopyBusy] = useState(false);
  // HIs fixed in this visit, shown in the loaded directory until its next read includes them.
  const [fixedIndexes, setFixedIndexes] = useState<ReadonlyMap<string, string>>(new Map());
  const [scoreAttempt, setScoreAttempt] = useState(0);
  const [roundResult, setRoundResult] = useState<{ readonly workspace: EventWorkspace; readonly attempt: number; readonly round?: RoundScores; readonly error?: string }>();
  const [versionResult, setVersionResult] = useState<QuickCourseVersion>();
  const [versionError, setVersionError] = useState('');
  const [versionAttempt, setVersionAttempt] = useState(0);
  const inFlight = useRef(false);
  const creationRosterLocked = useRef(false);
  const operations = useRef(new Set<AbortController>());
  const setupRegion = useRef<HTMLDivElement>(null);
  const gamesRegion = useRef<HTMLDivElement>(null);
  const previousMode = useRef(false);
  const courses = useQuickDirectory(client.courses);
  const players = useQuickDirectory(client.players);
  const round = draft.rounds[0];
  const version = versionResult?.courseId === round?.courseId && versionResult?.id === round?.courseVersionId ? versionResult : undefined;
  const savedRound = workspace?.rounds[0];
  const scoreRound = roundResult?.workspace === workspace ? roundResult?.round : undefined;
  const scoreError = roundResult?.workspace === workspace ? roundResult?.error : undefined;
  const savedGames = scoreRound?.games?.configuration.games.length ?? 0;
  const locked = savedRound?.scoringStarted === true || scoreRound?.setupLocked === true;
  const captureGap = scoreRound?.setupLocked === true && savedRound?.scoringStarted !== true && scoreRound.courseHandicaps === undefined;
  const changed = !workspace || !sameSetupInput(draft, inputFrom(workspace));
  const problems = setupProblems(draft);
  const directoriesReady = Boolean(courses.items && players.items);
  // Golfers created in this visit join the loaded directory until the next directory read includes them.
  const directoryPlayers = withFixedIndexes([...(players.items ?? []),
    ...createdPlayers.filter((player) => !players.items?.some((saved) => saved.id === player.id))], fixedIndexes);
  // Archived golfers are left out of the directory but may already be on this round, so setup
  // still needs their names and handicaps. They are never offered as new-player suggestions.
  const setupPlayers = [...directoryPlayers, ...rosterOnlyPlayers(workspace?.roster ?? [], directoryPlayers)];
  const setupBlocked = loading || working || gameDirty || Boolean(attempt) || conflict || Boolean(nextAction);
  // Either open form holds its own unconfirmed write, so setup saves, steps and archiving wait for it.
  const formOpen = playerFormOpen || fixOpen;
  const canStart = Boolean(workspace && !copyBusy && !changed && !attempt && !conflict && !captureGap && !setupRefreshError && !gameDirty && !working && !loading && !formOpen && scoreRound);
  const canSave = !loading && !copyBusy && !working && !gameDirty && !conflict && !captureGap && !setupRefreshError && !nextAction && !formOpen
    && Boolean(attempt || changed && version && directoriesReady && problems.length === 0);
  useEffect(() => {
    if (!focusStep.current) return;
    focusStep.current = false;
    setupRegion.current?.focus();
  }, [step]);
  useEffect(() => {
    if (previousMode.current === gamesOpen) return;
    previousMode.current = gamesOpen;
    (gamesOpen ? gamesRegion : setupRegion).current?.focus();
  }, [gamesOpen]);
  useEffect(() => {
    if (!nextAction || !canStart || !savedRound) return;
    setNextAction(undefined);
    if (nextAction === 'games') {
      setGameDirty(true);
      setGamesOpen(true);
    } else window.location.hash = `#events?event=${eventId}&round=${savedRound.id}`;
  }, [nextAction, canStart, savedRound, eventId]);
  useEffect(() => {
    const active = operations.current;
    return () => { for (const controller of active) controller.abort(); };
  }, []);
  useEffect(() => {
    if (!existingId) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    void client.load(existingId, controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      const saved = requireQuick(value, existingId);
      if (saved.rounds[0]?.scoringStarted) creationRosterLocked.current = true;
      setWorkspace(saved);
      setDraft(inputFrom(saved));
    }).catch((failure: unknown) => { if (!controller.signal.aborted) setLoadError(failureMessage(failure)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); };
  }, [client, existingId, loadAttempt]);
  useEffect(() => {
    if (!round?.courseId || !round.courseVersionId) return;
    const controller = new AbortController();
    setVersionError('');
    void client.version(round.courseId, round.courseVersionId, controller.signal).then((value) => {
      if (!controller.signal.aborted) {
        if (value.courseId !== round.courseId || value.id !== round.courseVersionId) throw new Error('The selected course version was not confirmed.');
        setVersionResult(value);
      }
    }).catch((failure: unknown) => { if (!controller.signal.aborted) setVersionError(failureMessage(failure)); });
    return () => { controller.abort(); };
  }, [client, round?.courseId, round?.courseVersionId, versionAttempt]);
  useEffect(() => {
    if (!workspace || !savedRound) return;
    if (roundResult?.workspace === workspace && roundResult.attempt === scoreAttempt) return;
    const controller = new AbortController();
    let loaded: RoundScores | undefined;
    void scores.load(eventId, savedRound.id, controller.signal).then(async (value) => {
      controller.signal.throwIfAborted();
      loaded = requireQuickScores(value, eventId, savedRound.id);
      if (loaded.setupLocked) creationRosterLocked.current = true;
      let coherent = workspace;
      if (loaded.setupLocked && savedRound.scoringStarted !== true && loaded.courseHandicaps === undefined) {
        coherent = requireQuick(await client.load(eventId, controller.signal), eventId);
        controller.signal.throwIfAborted();
        if (coherent.rounds[0]?.id !== savedRound.id || coherent.rounds[0].scoringStarted !== true) {
          throw new Error('Captured setup is not yet confirmed. Refresh before reviewing locked inputs.');
        }
        if (!sameSetupInput(inputFrom(workspace), inputFrom(coherent))) {
          setConflict(true);
          setMessage('Scoring locked newer setup inputs. Your draft is retained. Refresh and review before continuing.');
        }
        setWorkspace(coherent);
      }
      setRoundResult({ workspace: coherent, attempt: scoreAttempt, round: loaded });
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setRoundResult({ workspace, attempt: scoreAttempt,
        ...(loaded ? { round: loaded } : {}), error: failureMessage(failure) });
    });
    return () => { controller.abort(); };
  }, [client, scores, workspace, savedRound, eventId, scoreAttempt, roundResult]);

  function operation() {
    const controller = new AbortController();
    operations.current.add(controller);
    return controller;
  }
  async function save(next: 'games' | 'scores') {
    if (inFlight.current || gameDirty || loading || conflict || captureGap || setupRefreshError || !round || (!attempt && (problems.length || !version || !directoriesReady))) return;
    const pending = attempt ?? { input: draft, ...(workspace ? { etag: workspace.etag } : {}), requestId: crypto.randomUUID(), next };
    setAttempt(pending);
    setMessage('');
    inFlight.current = true;
    setWorking(true);
    setSaving(true);
    const controller = operation();
    try {
      const value = requireQuick(pending.etag
        ? await client.save(eventId, pending.etag, pending.requestId, pending.input, controller.signal)
        : await client.create(eventId, pending.input, controller.signal), eventId);
      if (controller.signal.aborted) return;
      if (value.rounds[0]?.scoringStarted) creationRosterLocked.current = true;
      setWorkspace(value);
      setSetupRefreshError('');
      if (!sameSetupInput(pending.input, inputFrom(value))) {
        setConflict(true);
        setMessage('The round exists, but the latest setup differs. Your draft is retained. Refresh and review before continuing.');
        return;
      }
      setDraft(inputFrom(value));
      setAttempt(undefined);
      setConflict(false);
      setReview(false);
      setGamesOpen(false);
      setNextAction(pending.next);
      setMessage('Round setup saved.');
      window.history.replaceState(null, '', `#events?event=${eventId}&quick=1`);
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof ArchivedPlayersError) {
          // A definite refusal: the corrected draft is saved as a new attempt. For a first save it
          // also gets a fresh round ID, so nothing staged under the refused one can clash with it.
          setAttempt(undefined);
          if (!pending.etag) setEventId(crypto.randomUUID());
          setMessage(failure.describe((id) => setupPlayers.find((player) => player.id === id)?.displayName));
          return;
        }
        if (failure instanceof InactiveCourseError) {
          // Also a definite refusal before any write: release the attempt so another course can be saved.
          setAttempt(undefined);
          if (!pending.etag) setEventId(crypto.randomUUID());
          setMessage(failure.message);
          return;
        }
        if (failure instanceof EventChangedError) setConflict(true);
        setMessage(`${failureMessage(failure)} Save is not confirmed. Your draft and retry identity are retained.`);
      }
    } finally {
      operations.current.delete(controller);
      inFlight.current = false;
      if (!controller.signal.aborted) {
        setWorking(false);
        setSaving(false);
      }
    }
  }
  /** Offers a retry only after an unconfirmed save has ended, not while its request is still in flight. */
  function nextLabel(next: 'games' | 'scores', label: string): string {
    const unconfirmed = attempt?.next === next && !saving;
    if (unconfirmed) return `Retry ${label}`;
    return label;
  }
  function proceed(next: 'games' | 'scores') {
    if (inFlight.current || nextAction || gameDirty) return;
    if (canSave && (!attempt || attempt.next === next)) { void save(next); return; }
    if (!canStart || !savedRound) return;
    if (next === 'games') {
      setGameDirty(true);
      setGamesOpen(true);
    } else window.location.hash = `#events?event=${eventId}&round=${savedRound.id}`;
  }
  async function refresh() {
    if (inFlight.current || gameDirty) return;
    setNextAction(undefined);
    inFlight.current = true;
    setWorking(true);
    const controller = operation();
    try {
      const value = requireQuick(await client.load(eventId, controller.signal), eventId);
      if (controller.signal.aborted) return;
      setWorkspace(value);
      setSetupRefreshError('');
      setReview(true);
      setMessage('Latest setup loaded. Your draft is retained. Review it before starting a new save attempt.');
    } catch (failure) {
      if (!controller.signal.aborted) setMessage(`${failureMessage(failure)} Your draft and previous save attempt are retained.`);
    } finally {
      operations.current.delete(controller);
      inFlight.current = false;
      if (!controller.signal.aborted) setWorking(false);
    }
  }
  /** Sends a golfer's HI fix, then reloads the round so its handicaps and score revision are current. */
  async function fixHandicap(playerId: string, input: QuickHandicapFixInput, requestId: string, revision: string,
    signal: AbortSignal) {
    if (!client.fixHandicapIndex) throw new Error('Fixing a handicap is unavailable in this app version.');
    const beforeFix = workspace;
    const result = await client.fixHandicapIndex(eventId, playerId, revision, requestId, input, signal);
    setFixedIndexes((current) => new Map(current).set(playerId, result.handicapIndexValue));
    const latest = requireQuick(await client.load(eventId, signal), eventId);
    if (signal.aborted) return result;
    setWorkspace(latest);
    // Someone else may have changed the course or golfers since this page's last read. Adopting their revision
    // quietly would let this draft's next save overwrite them, so ask for a review first, as a game save does.
    if (!beforeFix || !sameSetupInput(inputFrom(beforeFix), inputFrom(latest))) {
      setConflict(true);
      setReview(false);
      setMessage('HI fixed, but shared setup changed. Your setup draft is retained. Refresh and review before continuing.');
    }
    return result;
  }
  /** The first hole of the selected tee and side, where a new playing group starts. */
  function newGroupStartingHole(current: EventSetupInput): number | undefined {
    const firstRound = current.rounds[0];
    if (!firstRound) return undefined;
    const profile = version?.data.teeProfiles.find((tee) => tee.id === firstRound.teeProfileId);
    if (!profile) return undefined;
    return roundTee(profile, firstRound.roundSide)?.holes[0]?.number;
  }
  function rosterLocked(): boolean {
    return locked || creationRosterLocked.current;
  }
  /** Adds a golfer to the first round's draft, joining the first group with room. */
  function selectPlayer(player: QuickPlayer, selectedMessage: string,
    lockedMessage = 'The round roster is locked; the golfer was not added to this round.') {
    if (rosterLocked()) {
      setMessage(lockedMessage);
      return;
    }
    setDraft((current) => addGolferToDraft(current, player.id, newGroupStartingHole(current)));
    setMessage(selectedMessage);
    setReview(false);
  }
  /** Adds a recent round's golfers who can still be picked, and says what happened. */
  function copyRecentRound(roster: QuickRoundRoster): string {
    if (rosterLocked()) return 'The round roster is locked; no golfers were added to this round.';
    // Only golfers the directory offers can be picked; archived ones are left out of it.
    const selectable = new Set(directoryPlayers.map((player) => player.id));
    const copy = copyQuickRound(draft, roster, selectable, newGroupStartingHole(draft));
    if (copy.added > 0) {
      setDraft(copy.draft);
      setMessage('');
      setReview(false);
    }
    return quickRoundCopyMessage(roster, copy);
  }
  function showSetupPart(part: QuickSetupPart) {
    if (gamesOpen) {
      if (working || gameDirty) return;
      setGamesOpen(false);
    } else focusStep.current = true;
    setStep(part);
  }
  function selectStep(target: QuickStep) {
    if (target === 'games') {
      if (!gamesOpen) proceed('games');
      return;
    }
    if (target === 'score') {
      proceed('scores');
      return;
    }
    showSetupPart(target);
  }
  const leaveGamesBlocked = working || gameDirty;
  const addGamesBlocked = Boolean(nextAction) || !canSave && !canStart || Boolean(attempt && attempt.next !== 'games');
  const startBlocked = Boolean(nextAction) || gamesOpen && !canStart || !canSave && !canStart
    || Boolean(attempt && attempt.next !== 'scores');
  // Archiving leaves the page, so it waits for anything that could still change the draft, such as a copy read.
  // Offered once the round is saved, when the API advertises it. A fix never touches the setup draft.
  const canFixHandicaps = fixOpen || players.quickHandicapFix && Boolean(client.fixHandicapIndex)
    && step === 'players' && Boolean(savedRound) && !captureGap;
  const fixBlocked = working || gameDirty || Boolean(attempt) || conflict || playerFormOpen || copyBusy;
  const archiveBlocked = working || gameDirty || changed || Boolean(attempt) || conflict || Boolean(setupRefreshError)
    || Boolean(nextAction) || formOpen || copyBusy;
  const currentStep: QuickStep = gamesOpen ? 'games' : step;
  const stepState = { savedGames, scoringStarted: locked };
  const stepItems = quickSteps.map((choice) => ({ ...choice, summary: quickStepSummary(choice.step, draft, stepState),
    disabled: stepDisabled(choice.step) }));
  function stepDisabled(target: QuickStep): boolean {
    if (target === currentStep) return false;
    if (fixOpen) return true;
    if (target === 'games') return addGamesBlocked;
    if (target === 'score') return startBlocked;
    return gamesOpen && leaveGamesBlocked;
  }
  return <RoundAccent tone="sage" className="quick-round">
    <header><p className="eyebrow">Quick round</p><h1>{workspace?.event.name ?? 'Play a Quick round'}</h1>
      <p>Public round · anyone can edit setup and games.</p></header>
    {!loading && !loadError && <SetupSteps steps={stepItems} current={currentStep} onSelect={selectStep} />}
    {loading && <LoadingGolfer label="Loading Quick round…" />}
    {loadError && <><p role="alert">{loadError}</p><button onClick={() => { setLoadAttempt((value) => value + 1); }}>Retry opening round</button></>}
    <PublicPlayerForm create={client.createPlayer}
      available={players.publicPlayerCreation && Boolean(client.createPlayer) && directoriesReady && !loading && !loadError && !locked
        && !gamesOpen && step === 'players'}
      disabled={setupBlocked || !directoriesReady || captureGap || Boolean(loadError)}
      savedPlayers={directoryPlayers}
      onBlockingChange={setPlayerFormOpen}
      onPickExisting={(player) => { selectPlayer(player, 'Saved golfer selected. Round setup is not saved yet.'); }}
      onCreated={(player) => {
        setCreatedPlayers((current) => [...current.filter((entry) => entry.id !== player.id), player]);
        selectPlayer(player, 'Player created and selected. Round setup is not saved yet.',
          'Player created in the shared directory. The round roster is locked; the player was not added to this round.');
      }} />
    {!loading && !loadError && <>
      <div ref={setupRegion} tabIndex={-1} hidden={gamesOpen} className="quick-setup-content">
      <button type="button" disabled={formOpen} aria-expanded={full} onClick={() => { setFull((value) => !value); }}>{full ? 'Compact setup' : 'Open full setup'}</button>
      {(!courses.items || !players.items) && <div>
        {(courses.loading || players.loading) && <p role="status">Loading all saved courses and golfers…</p>}
        {courses.error && <><p role="alert">Courses incomplete: {courses.error}</p><button disabled={courses.loading} onClick={courses.retry}>Retry courses</button>
          <button disabled={courses.loading} onClick={courses.restart}>Restart course directory</button></>}
        {players.error && <><p role="alert">Golfers incomplete: {players.error}</p><button disabled={players.loading} onClick={players.retry}>Retry golfers</button>
          <button disabled={players.loading} onClick={players.restart}>Restart golfer directory</button></>}
      </div>}
      {directoriesReady && !captureGap && <QuickSetupFields draft={draft} courses={courses.items ?? []}
        savedCourse={savedRound && {
          id: savedRound.courseId, name: savedRound.course.name, versionId: savedRound.courseVersionId,
        }}
        courseHandicaps={locked ? scoreRound?.courseHandicaps : undefined}
        players={setupPlayers.map((player) => {
          if (!locked) return player;
          const captured = savedRound?.players.find((entry) => entry.playerId === player.id);
          return { id: player.id, displayName: player.displayName,
            ...(captured?.handicapIndexValue === undefined ? {} : { handicapIndexValue: captured.handicapIndexValue }) };
        })}
        profiles={version?.data.teeProfiles ?? (savedRound && savedRound.courseId === round?.courseId && savedRound.courseVersionId === round.courseVersionId
          ? [savedRound.teeProfile, ...(savedRound.playerTees ?? []).map((entry) => entry.profile)].filter((profile, index, list) => list.findIndex((entry) => entry.id === profile.id) === index) : [])}
        locked={locked} disabled={setupBlocked || formOpen} full={full} part={step}
        playerShortcut={recentRounds && <CopyFromQuickRound currentId={eventId} source={recentRounds}
          disabled={setupBlocked || formOpen} onCopied={copyRecentRound} onBusyChange={setCopyBusy} />}
        onChange={(value) => { setDraft(value); setMessage(''); setReview(false); }} />}
      {round?.courseVersionId && !version && !versionError && <p role="status">Loading selected course tees…</p>}
      {versionError && <><p role="alert">{versionError}</p><button disabled={working} onClick={() => { setVersionAttempt((value) => value + 1); }}>Retry course tees</button></>}
      {canFixHandicaps && workspace && <QuickHandicapFix golfers={fixableGolfers(workspace)} revision={workspace.etag}
        disabled={fixBlocked} onFix={fixHandicap} onBlockingChange={setFixOpen} />}
      </div>
      {captureGap && !scoreError && <p role="alert">Captured setup needs refresh before reviewing locked inputs. Use Refresh &amp; review setup.</p>}
      {message && <p role={attempt || conflict ? 'alert' : 'status'}>{message}</p>}
      {setupRefreshError && <p role="alert">Game settings saved. Setup refresh required before another setup save or starting scores: {setupRefreshError}</p>}
      {changed && <p role="status">Unsaved setup</p>}
      {changed && directoriesReady && problems.length > 0 && <ul aria-label="Setup needs attention">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      {(workspace || attempt) && <div className="quick-actions" hidden={gamesOpen}>
        {(workspace || attempt) && <button type="button" disabled={working || gameDirty || formOpen} onClick={() => { void refresh(); }}>Refresh & review setup</button>}
        {review && <button type="button" disabled={working || gameDirty} onClick={() => {
          setAttempt(undefined); setConflict(false); setReview(false);
          setMessage('Draft reviewed against the latest setup. Save your changes when ready.');
        }}>Use latest revision for my draft</button>}
        {review && workspace && <button type="button" disabled={working || gameDirty} onClick={() => {
          setDraft(inputFrom(workspace)); setAttempt(undefined); setConflict(false); setReview(false);
          setMessage('Using saved setup. Local setup changes discarded.');
        }}>Discard setup draft and use saved</button>}
      </div>}
      {workspace && <>
        {scoreError && <><p role="alert">{captureGap ? 'Captured setup could not load:' : 'Setup is saved. Games could not load:'} {scoreError}</p>
          <button type="button" disabled={working || gameDirty} onClick={() => { setScoreAttempt((value) => value + 1); }}>Retry loading games</button></>}
        {!scoreRound && !scoreError && <p role="status">Setup saved. Loading games…</p>}
        {scoreRound && gamesOpen && <div ref={gamesRegion} tabIndex={-1} className="quick-games-content" aria-label="Quick round games">
          <RoundGamesPanel round={scoreRound} initialAdd={savedGames === 0} defaultGroupNumber={savedRound?.groups[0]?.number}
            busy={working || changed || Boolean(attempt) || conflict} onDirtyChange={setGameDirty}
            presetStore={presetStore} sharedTemplates={sharedTemplates}
            onSave={async (games, etag, requestId) => {
              if (!savedRound || inFlight.current || changed || attempt || conflict) return null;
              inFlight.current = true; setWorking(true);
              const controller = operation();
              try {
                const result = await scores.saveGames(eventId, savedRound.id, games, etag, requestId, controller.signal);
                const acknowledged = requireQuickScores(result.round, eventId, savedRound.id);
                controller.signal.throwIfAborted();
                setRoundResult({ workspace, attempt: scoreAttempt, round: acknowledged });
                try {
                  const latest = requireQuick(await client.load(eventId, controller.signal), eventId);
                  controller.signal.throwIfAborted();
                  setWorkspace(latest);
                  setRoundResult({ workspace: latest, attempt: scoreAttempt, round: acknowledged });
                  setSetupRefreshError('');
                  if (!sameSetupInput(draft, inputFrom(latest))) {
                    setConflict(true);
                    setReview(false);
                    setMessage('Game settings saved, but shared setup changed. Your setup draft is retained. Refresh and review before continuing.');
                  }
                } catch (failure) {
                  if (!controller.signal.aborted) setSetupRefreshError(failureMessage(failure));
                }
                return result;
              } finally {
                operations.current.delete(controller);
                inFlight.current = false;
                if (!controller.signal.aborted) setWorking(false);
              }
            }}
            onRefresh={async () => {
              if (!savedRound || inFlight.current) return null;
              const controller = operation();
              try {
                const value = requireQuickScores(await scores.load(eventId, savedRound.id, controller.signal), eventId, savedRound.id);
                if (!controller.signal.aborted) setRoundResult({ workspace, attempt: scoreAttempt, round: value });
                return value;
              } finally { operations.current.delete(controller); }
            }} />
        </div>}
      </>}
      <section className="quick-next" aria-label="Next steps">
        {savedGames > 0 && <p>{savedGames} saved {savedGames === 1 ? 'game' : 'games'}</p>}
        <div className="quick-next-actions">
          {gamesOpen && <button type="button" disabled={leaveGamesBlocked} onClick={() => { showSetupPart('players'); }}>
            Back to players</button>}
          {!gamesOpen && step === 'course' && <button type="button" disabled={formOpen}
            onClick={() => { showSetupPart('players'); }}>Next: Players</button>}
          {!gamesOpen && step === 'players' && <button type="button" disabled={addGamesBlocked}
            onClick={() => { proceed('games'); }}>{nextLabel('games', 'Add games')}</button>}
          <button type="button" disabled={startBlocked}
            onClick={() => { proceed('scores'); }}>{nextLabel('scores', 'Start scoring')}</button>
        </div>
        {!gamesOpen && step === 'players' && changed && <small>Both actions save the round before continuing.</small>}
      </section>
      {workspace && <QuickRoundArchive client={client} event={workspace.event}
          disabled={archiveBlocked}
          onBusyChange={setWorking}
          onArchived={() => { window.location.hash = '#events?choose=1'; }} onRefresh={() => { void refresh(); }} />}
    </>}
  </RoundAccent>;
}
