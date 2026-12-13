import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { adjacentHole, groupStartingHole } from '../../domain/round-navigation';
import { gameHandicap } from '../../domain/game-handicaps';
import type { ScoresClient } from '../../client/scoring';
import type { DotPresetStore } from '../../client/dot-presets';
import { EventChangedError } from '../../client/events';
import type { GameWriteResult, RoundScores } from '../../domain/scoring';
import type { RoundGroup } from '../../domain/setup';
import type { RoundGameDefinition } from '../../domain/games';
import type { ScoreLocation, ScoreView } from '../../domain/score-location';
import { RoundGamesPanel, RoundGameHoleControls, canManageAllRoundGames, canManageRoundGames } from '../games';
import { RoundLeaderboard } from '../leaderboard';
import { sameHoleScore, scorePermissions, supportsDotsSpecials, supportsIndividualDotsPlayerCount, supportsRoundGame, supportsDotsGameRules } from '../../domain/scoring';
import { scoreAccessKey, writablePlayerIds } from './score-access';
import { scorecardHoles, scorecardTee } from '../../domain/tees';
import { useOwnerScores } from './useOwnerScores';
import { GroupHoleEntry } from './GroupHoleEntry';
import { afterHoleStep, countedClaimHolders, heldDotsSpecials } from './after-hole-step';
import { ScoreActionIcon } from './ScoreActionIcon';
import type { ScoreFeedbackState } from './ScoreSaveIndicator';
import { SavedScorecards } from './SavedScorecards';
import { cardFor, conflictedDraft, editedDraft, entryKey, entryScore, savedHole, withSheetBaseline,
  withoutDeletedGameRecords } from './entry-state';
import type { HoleDraft, SheetBaseline } from './entry-state';
import { planGroup, saveGroupEntries } from './save-group';
import type { ReplacedKp } from './kp-last-save';
import type { KpCleanup, KpCleanups } from './kp-last-save';
import { kpRemovalDraft, nextKpCleanup, replacedGroupKps, replacedKpMessage, winnerSaved, withReplaced } from './kp-last-save';
import './scoring.css';
import type { ChurchieSpecials } from '../../domain/churchie';
import { churchieSpecialsMatchGame, countedChurchieSpecials } from '../../domain/churchie';
import type { ChurchieCountTexts } from '../churchie';
import { savedGrossProgress } from './saved-gross-progress';
import { groupHasUnplayedHole, resumedView } from './resume-view';
import type { KpEntry, KpSelection } from '../../domain/kp';
import { calculateKp, isKpEntriesToggle } from '../../domain/kp';
import { holeStrokeGames, holeStrokeSummary } from './hole-strokes';
import { canToggleKpEntries, KpPanel } from '../kp';
import { parseScoreEntry, scoreEntryText } from '../../contracts/scoring';
import { EventReviewBanner } from '../event-review';
import { roundReviewNotices } from '../../domain/event-review';
import { RoundAccent } from '../round-theme';
import { HowThisWorks } from '../how-this-works';
import type { RoundTone } from '../round-theme';
import { holeSides } from './hole-sides';
import type { StagedSideRecords } from './hole-sides';

export interface OwnerScoresViewProps {
  readonly client: ScoresClient;
  readonly eventId: string;
  readonly roundId: string;
  readonly onSessionExpired: (message: string) => void;
  readonly overviewHref?: string | null;
  readonly initialLocation?: ScoreLocation | undefined;
  readonly onLocationChange?: ((location: ScoreLocation) => void) | undefined;
  readonly roundTools?: ReactNode;
  readonly roundPicker?: ReactNode;
  readonly roundTone?: RoundTone | undefined;
  readonly onNavigationBlockedChange?: (blocked: boolean) => void;
  readonly presetStore?: DotPresetStore | undefined;
  /**
   * The initial place is the golfer's own remembered one. Once the round loads, an unfinished group they can
   * score opens on Score rather than the tab they last viewed.
   */
  readonly openScoreOnResume?: boolean | undefined;
  /**
   * Where this viewer changes the round's games, such as the setup Games step. Given a link, the Games tab lists the
   * games read-only with an Edit games link; without one it keeps the full game settings.
   */
  readonly gamesEditHref?: ((round: RoundScores) => string | undefined) | undefined;
}

/**
 * The Edit games link for viewers who may change every game in the round. Public scorers in organizer-run events,
 * who may only add their own Dots, Wolf or Churchie games before scoring, keep the full settings on this page.
 */
function gamesEditLink(round: RoundScores, href: OwnerScoresViewProps['gamesEditHref']): string | undefined {
  if (!href || !canManageAllRoundGames(round)) return undefined;
  return href(round);
}

/** The game kind a hole declaration edit belongs to, so unsupported kinds are refused. */
function patchedGameKind(patch: Pick<HoleDraft, 'nassau' | 'wolf' | 'dots' | 'sixes'>): 'nassau' | 'dots' | 'sixes' | 'wolf' {
  if (patch.nassau !== undefined) return 'nassau';
  if (patch.dots !== undefined) return 'dots';
  if (patch.sixes !== undefined) return 'sixes';
  return 'wolf';
}

/**
 * The organizer manages KP. A public event link may only close or reopen the saved KP, and only when the API
 * advertises it; setup and tie decisions stay organizer-only.
 */
function canSendKpSelection(round: RoundScores, selection: KpSelection): boolean {
  if (round.eventStatus !== 'active') return false;
  const role = round.permissions?.role;
  if (role === 'owner') return true;
  if (role !== 'public' || round.kpPublicEntryToggle !== true) return false;
  const saved = round.kp ?? null;
  if (isKpEntriesToggle(saved, selection)) return true;
  return isAppliedKpStatus(saved, selection);
}

/**
 * A public retry after a lost response: refreshing already shows the requested status, so the retry is no longer
 * a toggle from the current round. Sending it lets the server replay its receipt; the server still checks the
 * change against the KP revision the request was made from.
 */
function isAppliedKpStatus(saved: KpSelection | null, selection: KpSelection): boolean {
  if (saved === null) return false;
  if (selection.context !== saved.context) return false;
  if (selection.status !== saved.status) return false;
  return selection.decisions.length === 0;
}

export function OwnerScoresView(props: OwnerScoresViewProps) {
  const [identity, setIdentity] = useState({ client: props.client, generation: 0 });
  if (identity.client !== props.client) setIdentity({ client: props.client, generation: identity.generation + 1 });
  return <OwnerScoresController key={`${props.eventId}:${props.roundId}:${String(identity.generation)}`} {...props} />;
}

function OwnerScoresController({ client, eventId, roundId, onSessionExpired, overviewHref, initialLocation, onLocationChange, roundTools, roundPicker, roundTone, onNavigationBlockedChange, presetStore,
  openScoreOnResume, gamesEditHref }: OwnerScoresViewProps) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, HoleDraft>>(new Map());
  const currentDrafts = useRef(drafts);
  const [undoHistory, setUndoHistory] = useState<readonly UndoEntry[]>([]);
  const draftAccess = useRef<string | null>(null);
  const hadRound = useRef(false);
  const [groupNumber, setGroupNumber] = useState<number | null>(() => initialLocation?.groupNumber ?? null);
  const [holeNumber, setHoleNumber] = useState<number | null>(() => initialLocation?.holeNumber ?? null);
  const [screen, setScreen] = useState<ScoreView>(() => initialLocation?.view ?? 'cards');
  const [focusHole, setFocusHole] = useState<number | null>(null);
  const locationHandler = useRef(onLocationChange);
  const groupHoles = useRef(new Map<number, number>());
  useLayoutEffect(() => { locationHandler.current = onLocationChange; }, [onLocationChange]);
  const [gamesDirty, setGamesDirty] = useState(false);
  const [kpDirty, setKpDirty] = useState(false);
  const [notice, setNotice] = useState<{ readonly kind: 'attention'; readonly message: string } | { readonly kind: 'saved' } | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const saving = useRef(false);
  const specialsStepOpen = useRef(false);
  const undoBatch = useRef({ id: 0, open: false });
  const [otherSheetOpen, setOtherSheetOpen] = useState(false);
  const otherSheetBaseline = useRef<SheetBaseline | null>(null);
  const kpCleanups = useRef<KpCleanups>(new Map());
  const alive = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const { round, busy, error, stale, run, refresh, accept, pauseForEdit, currentRound } = useOwnerScores(
    client, eventId, roundId, drafts.size > 0 || gamesDirty || kpDirty || otherSheetOpen, onSessionExpired,
  );
  useLayoutEffect(() => {
    onNavigationBlockedChange?.(busy || drafts.size > 0 || gamesDirty || kpDirty);
  }, [busy, drafts.size, gamesDirty, kpDirty, onNavigationBlockedChange]);
  useEffect(() => () => { onNavigationBlockedChange?.(false); }, [onNavigationBlockedChange]);
  const gameDirtyChanged = useCallback((dirty: boolean) => {
    if (dirty) pauseForEdit();
    setGamesDirty(dirty);
  }, [pauseForEdit]);
  const permissions = round && scorePermissions(round);
  const entryRegion = useRef<HTMLElement | null>(null);
  const entryReady = screen === 'entry' && round !== null;
  useLayoutEffect(() => {
    if (!entryReady) return;
    const region = entryRegion.current;
    if (!region) return;
    region.focus({ preventScroll: true });
    if (typeof region.scrollIntoView === 'function') region.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [entryReady]);
  const writeIds = round ? writablePlayerIds(round) : [];
  const assignedGroup = round?.groups.find((item) => item.playerIds.includes(permissions?.viewerPlayerId ?? ''));
  const group = groupNumber === null ? assignedGroup ?? round?.groups[0] : round?.groups.find((item) => item.number === groupNumber);
  const accessChanged = round !== null && drafts.size > 0 && draftAccess.current !== scoreAccessKey(round);
  const hole = round?.layout.find((item) => item.number === (holeNumber ?? groupStartingHole(group, round.layout)));
  const canEditGroup = !!group && !!hole && group.playerIds.length > 0 && group.playerIds.every((id) => writeIds.includes(id)) && !accessChanged;
  const localPlayerScores = round?.cards.map((card) => {
    const local = hole && drafts.get(entryKey(card.playerId, hole.number));
    return { playerId: card.playerId, score: !hole ? undefined : local
      ? entryScore(local.text, local.churchie, local.kp, local.nassau, local.wolf, local.dots) ?? undefined
      : savedHole(card, hole.number) };
  });
  // Decide the resumed tab once, from the first loaded round, so later refreshes never move the golfer.
  const resumeDecided = useRef(openScoreOnResume !== true);
  useLayoutEffect(() => {
    if (resumeDecided.current || !round || !group || !hole) return;
    resumeDecided.current = true;
    setScreen((current) => resumedView(current, canEditGroup, groupHasUnplayedHole(round, group)));
  }, [round, group, hole, canEditGroup]);
  const resolvedGroup = group?.number;
  const resolvedHole = hole?.number;
  useLayoutEffect(() => {
    if (resolvedGroup !== undefined && resolvedHole !== undefined) {
      // Capture defaults once so a later server layout change cannot silently move entry.
      setGroupNumber(resolvedGroup);
      setHoleNumber(resolvedHole);
      groupHoles.current.set(resolvedGroup, resolvedHole);
      locationHandler.current?.({ groupNumber: resolvedGroup, holeNumber: resolvedHole, view: screen });
    }
  }, [resolvedGroup, resolvedHole, screen]);
  useEffect(() => {
    if (round && currentDrafts.current.size > 0 && draftAccess.current !== scoreAccessKey(round)) draftAccess.current = null;
    if (round) { hadRound.current = true; return; }
    if (!hadRound.current) return;
    currentDrafts.current = new Map();
    draftAccess.current = null;
    setDrafts(new Map());
    setUndoHistory([]);
    setGamesDirty(false);
    setKpDirty(false);
    setNotice(null);
  }, [round]);

  /**
   * Replaces one draft. Only a specials change made on the specials step passes `undoable`; every other change
   * (a score, a save, a refresh, a review) starts the undo history over, so Undo can never reach behind it.
   */
  function update(key: string, draft: HoleDraft | null, undoable = false) {
    const next = new Map(currentDrafts.current);
    if (draft) next.set(key, draft); else next.delete(key);
    currentDrafts.current = next;
    setDrafts(next);
    if (!undoable) setUndoHistory([]);
  }
  /** Updates a draft as a specials change, remembering its earlier state for Undo while the specials step shows. */
  function updateSpecials(key: string, draft: HoleDraft | null) {
    const previous = currentDrafts.current.get(key);
    if (specialsStepOpen.current && group && hole) {
      const entry: UndoEntry = { place: undoPlace(group.number, hole.number), batch: undoBatchId(), key, previous };
      setUndoHistory((history) => [...history, entry]);
      update(key, draft, true);
      return;
    }
    update(key, draft);
  }
  function undoSpecials() {
    if (!group || !hole || busy || saving.current) return;
    const last = undoHistory.at(-1);
    if (last?.place !== undoPlace(group.number, hole.number)) return;
    // One action can change several drafts (a KP holder change also clears the previous holder); undo them all,
    // newest first, so each draft ends as it was before the action.
    let rest = undoHistory;
    while (rest.at(-1)?.batch === last.batch) {
      const entry = rest.at(-1);
      if (entry) update(entry.key, entry.previous ?? null, true);
      rest = rest.slice(0, -1);
    }
    setUndoHistory(rest);
    setNotice(null);
  }
  /** The same id for every specials change made in one task, such as the several drafts one KP pick changes. */
  function undoBatchId(): number {
    const batch = undoBatch.current;
    if (!batch.open) {
      batch.id += 1;
      batch.open = true;
      queueMicrotask(() => { batch.open = false; });
    }
    return batch.id;
  }
  /**
   * While a golfer's Other sheet is open, hold background reads and remember the card revision it started from,
   * so a score applied after a concurrent change is saved against that revision and goes to review.
   */
  function otherSheetChanged(playerId: string | null) {
    if (playerId === null || !round || !hole) {
      otherSheetBaseline.current = null;
      setOtherSheetOpen(false);
      return;
    }
    otherSheetBaseline.current = { key: entryKey(playerId, hole.number), etag: cardFor(round, playerId).etag };
    pauseForEdit();
    setOtherSheetOpen(true);
  }
  function specialsStepChanged(open: boolean) {
    specialsStepOpen.current = open;
    setUndoHistory([]);
  }
  function edit(playerId: string, text: string) {
    if (!round || !hole || busy || saving.current || !canEditGroup || !writeIds.includes(playerId)) return;
    if (currentDrafts.current.size === 0) draftAccess.current = scoreAccessKey(round);
    pauseForEdit();
    const key = entryKey(playerId, hole.number);
    const previous = currentDrafts.current.get(key);
    const card = withSheetBaseline(cardFor(round, playerId), key, previous, otherSheetBaseline.current);
    const saved = savedHole(card, hole.number);
    update(key, editedDraft(text, card, previous ?? (saved.churchy
      ? { text: scoreEntryText(saved), baseEtag: card.etag, status: 'draft', churchie: saved.churchy } : undefined)));
    setNotice(null);
  }
  function editDots(playerId: string, churchie: ChurchieSpecials, counts?: ChurchieCountTexts) {
    if (!round || !hole || round.churchyEnabled !== true || busy || saving.current || !canEditGroup) return;
    const game = round.games?.configuration.games.find((entry) => entry.kind === 'churchy' && entry.id === churchie.gameId
      && entry.groupNumber === group.number && entry.playerIds.includes(playerId));
    if (game?.kind !== 'churchy' || game.version !== 1 && !round.churchyRulesVersions?.includes(game.version)
      || (churchie.version === 3 ? game.version !== 3 || churchie.number !== hole.number
        : !churchieSpecialsMatchGame(countedChurchieSpecials(churchie, game), game))) return;
    const card = cardFor(round, playerId);
    const key = entryKey(playerId, hole.number);
    const previous = currentDrafts.current.get(key);
    if (churchie.version === 3 && !churchie.rotation && churchie.contests.length === 0
      && !churchie.players.some((player) => player.calls.length > 0 || Object.values(player.counts).some((count) => count !== 0))
      && savedHole(card, hole.number).churchy === undefined) {
      const { churchie: discarded, churchieCounts: discardedCounts, ...rest } = editedDraft(
        previous?.text ?? scoreEntryText(savedHole(card, hole.number)), card, previous, false);
      void discarded;
      void discardedCounts;
      const empty = rest.status === 'draft' && !rest.rawEdited && !rest.mustWrite && !rest.acknowledged
        && rest.kp === undefined && rest.nassau === undefined && rest.wolf === undefined && rest.dots === undefined;
      updateSpecials(key, empty ? null : rest);
      setNotice(null);
      return;
    }
    if (currentDrafts.current.size === 0) draftAccess.current = scoreAccessKey(round);
    pauseForEdit();
    updateSpecials(key, { ...editedDraft(previous?.text ?? scoreEntryText(savedHole(card, hole.number)), card, previous, false), churchie: churchie,
      ...(counts ? { churchieCounts: counts } : {}) });
    setNotice(null);
  }
  function editKp(playerId: string, kp: KpEntry | null) {
    if (!round || !hole || round.kpEnabled !== true || round.kp?.status !== 'open'
      || busy || saving.current || !canEditGroup || !writeIds.includes(playerId)) return;
    const card = cardFor(round, playerId);
    const key = entryKey(playerId, hole.number);
    const previous = currentDrafts.current.get(key);
    if (currentDrafts.current.size === 0) draftAccess.current = scoreAccessKey(round);
    pauseForEdit();
    updateSpecials(key, { ...editedDraft(previous?.text ?? scoreEntryText(savedHole(card, hole.number)), card, previous, false), kp });
    setNotice(null);
  }
  function editMatch(patch: Pick<HoleDraft, 'nassau' | 'wolf' | 'dots' | 'sixes'>) {
    const playerId = group?.playerIds[0];
    if (!round || !hole || !playerId || busy || saving.current || !canEditGroup
      || !supportsRoundGame(round, patchedGameKind(patch))) return;
    if (patch.dots?.some((record) => round.games?.configuration.games.some((game) =>
      game.kind === 'dots' && game.id === record.gameId && (!supportsDotsGameRules(round, game)
        || !supportsDotsSpecials(round, game.specials)
        || game.mode === 'individual' && !supportsIndividualDotsPlayerCount(round, game.playerIds.length))))) return;
    const card = cardFor(round, playerId);
    const key = entryKey(playerId, hole.number);
    const previous = currentDrafts.current.get(key);
    if (currentDrafts.current.size === 0) draftAccess.current = scoreAccessKey(round);
    pauseForEdit();
    updateSpecials(key, { ...editedDraft(previous?.text ?? scoreEntryText(savedHole(card, hole.number)), card, previous, false), ...patch });
    setNotice(null);
  }
  async function saveKpSettings(selection: KpSelection, etag: string | null, requestId: string) {
    if (!client.saveKp || !round || drafts.size > 0) throw new Error('Save or discard round drafts before changing KP settings.');
    const result = await run(async (signal) => {
      if (!client.saveKp) throw new Error('KP management unavailable.');
      const current = currentRound();
      if (!current || !canSendKpSelection(current, selection)) throw new Error('KP organizer permission required.');
      const value = await client.saveKp(eventId, roundId, selection, etag, requestId, signal);
      signal.throwIfAborted();
      accept(value);
      return value;
    });
    if (!result) throw new Error('Wait for the active operation before retrying KP settings.');
  }
  function review(playerId: string) {
    if (!round || !hole || busy || !canEditGroup || !writeIds.includes(playerId)) return;
    const key = entryKey(playerId, hole.number);
    const stored = currentDrafts.current.get(key);
    if (!stored || stored.status !== 'conflict' || stored.conflictAt === undefined || refreshVersion <= stored.conflictAt) return;
    const { draft: local, dropped } = withoutDeletedGameRecords(stored, round.games?.configuration.games ?? []);
    const currentCard = cardFor(round, playerId);
    const gameEtag = round.games?.configuration.etag;
    if ((local.nassau?.length || local.wolf?.length || local.dots?.length || local.sixes?.length) && (!gameEtag
      || local.sixes?.some((record) => !supportsRoundGame(round, 'sixes')
        || !round.games?.configuration.games.some((game) => game.kind === 'sixes' && game.id === record.gameId))
      || local.nassau?.some((record) => !supportsRoundGame(round, 'nassau')
        || !round.games?.configuration.games.some((game) => game.kind === 'nassau' && game.id === record.gameId))
      || local.wolf?.some((record) => !supportsRoundGame(round, 'wolf')
        || !round.games?.configuration.games.some((game) => game.kind === 'wolf' && game.id === record.choice.gameId))
      || local.dots?.some((record) => !supportsRoundGame(round, 'dots')
        || !round.games?.configuration.games.some((game) => game.kind === 'dots' && game.id === record.gameId)))) {
      setNotice({ kind: 'attention', message: 'A staged game is no longer available. Use the saved value or discard its drafts before continuing.' });
      return;
    }
    // Raw-score intent comes from the unpruned draft: a declaration-only draft adopts the refreshed strokes,
    // even when the deleted game's declarations were all it held.
    update(key, { text: (stored.kp !== undefined || stored.nassau !== undefined || stored.wolf !== undefined
      || stored.dots !== undefined || stored.sixes !== undefined || stored.churchie !== undefined) && !stored.rawEdited
      ? scoreEntryText(savedHole(currentCard, hole.number)) : local.text,
      baseEtag: currentCard.etag, status: 'draft', mustWrite: true,
      ...(local.rawEdited ? { rawEdited: true } : {}),
      ...(local.churchie ? { churchie: local.churchie.version === 3 ? { ...local.churchie, gameEtag: gameEtag ?? local.churchie.gameEtag }
        : local.churchie } : {}), ...(local.kp !== undefined ? { kp: local.kp } : {}),
      ...(local.churchieCounts ? { churchieCounts: local.churchieCounts } : {}),
      ...(local.nassau ? { nassau: local.nassau.map((record) => ({ ...record, gameEtag: gameEtag ?? record.gameEtag })) } : {}),
      ...(local.dots ? { dots: local.dots.map((record) => ({ ...record, gameEtag: gameEtag ?? record.gameEtag })) } : {}),
      ...(local.sixes ? { sixes: local.sixes.map((record) => ({ ...record, gameEtag: gameEtag ?? record.gameEtag })) } : {}),
      ...(local.wolf ? { wolf: local.wolf.map((record) => ({ ...record,
        choice: { ...record.choice, gameEtag: gameEtag ?? record.choice.gameEtag } })) } : {}) });
    setNotice(dropped ? { kind: 'attention',
      message: 'Declarations for a deleted game were removed from this draft. Your other entries are kept.' } : null);
  }
  async function refreshSavedRound(): Promise<RoundScores | null> {
    const value = await refresh();
    if (!value) return null;
    for (const [key, local] of currentDrafts.current) {
      const playerId = key.slice(0, key.lastIndexOf(':'));
      const score = entryScore(local.text, local.churchie, local.kp, local.nassau, local.wolf, local.dots);
      const card = cardFor(value, playerId);
      if (score && local.status !== 'conflict' && !local.attempt?.sent && card.etag !== local.baseEtag) {
        update(key, conflictedDraft(score, card, refreshVersion, local));
      }
    }
    setRefreshVersion((previous) => previous + 1);
    setNotice(null);
    return value;
  }
  async function saveGameSettings(games: readonly RoundGameDefinition[], etag: string | null, requestId: string): Promise<GameWriteResult | null> {
    if (!round || round.eventStatus !== 'active' || !canManageRoundGames(round)) throw new EventChangedError('This round is read-only. Refresh before changing games.');
    return run(async (signal) => {
      const current = currentRound();
      if (!current || current.eventStatus !== 'active' || !canManageRoundGames(current)) throw new EventChangedError('Game permissions changed. Refresh before changing games.');
      const result = await client.saveGames(eventId, roundId, games, etag, requestId, signal);
      signal.throwIfAborted();
      accept(result.round);
      return result;
    });
  }
  async function save() {
    if (!round || !group || !hole || busy || saving.current || !canEditGroup) return;
    // A save attempt ends the undo history: Undo never reaches back across a write, sent or not.
    setUndoHistory([]);
    const plan = planGroup(round, group.playerIds, hole.number, currentDrafts.current);
    if (plan.invalid.length > 0) {
      setNotice({ kind: 'attention', message: 'Nothing sent. Check every intended entry, including Dots/Churchie counts, partner order and conflicting specials or calls. Counts must be nonnegative whole numbers; scores accept a positive number, X / X7, DNF, or blank.' });
      return;
    }
    if (plan.conflicts.length > 0) {
      for (const playerId of plan.conflicts) {
        const key = entryKey(playerId, hole.number);
        const local = currentDrafts.current.get(key);
        const score = local && entryScore(local.text, local.churchie, local.kp, local.nassau, local.wolf, local.dots);
        if (local && score && local.status !== 'conflict') update(key, conflictedDraft(score, cardFor(round, playerId), refreshVersion, local));
      }
      setNotice({ kind: 'attention', message: 'Nothing sent. Refresh saved round and review each conflict before saving this group.' });
      return;
    }
    for (const key of plan.unchanged) update(key, null);
    const currentHole = hole.number;
    const following = adjacentHole(round.layout, currentHole, 1);
    const next = following?.number === groupStartingHole(group, round.layout) ? undefined : following;
    let replacedKps: readonly ReplacedKp[] = [];
    /**
     * Last save wins: once this scorer's KP is saved, remove any other measured KP in the group,
     * such as one another scorer saved meanwhile. Unfinished cleanup is kept for a retry.
     */
    async function finishKpCleanup(saved: RoundScores, playerIds: readonly string[], holeNumber: number,
      signal: AbortSignal, onProjection: (value: RoundScores) => void): Promise<RoundScores> {
      const pending = kpCleanups.current.get(holeNumber);
      // Wait until this scorer's own measurement is the one saved; a retry finishes it.
      if (!pending || !playerIds.includes(pending.winnerId) || !winnerSaved(saved, pending)) return saved;
      const found = replacedGroupKps(saved, playerIds, pending);
      const cleanup = withReplaced(pending, found);
      setKpCleanup(holeNumber, cleanup);
      let final = saved;
      if (found.length > 0) {
        for (const entry of found) update(entryKey(entry.playerId, holeNumber), kpRemovalDraft(saved, entry.playerId, holeNumber));
        const removals = planGroup(saved, playerIds, holeNumber, currentDrafts.current);
        final = await saveGroupEntries({
          client, round: saved, holeNumber, plan: removals, signal, refreshVersion, onDraft: update, onProjection,
        });
      }
      setKpCleanup(holeNumber, null);
      replacedKps = cleanup.replaced;
      return final;
    }
    function complete(writes: number) {
      if (replacedKps.length > 0) setNotice({ kind: 'attention', message: replacedKpMessage(replacedKps, currentHole) });
      else setNotice(writes > 0 ? { kind: 'saved' } : null);
      if (screen === 'kp') return;
      if (next) { setHoleNumber(next.number); setFocusHole(next.number); }
      else setScreen('cards');
    }
    if (plan.writes.length === 0) { complete(0); return; }
    setKpCleanup(currentHole, nextKpCleanup(kpCleanups.current.get(currentHole), currentHole, plan.writes));
    saving.current = true;
    setNotice(null);
    let latest: RoundScores = round;
    let operationSignal: AbortSignal | undefined;
    try {
      const result = await run(async (signal) => {
        operationSignal = signal;
        const current = currentRound();
        if (!current || scoreAccessKey(current) !== scoreAccessKey(round)) {
          throw new EventChangedError('Score permissions or playing groups changed. Refresh and review before saving.');
        }
        const onProjection = (value: RoundScores) => { latest = value; accept(value); };
        const saved = await saveGroupEntries({
          client, round, holeNumber: currentHole, plan, signal, refreshVersion, onDraft: update, onProjection,
        });
        return finishKpCleanup(saved, group.playerIds, currentHole, signal, onProjection);
      });
      if (result && alive.current) complete(plan.writes.length);
      else if (alive.current) setNotice({ kind: 'attention', message: 'No new requests sent. Wait for the active operation or service retry delay, then retry; entries are kept on this page.' });
    } catch {
      if (!alive.current || operationSignal?.aborted) return;
      const confirmed = [...plan.targets].filter(([playerId, score]) =>
        !currentDrafts.current.has(entryKey(playerId, currentHole))
          && sameHoleScore(savedHole(cardFor(latest, playerId), currentHole), score)
          && (score.kind !== 'unplayed' || plan.writes.some((write) => write.playerId === playerId))).length;
      const remaining = group.playerIds.filter((playerId) => currentDrafts.current.has(entryKey(playerId, currentHole))).length;
      setNotice({ kind: 'attention', message: `${String(confirmed)} saved / ${String(remaining)} remaining not confirmed or need review. Stayed on hole ${String(currentHole)}. Retry only the remaining values; acknowledged changes are not sent again.` });
    } finally {
      saving.current = false;
    }
  }
  function setKpCleanup(holeNumber: number, cleanup: KpCleanup | null) {
    const next = new Map(kpCleanups.current);
    if (cleanup) next.set(holeNumber, cleanup);
    else next.delete(holeNumber);
    kpCleanups.current = next;
  }
  /** Dropping a golfer's draft also drops any KP cleanup that golfer's staged KP started. */
  function dropKpCleanupFor(playerId: string, holeNumber: number) {
    if (kpCleanups.current.get(holeNumber)?.winnerId === playerId) setKpCleanup(holeNumber, null);
  }
  function discardAll() {
    if (busy) return;
    currentDrafts.current = new Map();
    draftAccess.current = null;
    kpCleanups.current = new Map();
    setDrafts(new Map());
    setUndoHistory([]);
    setNotice(null);
  }
  function selectGroup(number: number) {
    if (busy || [...currentDrafts.current.values()].some((draft) =>
      draft.churchie !== undefined || draft.kp !== undefined || draft.nassau !== undefined || draft.wolf !== undefined || draft.dots !== undefined)) {
      setNotice({ kind: 'attention', message: 'Save or discard all unsaved scores and dots before changing groups.' });
      return;
    }
    setGroupNumber(number);
    setHoleNumber(groupHoles.current.get(number)
      ?? groupStartingHole(round?.groups.find((item) => item.number === number), round?.layout ?? []) ?? null);
    setNotice(null);
  }
  if (round?.eventStatus === 'archived' && permissions?.role !== 'owner') return <p role="alert">Archived scorecards are available to the event owner only.</p>;
  const tools = <>
    <div className="score-toolbar">
      <button aria-label="Scorecards" disabled={busy} onClick={() => { setScreen('cards'); }} aria-pressed={screen === 'cards'}>
        <ScoreActionIcon kind="cards" /><span className="score-action-label">Scorecards</span><span className="score-action-short-label" aria-hidden="true">Cards</span>
      </button>
      <button aria-label="Enter scores" disabled={busy || writeIds.length === 0 && permissions?.role !== 'owner' || accessChanged} onClick={() => {
        if (permissions?.role === 'player' && assignedGroup && assignedGroup.number !== group?.number) selectGroup(assignedGroup.number);
        setScreen('entry');
      }} aria-pressed={screen === 'entry'}>
        <ScoreActionIcon kind="entry" /><span className="score-action-label">Enter scores</span><span className="score-action-short-label" aria-hidden="true">Score</span>
      </button>
      <button aria-label="KP Competition" disabled={busy || gamesDirty} onClick={() => { setScreen('kp'); }} aria-pressed={screen === 'kp'}>KP</button>
      <button aria-label="Games" disabled={busy} onClick={() => { setScreen('games'); }} aria-pressed={screen === 'games'}>
        <ScoreActionIcon kind="games" /><span className="score-action-label">Games</span><span className="score-action-short-label" aria-hidden="true">Games</span>
      </button>
      <button aria-label="Leaderboard" disabled={busy} onClick={() => { setScreen('leaderboard'); }} aria-pressed={screen === 'leaderboard'}>
        <ScoreActionIcon kind="leaderboard" /><span className="score-action-label">Leaderboard</span><span className="score-action-short-label" aria-hidden="true">Board</span>
      </button>
      {(screen !== 'entry' || !group || !hole) && <button aria-label="Refresh saved round" title="Refresh saved round" disabled={busy} onClick={() => {
        void refreshSavedRound().catch(() => undefined);
      }}><ScoreActionIcon kind="refresh" /><span className="score-action-label">Refresh</span></button>}
    </div>
    {overviewHref !== null && <a href={overviewHref ?? `#overview?event=${encodeURIComponent(eventId)}`}>Back to event overview</a>}
    {roundTools}
    {permissions?.role === 'player' && assignedGroup && <HowThisWorks summary={`Your group: Group ${String(assignedGroup.number)}`}>
      <p>You can view every group; enter scores only for your assigned group.</p>
    </HowThisWorks>}
    {permissions?.role === 'tester' && <HowThisWorks summary="Tester link: score any group">
      <p>Enter scores for any saved playing group in this event. Game settings are read-only.</p>
    </HowThisWorks>}
    {round && writeIds.length === 0 && <p>Read-only scorecards and results. Score entry is not available for this round.</p>}
    {accessChanged && <button disabled={busy} onClick={() => { setScreen('entry'); }}>Review unsaved scores</button>}
  </>;
  const connection = (busy || stale) && <p className="score-connection" role="status">
    {busy ? 'Contacting score service…' : 'Saved data may be stale — refresh to review.'}
  </p>;
  const needsAttention = !!error || stale || accessChanged || notice?.kind === 'attention'
    || [...drafts.values()].some((draft) => draft.status === 'failed' || draft.status === 'conflict');
  const feedbackState: ScoreFeedbackState = needsAttention ? 'attention' : drafts.size > 0 ? 'unsaved'
    : notice?.kind === 'saved' ? 'saved' : 'idle';
  const legacyStringRules = round?.stringRulesVersion !== 2 && round?.games?.configuration.games.some((game) =>
    (game.kind === 'dots' || game.kind === 'churchy' && game.version === 3)
      && game.specials.some((special) => special.kind === 'string'));
  const legacyCategorySweeps = round?.dotsCategorySweepsVersion !== 1 && round?.games?.configuration.games.some((game) =>
    game.kind === 'dots' && game.specials.some((special) => special.kind === 'long-drive')
      && game.specials.some((special) => special.kind === 'blue-plate'));
  return <section ref={entryRegion} tabIndex={-1} aria-label="Round scores" className="owner-scores" data-round-tone={roundTone}>
    {/* Review items are organizer work; golfers never need to act on them. */}
    {round && permissions?.role === 'owner' && <EventReviewBanner notices={roundReviewNotices(round, round.roundName)} />}
    <h1>Round scores</h1>
    {roundPicker && <RoundAccent className="score-round-picker" tone={roundTone}>{roundPicker}</RoundAccent>}
    {tools}
    {legacyStringRules && <p role="note">This round uses previous String calculations. Updated rules are not available in this app version.</p>}
    {legacyCategorySweeps && <p role="note">Automatic Long Drive + Blue Plate category sweeps are not available in this app version.</p>}
    {accessChanged && <p role="alert">Score permissions or playing groups changed. Your drafts are retained for review only. Discard them before starting new entries.</p>}
    {screen !== 'entry' && connection}
    {error && <p role="alert">{error} {round ? 'Unconfirmed entries are kept on this page.' : 'Private score data is not displayed.'}</p>}
    {gamesDirty && screen !== 'games' && <p className="score-notice" role="status">Unsaved game settings. Open Games to save or cancel them.</p>}
    {screen === 'cards' && round && drafts.size > 0 && <p className="score-notice" role="status">
      {drafts.size} unsaved {drafts.size === 1 ? 'score is' : 'scores are'} not included in this card. Return to Enter scores to save or review them.
    </p>}
    {screen === 'leaderboard' && drafts.size > 0 && <p className="score-notice" role="status">
      Unsaved score entries are not included in this leaderboard. Return to Enter scores to save or review them.
    </p>}
    {!round && !error && <p>Loading scorecards…</p>}
    {round && <>
      {(!group || !hole) && <section aria-label="Choose scoring place">
        <p role="alert">Your scoring place is no longer available in this saved round. Select a valid group and hole before entering scores. No scores have been moved to another place.</p>
        <label>View group<select value={group?.number ?? ''} disabled={busy} onChange={(event) => { setGroupNumber(Number(event.target.value)); }}>
          <option value="" disabled>Choose a group</option>
          {round.groups.map((item) => <option key={item.number} value={item.number}>Group {item.number}</option>)}
        </select></label>
        <label>Jump to hole<select value={hole?.number ?? ''} disabled={busy} onChange={(event) => { setHoleNumber(Number(event.target.value)); }}>
          <option value="" disabled>Choose a hole</option>
          {round.layout.map((item) => <option key={item.number} value={item.number}>Hole {item.number}</option>)}
        </select></label>
      </section>}
      {screen === 'entry' && <p className="score-context">{round.roundName} · {round.courseName} / {(round.playerTees?.length ?? 0) > 0 ? 'Default tee: ' : ''}{round.teeName}
        {(round.playerTees?.length ?? 0) > 0 && ' · Personal tees assigned'}</p>}
      {screen === 'entry' && !canEditGroup && writeIds.length > 0 && !accessChanged && <p>This playing group is read-only. Select your assigned playing group to enter scores.</p>}
      {round.eventStatus === 'archived' && <p role="status">Archived event: owner read-only. Drafts cannot be saved.</p>}
      {screen === 'entry' && group && hole && <GroupHoleEntry groups={round.groups} groupNumber={group.number} layout={round.layout} hole={hole}
        beforeScores={group.playerIds[0] && <RoundGameHoleControls round={round} groupNumber={group.number} holeNumber={hole.number} placement="before"
          playerScores={localPlayerScores}
          onSixesChange={(records) => { editMatch({ sixes: records }); }}
          saved={savedHole(cardFor(round, group.playerIds[0]), hole.number)}
          draft={drafts.get(entryKey(group.playerIds[0], hole.number))}
          disabled={busy || !canEditGroup || drafts.get(entryKey(group.playerIds[0], hole.number))?.status === 'conflict'}
          onNassauChange={(records) => { editMatch({ nassau: records }); }}
          onSpecialDotsChange={(records) => { editMatch({ dots: records }); }}
          onChurchieChange={(record) => { if (group.playerIds[0]) editDots(group.playerIds[0], record); }}
          onWolfChange={(records) => { editMatch({ wolf: records }); }} />}
        playerGameControls={(playerId) => group.playerIds[0] && <RoundGameHoleControls round={round} groupNumber={group.number}
          playerScores={localPlayerScores}
          holeNumber={hole.number} playerId={playerId} saved={savedHole(cardFor(round, group.playerIds[0]), hole.number)}
          playerScore={parseScoreEntry(drafts.get(entryKey(playerId, hole.number))?.text
            ?? scoreEntryText(savedHole(cardFor(round, playerId), hole.number)))}
          draft={drafts.get(entryKey(group.playerIds[0], hole.number))}
          disabled={busy || !canEditGroup || drafts.get(entryKey(group.playerIds[0], hole.number))?.status === 'conflict'}
          onNassauChange={(records) => { editMatch({ nassau: records }); }}
          onSpecialDotsChange={(records) => { editMatch({ dots: records }); }}
          onChurchieChange={(record) => { if (group.playerIds[0]) editDots(group.playerIds[0], record); }}
          onWolfChange={(records) => { editMatch({ wolf: records }); }} />}
        scoresPreview={group.playerIds[0] && <RoundGameHoleControls round={round} groupNumber={group.number}
          holeNumber={hole.number} placement="preview" playerScores={localPlayerScores}
          saved={savedHole(cardFor(round, group.playerIds[0]), hole.number)}
          draft={drafts.get(entryKey(group.playerIds[0], hole.number))} disabled={true}
          onNassauChange={() => undefined} onWolfChange={() => undefined} />}
        gameControls={group.playerIds[0] && <RoundGameHoleControls round={round} groupNumber={group.number} holeNumber={hole.number} placement="other"
          playerScores={localPlayerScores}
          saved={savedHole(cardFor(round, group.playerIds[0]), hole.number)}
          draft={drafts.get(entryKey(group.playerIds[0], hole.number))}
          disabled={busy || !canEditGroup || drafts.get(entryKey(group.playerIds[0], hole.number))?.status === 'conflict'}
          onNassauChange={(records) => { editMatch({ nassau: records }); }}
          onSpecialDotsChange={(records) => { editMatch({ dots: records }); }}
          onChurchieChange={(record) => { if (group.playerIds[0]) editDots(group.playerIds[0], record); }}
          onWolfChange={(records) => { editMatch({ wolf: records }); }} />}
        kpEligible={kpEligibleHole(round, hole.par)}
        afterHole={afterHoleStep(round, group, { number: hole.number, par: hole.par,
          kpEligible: kpEligibleHole(round, hole.par), claimedBy: claimedOnHole(round, group, hole.number,
            group.playerIds[0] ? drafts.get(entryKey(group.playerIds[0], hole.number)) : undefined) })}
        kpClosed={round.kp?.status === 'closed'}
        kpReopenable={canToggleKpEntries(round)}
        onKpEdit={editKp}
        churchie={round.churchyEnabled === true ? round.games?.configuration.games.find((game) =>
          game.kind === 'churchy' && game.groupNumber === group.number && group.playerIds.length === 4
          && game.playerIds.every((id) => group.playerIds.includes(id))) : undefined}
        gameEtag={round.games?.configuration.etag ?? null}
        onDotsEdit={editDots}
        churchieV2Supported={round.churchyRulesVersions?.includes(2) === true}
        sides={holeSides(round, group.number, hole.number, stagedSides(drafts, group.playerIds[0], hole.number))}
        undoAvailable={undoHistory.at(-1)?.place === undoPlace(group.number, hole.number)}
        onUndo={undoSpecials}
        onStepChange={specialsStepChanged} onOtherOpenChange={otherSheetChanged}
        rows={group.playerIds.map((playerId) => {
          const card = cardFor(round, playerId);
          const local = drafts.get(entryKey(playerId, hole.number));
          const personal = scorecardTee(round, playerId);
          const playerHole = scorecardHoles(round, playerId).find((item) => item.number === hole.number);
          const courseHandicap = round.courseHandicaps?.find((entry) => entry.playerId === playerId);
          const churchieGame = round.churchyEnabled === true ? round.games?.configuration.games.find((game) =>
            game.kind === 'churchy' && game.groupNumber === group.number && game.playerIds.includes(playerId)) : undefined;
          const churchiePlayer = churchieGame ? round.games?.results.find((result) =>
            result.gameId === churchieGame.id)?.players.find((player) => player.playerId === playerId) : undefined;
          const groupLowGame = round.games?.configuration.games.some((game) =>
            game.kind === 'dots' ? game.groupNumber === group.number && game.highLow?.handicapRule === 'group-low-v1'
            : game.basis === 'net' && game.handicapRule === 'group-low-v1'
            && (game.kind === 'churchy' || game.kind === 'wolf' || game.kind === 'nassau' || game.kind === 'match-play'
              || game.kind === 'nines' || game.kind === 'sixes' ? game.groupNumber === group.number : true));
          const relative = groupLowGame ? gameHandicap('group-low-v1', playerId,
            round.courseHandicaps?.map((entry) => ({ playerId: entry.playerId,
              handicap: entry.courseHandicap ?? entry.unavailableReason ?? null })) ?? [], round.groups) : null;
          const anchorId = group.playerIds[0] ?? playerId;
          const specialsHeld = heldDotsSpecials(round, group.number, playerId,
            drafts.get(entryKey(anchorId, hole.number))?.dots, savedHole(cardFor(round, anchorId), hole.number).dots);
          return {
            playerId, displayName: card.displayName, saved: savedHole(card, hole.number),
            ...(specialsHeld === undefined ? {} : { specialsHeld }),
            holeStrokes: holeStrokeSummary(holeStrokeGames(round, playerId, hole.number)),
            netGames: (round.games?.configuration.games ?? []).filter((game) =>
              game.kind === 'dots' && game.highLow !== undefined && game.groupNumber === group.number
              && game.playerIds.includes(playerId)).map((game) => ({ name: game.name,
                strokesReceived: round.games?.results.find((result) => result.gameId === game.id)?.dotsHighLow?.players
                  .find((player) => player.playerId === playerId)?.holes.find((entry) => entry.number === hole.number)?.strokesReceived ?? null })),
            grossProgress: savedGrossProgress(card, scorecardHoles(round, playerId)),
            ...(groupLowGame ? { strokesOff: typeof relative === 'number' ? relative : null }
              : churchiePlayer && churchieGame?.kind === 'churchy' && churchieGame.handicapRule === undefined
                ? { strokesOff: churchiePlayer.playingHandicap } : {}),
            ...(courseHandicap ? { courseHandicap } : {}),
            ...(playerHole ? { hole: playerHole } : {}),
            ...((round.playerTees?.length ?? 0) > 0 ? {
              teeLabel: `${personal?.name ?? round.teeName} / ${personal?.category ?? round.teeCategory} · ${personal ? 'personal' : 'default'} tee`,
            } : {}),
            ...(local ? { draft: local } : {}),
            canReview: local?.conflictAt !== undefined && refreshVersion > local.conflictAt,
          };
        })} busy={busy} readOnly={!canEditGroup} unsavedCount={drafts.size} focusHole={focusHole}
        feedbackState={feedbackState}
        onGroupChange={selectGroup}
        onHoleChange={(number) => {
          if ([...currentDrafts.current.values()].some((draft) =>
            draft.churchie !== undefined || draft.kp !== undefined || draft.nassau !== undefined || draft.wolf !== undefined || draft.dots !== undefined)) {
            setNotice({ kind: 'attention', message: 'Save or discard unsaved scores and game choices before changing holes.' });
          }
          else { setHoleNumber(number); setNotice(null); }
        }} onEdit={edit} onReview={review}
        onDiscard={(playerId) => { dropKpCleanupFor(playerId, hole.number); update(entryKey(playerId, hole.number), null); }}
        onDiscardAll={discardAll}
        onRefresh={() => { void refreshSavedRound().catch(() => undefined); }}
        onSave={() => { void save(); }} />}
      {group && <div hidden={screen !== 'cards'}>
        <SavedScorecards round={round} groupNumber={group.number} busy={busy}
          onGroupChange={selectGroup} onEnterScores={() => { setScreen('entry'); }} />
      </div>}
      {group && hole && <div hidden={screen !== 'kp'}><KpPanel round={round} busy={busy} dirty={drafts.size > 0} groupNumber={group.number} holeNumber={hole.number}
        onGroup={selectGroup} onHole={(number) => { if (!busy && drafts.size === 0) setHoleNumber(number); }}
        onEdit={editKp} onSave={() => { void save(); }} onDiscard={discardAll} onManage={saveKpSettings}
        draftFor={(playerId) => {
          const draft = drafts.get(entryKey(playerId, hole.number));
          const savedValue = savedHole(cardFor(round, playerId), hole.number).kp;
          return { value: draft?.kp !== undefined ? draft.kp : savedValue, savedValue, dirty: draft?.kp !== undefined,
            conflict: draft?.status === 'conflict', canReview: draft?.status === 'conflict' && draft.conflictAt !== undefined && refreshVersion > draft.conflictAt };
        }} onReview={review} onUseSaved={(playerId) => {
          if (busy) return;
          dropKpCleanupFor(playerId, hole.number);
          update(entryKey(playerId, hole.number), null);
        }}
        onPendingChange={setKpDirty} /></div>}
      <div hidden={screen !== 'games'}>
        <RoundGamesPanel round={round} defaultGroupNumber={group?.number} busy={busy} onDirtyChange={gameDirtyChanged} presetStore={presetStore}
          onSave={saveGameSettings} onRefresh={refreshSavedRound} editHref={gamesEditLink(round, gamesEditHref)}
          editBlocked={busy || drafts.size > 0 || kpDirty} />
      </div>
      <div hidden={screen !== 'leaderboard'}>
        <RoundLeaderboard round={round} busy={busy} onManageGames={() => { setScreen('games'); }} />
      </div>
    </>}
    {notice?.kind === 'attention' && <p className="score-notice" role="status">{notice.message}</p>}
    <span className="score-indicator-label" role="status" aria-live="polite"
      aria-label={screen !== 'entry' && notice?.kind === 'saved' ? 'Scores saved' : undefined}>
      {screen !== 'entry' && notice?.kind === 'saved' ? 'Scores saved' : ''}
    </span>
    {(screen !== 'entry' || !group || !hole) && drafts.size > 0 && <button disabled={busy} onClick={discardAll}>Discard unsaved scores</button>}
  </section>;
}

/** KP is entered on par 3s while the round plays it and its calculation is available. */
/**
 * Golfers holding a counted Dots or Churchie v3 special or call on this hole, saved or staged. Group records live on
 * the group's first card, so that card and its draft are the only places read.
 */
/** One specials change in a draft, kept so Undo can put that draft back exactly as it was. */
interface UndoEntry {
  /** The group and hole the change was made on, as "group:hole"; Undo works only there. */
  readonly place: string;
  /** Entries from one action share a batch, and one Undo reverses them together. */
  readonly batch: number;
  readonly key: string;
  /** The draft before the change; undefined when there was none. */
  readonly previous: HoleDraft | undefined;
}

function undoPlace(groupNumber: number, holeNumber: number): string {
  return `${String(groupNumber)}:${String(holeNumber)}`;
}

/** The group-first card's staged records on this hole, so an unsaved partner order shows in the sides pill. */
function stagedSides(drafts: ReadonlyMap<string, HoleDraft>, anchorId: string | undefined,
  holeNumber: number): StagedSideRecords {
  if (anchorId === undefined) return {};
  const draft = drafts.get(entryKey(anchorId, holeNumber));
  const churchie = draft?.churchie?.version === 3 ? draft.churchie : undefined;
  return { dots: draft?.dots, churchie };
}

function claimedOnHole(round: RoundScores, group: RoundGroup, holeNumber: number,
  draft: HoleDraft | undefined): ReadonlySet<string> {
  const firstPlayerId = group.playerIds[0];
  if (!firstPlayerId) return new Set();
  const saved = savedHole(cardFor(round, firstPlayerId), holeNumber);
  const savedChurchie = saved.churchy?.version === 3 ? saved.churchy : undefined;
  const stagedChurchie = draft?.churchie?.version === 3 ? draft.churchie : undefined;
  return countedClaimHolders(round, group.number,
    [...saved.dots ?? [], ...draft?.dots ?? [], savedChurchie, stagedChurchie]);
}

function kpEligibleHole(round: RoundScores, par: number): boolean {
  return round.kpEnabled === true && calculateKp(round).status !== 'unavailable' && par === 3;
}
