import { useEffect, useRef, useState } from 'react';
import { ninesGroupMatches, ninesPlayerCount } from '../../domain/nines';
import { sixesGroupMatches } from '../../domain/sixes';
import { linkedNinesGame, linkedSixesGame } from '../../domain/linked-dots';
import { linkedNassauGame } from '../../domain/nassau-dots';
import type { DotsGameDefinition } from '../../domain/dots';
import type { InternalGameSettlement } from '../../domain/dot-settlement';
import { needsUpdatedGameCalculations } from '../../contracts/game-calculations';
import { EventChangedError } from '../../client/events';
import type { DotPresetStore } from '../../client/dot-presets';
import type { GameTemplateLibrary } from './template-library';
import type { LoadTemplates } from './use-saved-templates';
import type { QuickRoundGameTemplate } from '../../domain/game-templates';
import type { RoundGameDefinition } from '../../domain/games';
import { changesSkinsCarryRules, maximumGamesPerRound, sameGameDefinitions, visibleGames } from '../../domain/games';
import type { GameWriteResult, RoundScores } from '../../domain/scoring';
import { scorePermissions, supportsDotsSpecials, supportsIndividualDotsPlayerCount, supportsRoundGame, supportsDotsGameRules } from '../../domain/scoring';
import type { GameDraft } from './game-draft';
import { buildGame, defaultGameGroup, dotsDraftProblem, draftFromGame, newGameDraft, ninesDraftProblem, replaceGame, setGameKind,
  sixesDraftProblem, sixesGameName } from './game-draft';
import { GameResults } from './GameResults';
import { GameSettings } from './GameSettings';
import { startingDots } from './game-templates';
import { canDeleteGame, canManageAllRoundGames, canManageGame, canManageRoundGames } from './game-permissions';
import { hasEditableHandicapAfterScoring } from '../../domain/game-money';
import { allowedAfterScoring, identicalGameLists, lockedAfterScoringMessage, scoredChangeProblem, scoredSettingsSupported,
  scoredEditSupport, scoredGamesHint, scoredOrderPending, withSavedSidesVersion, withSavedOrder, currentPartnerOrder, currentWolfOrder }
  from './scored-game-settings';
import { gamesAfterDeleting, linkedDotsGames } from './game-deletion';
import type { WolfOrderReceipt } from '../../domain/wolf';
import { InternalSettlement } from '../dots';
import type { NassauDotsLink } from '../dots';
import { gameDisplayName } from './game-presentation';
import { dotsSpecialCatalog } from '../../domain/dots';
import { hasCustomChurchieName } from '../../contracts/churchie-names';
import { hasGameHandicapRules } from '../../contracts/game-handicaps';
import { skinsCarryCircuit } from '../../domain/round-navigation';
import { SaveTemplatePrompt } from './SaveTemplatePrompt';
import './games.css';
import { dotsPlayedHoles } from '../dots/dots-pending-notes';

export interface RoundGamesPanelProps {
  readonly round: RoundScores;
  readonly busy: boolean;
  readonly onDirtyChange: (dirty: boolean) => void;
  readonly onSave: (games: readonly RoundGameDefinition[], etag: string | null, requestId: string) => Promise<GameWriteResult | null>;
  readonly onRefresh: () => Promise<RoundScores | null>;
  readonly presetStore?: DotPresetStore | undefined;
  /** The signed-in organizer's saved game templates; absent for visitors. */
  readonly templateLibrary?: GameTemplateLibrary | undefined;
  /** Reads the templates shared with Quick rounds; offered only when the round advertises them. */
  readonly sharedTemplates?: LoadTemplates<QuickRoundGameTemplate> | undefined;
  readonly initialAdd?: boolean;
  readonly defaultGroupNumber?: number | undefined;
  /**
   * Where games are changed instead, such as the setup Games step. When set, this panel lists the saved games and
   * their results read-only, with an Edit games link.
   */
  readonly editHref?: string | undefined;
  /** Unsaved or in-flight score work that leaving for the Games step would lose; the Edit games link waits for it. */
  readonly editBlocked?: boolean | undefined;
}

interface Attempt {
  readonly games: readonly RoundGameDefinition[];
  readonly etag: string | null;
  readonly id: string;
}

/** A delete that has been sent; a retry reuses it so the API sees one request. */
interface Deletion extends Attempt {
  readonly gameId: string;
}

interface Editor {
  readonly draft: GameDraft;
  readonly base: readonly RoundGameDefinition[];
  readonly etag: string | null;
  readonly attempt: Attempt | null;
  readonly conflict: boolean;
  readonly latest: RoundScores | null;
  readonly roster: RoundScores['cards'];
  readonly context: RoundScores;
}

/**
 * Dots plays the golfers of one saved group: all of them, or, when linked to a Nassau, the Nassau's golfers, who
 * may be only part of it (singles in a foursome).
 */
function dotsGolfersAllowed(game: DotsGameDefinition, groupPlayerIds: readonly string[]): boolean {
  if (game.mode === 'linked' && game.nassauDotPrice !== undefined) {
    return game.playerIds.length >= 2 && game.playerIds.every((id) => groupPlayerIds.includes(id));
  }
  return game.playerIds.length === groupPlayerIds.length && dotsGroupSizeAllowed(game, groupPlayerIds.length);
}

/** True when a Nassau save plays other golfers than the saved Nassau, not only new sides for the same ones. */
function changesNassauGolfers(previous: RoundGameDefinition | undefined, next: RoundGameDefinition): boolean {
  if (previous?.kind !== 'nassau' || next.kind !== 'nassau') return false;
  const golfers = (game: typeof previous) => game.sides.flatMap((side) => side.playerIds).sort().join('|');
  return golfers(previous) !== golfers(next);
}

/** Dots needs its whole saved group: 1–4 alone, a foursome with partners, or a Nines trio when linked. */
function dotsGroupSizeAllowed(game: DotsGameDefinition, groupSize: number): boolean {
  if (game.mode === 'individual') return groupSize >= 1 && groupSize <= 4;
  if (game.mode === 'linked' && groupSize === ninesPlayerCount) return true;
  return groupSize === 4;
}

/** A valid link from this Dots game to an earned Wolf (version 2) game in the same foursome. */
function linksToEarnedWolf(game: DotsGameDefinition, peers: readonly RoundGameDefinition[]): boolean {
  return peers.some((peer) => peer.kind === 'wolf' && peer.version === 2 && peer.id === game.linkedGameId
    && peer.groupNumber === game.groupNumber && peer.playerIds.every((id) => game.playerIds.includes(id)));
}

/** Labels for the two sources of a combined settlement, named after its base game. */
function settlementSourceLabels(settlement: InternalGameSettlement,
  games: readonly RoundGameDefinition[]): readonly [string, string] {
  if (settlement.gameIds.length !== 2) return ['Base', 'Specials'];
  const base = games.find((game) => game.id === settlement.gameIds[0]);
  if (base?.kind === 'nines') return ['Nines', 'Dots'];
  if (base?.kind === 'sixes') return [sixesGameName(base.rotationHoles), 'Dots'];
  return ['Wolf', 'Dots'];
}

/** The Nassau behind a Nassau-linked Dots settlement (undefined Nassau while the link is invalid), else undefined. */
function nassauDotsLink(settlement: InternalGameSettlement, games: readonly RoundGameDefinition[],
  round: RoundScores): NassauDotsLink | undefined {
  if (settlement.gameIds.length !== 1) return undefined;
  const dots = games.find((game) => game.id === settlement.gameIds[0]);
  if (dots?.kind !== 'dots' || dots.mode !== 'linked' || dots.nassauDotPrice === undefined) return undefined;
  return { nassau: linkedNassauGame(dots, games, round.groups) };
}

/** Nines and Sixes settle points; Wolf and Dots settle dots. */
function settlementUnit(settlement: InternalGameSettlement, games: readonly RoundGameDefinition[]): 'points' | 'dots' {
  const pointGames = games.filter((game) => game.kind === 'nines' || game.kind === 'sixes');
  return pointGames.some((game) => settlement.gameIds.includes(game.id)) ? 'points' : 'dots';
}

/**
 * The draft for a saved game. A scored earned Wolf or Sixes game lists its golfers in its current order, which
 * may be the order chosen on the group's first hole rather than the saved player order.
 */
/** A Wolf game's rotation for its results card; undefined for every other game. */
function wolfOrderFor(game: RoundGameDefinition, round: RoundScores): WolfOrderReceipt | null | undefined {
  if (game.kind !== 'wolf') return undefined;
  return currentWolfOrder(game, round);
}

function savedGameDraft(round: RoundScores, game: RoundGameDefinition): GameDraft {
  const draft = draftFromGame(game);
  const order = round.setupLocked ? currentPartnerOrder(game, round) : null;
  if (!order) return draft;
  if (game.kind === 'wolf' && game.version === 2) return { ...draft, wolfPlayers: order };
  if (game.kind === 'sixes') return { ...draft, sixesPlayers: order };
  if (game.kind === 'dots') return { ...draft, dotsPlayers: order, dotsPlayerIds: order };
  if (game.kind === 'churchy') return { ...draft, churchiePlayers: order };
  return draft;
}

/** A new game's draft: Stableford for anyone who manages every game, Dots for a group that may only add its own. */
function newRoundGameDraft(round: RoundScores, defaultGroupNumber: number | undefined): GameDraft {
  if (canManageAllRoundGames(round)) return newGameDraft(round.gameHandicapRules === 1);
  const playerCounts = [1, 2, 3, 4].filter((count) => supportsIndividualDotsPlayerCount(round, count));
  const dots = defaultGameGroup(setGameKind(newGameDraft(), 'dots', round.cards.length), round.groups, playerCounts,
    defaultGroupNumber);
  return startingDots(dots, {
    dotsSpecialKinds: dotsSpecialCatalog.map((special) => special.kind)
      .filter((kind) => supportsDotsSpecials(round, [{ kind, units: 1 }])),
    dotsManualSweepSupported: round.dotsManualSweep === true,
  });
}

function createEditor(round: RoundScores, game?: RoundGameDefinition, defaultGroupNumber?: number): Editor {
  const draft = game ? savedGameDraft(round, game) : newRoundGameDraft(round, defaultGroupNumber);
  return {
    draft, base: round.games?.configuration.games ?? [], etag: round.games?.configuration.etag ?? null,
    attempt: null, conflict: false, latest: null, roster: round.cards, context: round,
  };
}

export function RoundGamesPanel({ round, busy, onDirtyChange, onSave, onRefresh, presetStore, templateLibrary, sharedTemplates, initialAdd, defaultGroupNumber,
  editHref, editBlocked }: RoundGamesPanelProps) {
  const accessKey = JSON.stringify([scorePermissions(round), round.quickRound === true]);
  const [initial, setInitial] = useState(() => ({ accessKey, add: initialAdd === true }));
  if (initial.accessKey !== accessKey) setInitial({ accessKey, add: false });
  if (round.eventStatus === 'archived' && scorePermissions(round).role !== 'owner') return <p role="alert">Archived game results are available to the event owner only.</p>;
  return <RoundGamesController key={accessKey} round={round} busy={busy}
    onDirtyChange={onDirtyChange} onSave={onSave} onRefresh={onRefresh} presetStore={presetStore}
    templateLibrary={templateLibrary} sharedTemplates={sharedTemplates}
    initialAdd={initial.accessKey === accessKey && initial.add} defaultGroupNumber={defaultGroupNumber} editHref={editHref}
    editBlocked={editBlocked} />;
}

function RoundGamesController({ round, busy, onDirtyChange, onSave, onRefresh, presetStore, templateLibrary, sharedTemplates, initialAdd = false, defaultGroupNumber,
  editHref, editBlocked = false }: RoundGamesPanelProps) {
  const readOnly = editHref !== undefined;
  // A new game just saved, offered as a template until dismissed or another editor opens.
  const [templateOffer, setTemplateOffer] = useState<RoundGameDefinition | null>(null);
  // While its template write is pending, the offer stays: opening another editor would drop its outcome.
  const [templateSaving, setTemplateSaving] = useState(false);
  // Read by the dirty reports, so a settling editor or delete cannot clear the guard a template write needs.
  const templatePending = useRef(false);
  const [editor, setEditor] = useState<Editor | null>(() =>
    initialAdd && !readOnly && !busy && round.eventStatus !== 'archived' && canManageRoundGames(round)
      && (round.games?.configuration.games.length ?? 0) < maximumGamesPerRound ? createEditor(round, undefined, defaultGroupNumber) : null);
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  // The attempt is recorded before its request goes out, so "Retry save" waits until that request has ended.
  const [saving, setSaving] = useState(false);
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const inFlight = useRef(false);
  const dirtyCallback = useRef(onDirtyChange);
  const initiallyEditing = useRef(editor !== null);
  // Outside act React can draw this panel a task before running its effects, so a fast first tap can
  // report before the mount effect does. The mount report then repeats that latest state instead of
  // the starting one; StrictMode's extra cleanup reports false in between, so skipping is not enough.
  const latestReport = useRef<boolean | null>(null);
  const games = round.games?.configuration.games ?? [];
  const archived = round.eventStatus === 'archived';
  const editingRound = editor?.latest ?? editor?.context ?? round;
  const canManage = !readOnly && canManageRoundGames(round) && (!editor?.latest || canManageRoundGames(editor.latest));
  const disabled = busy || working || archived || !canManage;
  // A pending delete blocks every other game change until it is settled.
  // A pending delete or template write blocks every other game change until it is settled.
  const changesBlocked = disabled || deletion !== null || templateSaving;
  const editorShown = editor !== null && canManage && (editor.draft.kind !== 'churchy' || round.churchyEnabled === true);
  const draftGame = editor ? buildGame(editor.draft, editor.roster.map((card) => card.playerId)) : null;
  const sweepDefinitions = [...(editor?.base ?? []), ...(draftGame ? [draftGame] : [])];
  const unsupportedSweep = sweepDefinitions.some((game) => game.kind === 'dots' && game.sweepRule === 'manual-v1')
    && (round.dotsManualSweep !== true || editingRound.dotsManualSweep !== true)
    || sweepDefinitions.some((game) => game.kind === 'wolf' && game.version === 2 && game.highLowSweep === true)
      && (round.wolfHighLowSweep !== true || editingRound.wolfHighLowSweep !== true);
  const unsupportedWolfOrder = sweepDefinitions.some((game) => game.kind === 'wolf' && game.orderMode !== undefined)
    && (round.wolfOrderVersion !== 1 || editingRound.wolfOrderVersion !== 1);
  const unsupportedDotsRules = sweepDefinitions.some((game) => game.kind === 'dots'
    && (!supportsDotsGameRules(round, game) || !supportsDotsGameRules(editingRound, game)));

  useEffect(() => { dirtyCallback.current = onDirtyChange; }, [onDirtyChange]);

  /** Tells the parent whether unsaved game work is open, so it can guard leaving the step. */
  function reportDirty(dirty: boolean) {
    latestReport.current = dirty;
    onDirtyChange(dirty || templatePending.current);
  }

  /** A pending template write guards leaving the step too, combined with the editor and delete state. */
  function reportTemplateSaving(pending: boolean) {
    templatePending.current = pending;
    setTemplateSaving(pending);
    onDirtyChange(pending || (latestReport.current ?? initiallyEditing.current));
  }

  const pendingGameSaved = deletion === null || games.some((game) => game.id === deletion.gameId);
  useEffect(() => {
    // A refresh showing the game gone settles the pending delete: retrying it would only conflict.
    if (pendingGameSaved || working) return;
    setDeletion(null);
    setMessage('The game is no longer in the saved games.');
    // Effects read the callback from its ref, so this one need not rerun when the parent passes a new one.
    latestReport.current = false;
    dirtyCallback.current(templatePending.current);
  }, [pendingGameSaved, working]);
  useEffect(() => {
    // Report the starting state either way: a parent that opened this panel may have marked games dirty already.
    // A first tap that beat this effect has reported a newer state, so that one is repeated.
    dirtyCallback.current(latestReport.current ?? initiallyEditing.current);
    return () => { dirtyCallback.current(false); };
  }, []);

  function open(game?: RoundGameDefinition) {
    if (changesBlocked || editor || !game && games.length >= maximumGamesPerRound) return;
    setTemplateOffer(null);
    if (game && !canManageGame(round, game)) return;
    if (game && !supportsRoundGame(round, game.kind ?? 'stableford')) return;
    if (game?.kind === 'churchy' && round.churchyEnabled !== true) return;
    reportDirty(true);
    setMessage('');
    setEditor(createEditor(round, game, defaultGroupNumber));
  }

  function change(draft: GameDraft) {
    if (!editor || disabled) return;
    setEditor({ ...editor, draft, attempt: null });
    if (!editor.conflict) setMessage('');
  }

  async function save() {
    if (!editor || disabled || editor.conflict || inFlight.current) return;
    if (!supportsRoundGame(round, editor.draft.kind ?? 'stableford') || !supportsRoundGame(editingRound, editor.draft.kind ?? 'stableford')) {
      setMessage('Editing this game is temporarily unavailable in this app version. Your draft is retained.');
      return;
    }
    if (editor.draft.kind === 'churchy' && round.churchyEnabled !== true) {
      setMessage('Churchie disabled. Cancel editing and refresh; ordinary scores and other games remain available.');
      return;
    }
    const previousGame = editor.base.find((entry) => entry.id === editor.draft.id);
    const scoredLocked = round.setupLocked || editingRound.setupLocked;
    const built = buildGame(editor.draft, editor.roster.map((card) => card.playerId));
    const withSides = built && withSavedSidesVersion(previousGame, built, scoredLocked);
    const game = withSides && withSavedOrder(previousGame, withSides, editingRound, scoredLocked);
    const lockedMoneyGame = editor.draft.kind === 'nassau' || editor.draft.kind === 'match-play'
      || editor.draft.kind === 'wolf' || editor.draft.kind === 'dots' || editor.draft.kind === 'nines'
      || editor.draft.kind === 'sixes';
    // After the first saved score, a money game may only change its stake, specials and handicap rule. A draft
    // that does not build (an invalid dollar amount, say) skips this check so the validation message below can explain it.
    const support = scoredEditSupport(round, editingRound);
    const settingsSupported = support.settings;
    const changeAllowed = game !== null && previousGame !== undefined && allowedAfterScoring(previousGame, game, support);
    if (game !== null && scoredLocked && lockedMoneyGame && !changeAllowed) {
      setMessage(lockedAfterScoringMessage(support));
      return;
    }
    const scoredProblem = game !== null && scoredLocked && previousGame !== undefined
      ? scoredChangeProblem(previousGame, game, editingRound) : null;
    if (scoredProblem) {
      setMessage(scoredProblem);
      return;
    }
    if (game && hasGameHandicapRules(game)
      && (round.gameHandicapRules !== 1 || editingRound.gameHandicapRules !== 1)) {
      setMessage('These handicap or carry options are temporarily unavailable in this app version. Your draft is retained.');
      return;
    }
    if (game && needsUpdatedGameCalculations(editingRound, [game], true)
      && editingRound.gameCalculationsVersion !== 2) {
      setEditor({ ...editor, conflict: true });
      setMessage('This game cannot be saved until the app update is available. Your changes are kept. Use Refresh latest settings to check again.');
      return;
    }
    const previousRule = previousGame && 'handicapRule' in previousGame ? previousGame.handicapRule : undefined;
    const ruleEditable = previousGame !== undefined && hasEditableHandicapAfterScoring(previousGame)
      && settingsSupported;
    if (game && (round.setupLocked || editingRound.setupLocked)
      && (('handicapRule' in game ? game.handicapRule : undefined) !== previousRule && !ruleEditable
        || game.kind === 'skins' && game.carryOrder !== (previousGame?.kind === 'skins' ? previousGame.carryOrder : undefined))) {
      setMessage('Saved scoring locks the game handicap and starting-hole rules. Your draft is retained.');
      return;
    }
    if (game?.kind === 'skins' && game.carryovers && game.carryOrder === 'shared-group-v1'
      && !skinsCarryCircuit(editingRound.layout.map((hole) => hole.number), editingRound.groups,
        editingRound.cards.map((card) => card.playerId))) {
      setMessage('Skins carryovers require the entire round to be one saved foursome. Change round setup first, or turn carryovers off.');
      return;
    }
    if (game?.kind === 'skins' && game.carryovers && game.carryOrder === undefined
      && changesSkinsCarryRules(game, previousGame)) {
      setMessage('New or changed Skins carryovers require the one-foursome shared circuit. Select the carry order before saving.');
      return;
    }
    const sweepGames = [...editor.base, ...(game ? [game] : [])];
    if (sweepGames.some((entry) => entry.kind === 'dots' && entry.sweepRule === 'manual-v1')
      && (round.dotsManualSweep !== true || editingRound.dotsManualSweep !== true)) {
      setMessage('Manual Sweep is temporarily unavailable in this app version. Your draft is retained.');
      return;
    }
    if (game?.kind === 'ball-drop' && game.format === 'ball-drop-three-net'
      && (round.ballDropThreeNet !== true || editingRound.ballDropThreeNet !== true)) {
      setMessage('Ball Drop 3 Net is temporarily unavailable in this app version. Your draft is retained.');
      return;
    }
    if (sweepGames.some((entry) => entry.kind === 'wolf' && entry.version === 2 && entry.highLowSweep === true)
      && (round.wolfHighLowSweep !== true || editingRound.wolfHighLowSweep !== true)) {
      setMessage('Wolf High/Low Sweep is temporarily unavailable in this app version. Your draft is retained.');
      return;
    }
    if ([...(previousGame ? [previousGame] : []), ...(game ? [game] : [])].some(hasCustomChurchieName)
      && (round.churchyCustomNames !== true || editingRound.churchyCustomNames !== true)) {
      setMessage('Custom Churchie names are temporarily unavailable in this app version. Your draft is retained.');
      return;
    }
    if (game?.kind === 'dots' && game.mode === 'individual'
      && (!supportsIndividualDotsPlayerCount(round, game.playerIds.length)
        || !supportsIndividualDotsPlayerCount(editingRound, game.playerIds.length))) {
      setMessage('Individual Dots for this group size is temporarily unavailable in this app version. Your draft is retained.');
      return;
    }
    const explicitDotsUpgrade = previousGame?.kind === 'dots' && previousGame.version === 2
      && game?.kind === 'dots' && game.version === 3 && !round.setupLocked && !editingRound.setupLocked;
    if (game?.kind === 'dots' && (previousGame?.kind === 'dots' && previousGame.version !== game.version && !explicitDotsUpgrade
      || !supportsDotsGameRules(round, game) || !supportsDotsGameRules(editingRound, game))) {
      setMessage('Rotating Dots is temporarily unavailable in this app version. Your draft is retained; saved games are unchanged.');
      return;
    }
    if (game?.kind === 'dots' && (!supportsDotsSpecials(round, game.specials) || !supportsDotsSpecials(editingRound, game.specials))) {
      setMessage('These Dots specials are temporarily unavailable in this app version. Your draft is retained.');
      return;
    }
    if (game?.kind === 'churchy' && (previousGame === undefined && (round.setupLocked || editingRound.setupLocked)
      || !round.churchyRulesVersions?.includes(3) || !editingRound.churchyRulesVersions?.includes(3))) {
      setMessage('Churchie rules support is required before creating or editing this game.');
      return;
    }
    if (game?.kind === 'churchy') {
      const selected = editingRound.groups.find((group) => group.number === game.groupNumber);
      if (selected?.playerIds.length !== 4 || game.playerIds.some((id) => !selected.playerIds.includes(id))) {
        setMessage('Choose all four golfers from one saved playing group.');
        return;
      }
      if ((round.setupLocked || editingRound.setupLocked) && previousGame?.kind === 'churchy'
        && !allowedAfterScoring(previousGame, game, support)) {
        setMessage(settingsSupported
          ? 'Saved scoring locks the Churchie foursome and order. Specials, handicap rule and the planned rate can still change.'
          : 'Saved scoring locks the Churchie foursome, order and enabled specials. Only the planned rate can change.');
        return;
      }
    }
    if (game && (!canManageGame(round, game) || !canManageGame(editingRound, game)
      || !canManageAllRoundGames(editingRound) && previousGame !== undefined
        && (!canManageGame(editingRound, previousGame) || previousGame.kind !== game.kind))) {
      setMessage('Editing this game is not available to you right now. Your draft is retained.');
      return;
    }
    if (game?.kind === 'nassau' || game?.kind === 'match-play' || game?.kind === 'wolf' || game?.kind === 'dots') {
      const group = editingRound.groups.find((entry) => entry.number === game.groupNumber);
      const ids = game.kind === 'nassau' || game.kind === 'match-play' ? game.sides.flatMap((side) => side.playerIds) : game.playerIds;
      if (!group || ids.some((id) => !group.playerIds.includes(id))
        || game.kind === 'wolf' && group.playerIds.length !== 4
        || game.kind === 'dots' && !dotsGolfersAllowed(game, group.playerIds)
        || game.kind === 'nassau' && (editingRound.layout.length !== 18 || editingRound.layout.some((hole) => hole.number < 1 || hole.number > 18))) {
        setMessage('Choose participants from one saved playing group. Individual Dots supports 1–4 players; partner modes '
          + 'and Wolf require four; Dots linked to Nines uses its three. Nassau requires 18 holes.');
        return;
      }
    }
    if (game?.kind === 'nassau' && changesNassauGolfers(previousGame, game)
      && editor.base.some((entry) => entry.kind === 'dots' && entry.mode === 'linked' && entry.linkedGameId === game.id)) {
      setMessage('Dots is linked to this Nassau, so it keeps its golfers. Move the same golfers between sides, or delete '
        + 'the Dots game first. Your draft is retained.');
      return;
    }
    if (game?.kind === 'sixes' && !sixesGroupMatches(game, editingRound.groups)) {
      setMessage(`${sixesGameName(game.rotationHoles)} needs the four golfers of one saved playing group. `
        + 'Choose the group again, or change the groups in round setup.');
      return;
    }
    if (game?.kind === 'nines' && !ninesGroupMatches(game, editingRound.groups)) {
      setMessage('Nines needs the three golfers of one saved playing group. Choose the group again, or change the groups in round setup.');
      return;
    }
    if (game?.kind === 'dots' || game?.kind === 'wolf' || game?.kind === 'churchy') {
      const peers = editor.base.filter((entry) => entry.id !== game.id);
      if (peers.some((peer) => (peer.kind === 'churchy' || peer.kind === 'wolf' || peer.kind === 'dots')
        && peer.groupNumber === game.groupNumber && (game.kind === 'churchy' || peer.kind === 'churchy'
          || game.kind === 'wolf' && peer.kind === 'wolf'))) {
        setMessage('Choose one internal base game per playing group. Churchie cannot accompany Wolf or Dots; Ball Drop remains separate.');
        return;
      }
      const linkedNines = game.kind === 'dots' ? linkedNinesGame(game, [...peers, game], editingRound.groups) : undefined;
      const linkedSixes = game.kind === 'dots' ? linkedSixesGame(game, [...peers, game], editingRound.groups) : undefined;
      const linkedNassau = game.kind === 'dots' ? linkedNassauGame(game, [...peers, game], editingRound.groups) : undefined;
      if (game.kind === 'dots' && game.mode === 'linked' && !linksToEarnedWolf(game, peers) && !linkedNines && !linkedSixes
        && !linkedNassau) {
        const problem = dotsDraftProblem(editor.draft, editor.roster.map((card) => card.playerId), editor.base);
        setMessage(problem ?? 'Link Dots to an earned Wolf, Sixes or 3s game in this saved foursome, to the Nines game '
          + 'in this group of three or to a Nassau in this group, or choose standalone individual or fixed partners.');
        return;
      }
      if (linkedNassau && (round.nassauDots !== true || editingRound.nassauDots !== true)) {
        setMessage('Linking Dots to a Nassau is temporarily unavailable in this app version. Your draft is retained.');
        return;
      }
      if (linkedNines && (round.ninesLinkedDots !== true || editingRound.ninesLinkedDots !== true)) {
        setMessage('Linking Dots to Nines is temporarily unavailable in this app version. Your draft is retained.');
        return;
      }
      if (linkedSixes && (round.sixesLinkedDots !== true || editingRound.sixesLinkedDots !== true)) {
        setMessage(`Linking Dots to ${sixesGameName(linkedSixes.rotationHoles)} is temporarily unavailable in this app version. `
          + 'Your draft is retained.');
        return;
      }
    }
    const intended = game && replaceGame(editor.base, game);
    if (!intended) {
      setMessage(editor.draft.kind === 'wolf' || editor.draft.kind === 'nassau' || editor.draft.kind === 'match-play'
        ? 'Check the game name, saved playing group, distinct participants and order. Enter dollars and cents, or choose No planned money.'
        : editor.draft.kind === 'dots' ? (!game && dotsDraftProblem(editor.draft, editor.roster.map((card) => card.playerId), editor.base))
          || 'Choose a saved playing group, compatible mode and enabled specials with positive whole units. Solo play is stats-only; otherwise use a valid optional dollar rate with at most two decimal places.'
        : editor.draft.kind === 'churchy'
        ? 'Choose a complete saved foursome, order all four golfers, and enter dollars and cents per dot (zero or more). Choose one Churchie game per group.'
        : editor.draft.kind === 'nines' ? ninesDraftProblem(editor.draft, editor.roster.map((card) => card.playerId), editingRound.groups)
          ?? 'Check the game name, the saved group of three and the stake per point.'
        : editor.draft.kind === 'sixes' ? sixesDraftProblem(editor.draft, editor.roster.map((card) => card.playerId), editingRound.groups)
          ?? 'Check the game name, the saved foursome and the stake per point.'
        : editor.draft.kind === 'stroke-play' ? 'Check the game name (1–100 characters) and gross or net score basis. Net uses 100% captured Course Handicap.'
        : editor.draft.kind === 'ball-drop' || editor.draft.kind === 'skins'
        ? 'Check the game name (1–100 characters), supported format, and complete four-person Ball Drop teams. Skins are individual; net always uses 100% Course Handicap.'
        : 'Check the game name (1–100 characters), whole-number points, net allowance (1–100), and complete team assignments. Values must be safe integers within the supported points range.');
      return;
    }
    if (intended.some((entry) => entry.kind === 'wolf' && entry.version === 2 && entry.highLowSweep === true
      && intended.some((linked) => linked.kind === 'dots' && linked.mode === 'linked' && linked.linkedGameId === entry.id
        && linked.sweepRule === undefined && linked.specials.some((special) => special.kind === 'sweep')))) {
      setMessage('Remove or explicitly convert the legacy linked Sweep in Dots before enabling Wolf High/Low Sweep.');
      return;
    }
    const attempt = editor.attempt ?? { games: intended, etag: editor.etag, id: crypto.randomUUID() };
    const pending = { ...editor, attempt };
    setEditor(pending);
    setMessage('');
    inFlight.current = true;
    setWorking(true);
    setSaving(true);
    try {
      const result = await onSave(attempt.games, attempt.etag, attempt.id);
      if (!result) {
        setMessage('Save is not confirmed. Your draft is retained; retry when other work finishes.');
        return;
      }
      if (result.change.id !== attempt.id || result.change.expectedEtag !== attempt.etag
        || !identicalGameLists(result.change.after, attempt.games)) {
        setMessage('The response did not confirm these settings. Your draft is retained; retry to confirm.');
        return;
      }
      if (!identicalGameLists(result.round.games?.configuration.games ?? [], attempt.games)) {
        setEditor({ ...pending, conflict: true, latest: null });
        setMessage('Your save was acknowledged, but the latest settings differ. Refresh and review your game before saving again.');
        return;
      }
      const created = editor.base.some((game) => game.id === editor.draft.id) ? undefined
        : attempt.games.find((game) => game.id === editor.draft.id);
      setEditor(null);
      reportDirty(false);
      setMessage('Game settings saved.');
      setTemplateOffer(created ?? null);
    } catch (error) {
      if (error instanceof EventChangedError) {
        setEditor({ ...pending, conflict: true, latest: null });
        setMessage('Game settings changed. Your draft is retained. Refresh, then review your game against the latest settings.');
      } else {
        setMessage(error instanceof Error ? error.message : 'Save failed. Your draft is retained; retry to confirm.');
      }
    } finally {
      inFlight.current = false;
      setWorking(false);
      setSaving(false);
    }
  }

  /** The delete request for this game: the unconfirmed one again on retry, or a new one. */
  function deletionFor(game: RoundGameDefinition): Deletion {
    if (deletion?.gameId === game.id) return deletion;
    return { gameId: game.id, games: gamesAfterDeleting(games, game), etag: round.games?.configuration.etag ?? null,
      id: crypto.randomUUID() };
  }

  /** Ends a pending delete: it was acknowledged, refused, reconciled by a refresh, or discarded. */
  function settleDeletion(notice: string) {
    setDeletion(null);
    setMessage(notice);
    reportDirty(false);
  }

  // An unconfirmed delete stays pending, keeping navigation blocked and its request ID for Retry,
  // until it is acknowledged, refused, discarded, or a refresh shows the game is no longer saved.
  async function deleteGame(game: RoundGameDefinition) {
    if (disabled || editor || inFlight.current || !canDeleteGame(round, game)) return;
    if (deletion && deletion.gameId !== game.id) return;
    const attempt = deletionFor(game);
    const name = gameDisplayName(game);
    setDeletion(attempt);
    setMessage(`Deleting ${name}…`);
    inFlight.current = true;
    setWorking(true);
    reportDirty(true);
    try {
      const result = await onSave(attempt.games, attempt.etag, attempt.id);
      if (!result || result.change.id !== attempt.id || !sameGameDefinitions(result.change.after, attempt.games)) {
        setMessage(`Deleting ${name} is not confirmed. Retry, or discard it and refresh to see the saved games.`);
        return;
      }
      settleDeletion(`${name} deleted.`);
    } catch (error) {
      if (error instanceof EventChangedError) {
        settleDeletion('Game settings changed. Refresh, then delete again if you still want to.');
      } else {
        setMessage(error instanceof Error ? error.message : `Deleting ${name} failed. Retry when ready.`);
      }
    } finally {
      inFlight.current = false;
      setWorking(false);
    }
  }

  async function refresh() {
    if (!editor || disabled || inFlight.current) return;
    inFlight.current = true;
    setWorking(true);
    setEditor({ ...editor, latest: null });
    try {
      const latest = await onRefresh();
      if (!latest) {
        setMessage('Refresh is not confirmed. Your draft is retained; try refreshing again.');
      } else if (latest.eventId !== round.eventId || latest.roundId !== round.roundId) {
        setMessage('Refresh returned a different round. Your draft is retained; try refreshing again.');
      } else {
        setEditor({ ...editor, latest });
        setMessage('Latest settings loaded. Review your game before saving.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Refresh failed. Your draft is retained.');
    } finally {
      inFlight.current = false;
      setWorking(false);
    }
  }

  function review() {
    if (!editor?.latest || disabled || editor.latest.eventStatus === 'archived'
      || !canManageRoundGames(editor.latest)) return;
    setEditor({
      ...editor, base: editor.latest.games?.configuration.games ?? [],
      etag: editor.latest.games?.configuration.etag ?? null, attempt: null, conflict: false, latest: null,
      roster: editor.latest.cards, context: editor.latest,
    });
    setMessage('Draft reviewed against the latest settings. Other games will be preserved. Save when ready.');
  }

  const previous = editor?.base.filter((game) => game.id === editor.draft.id) ?? [];
  const latestEdited = editor?.latest?.games?.configuration.games.filter((game) => game.id === editor.draft.id) ?? [];
  const editedGameChanged = editor?.latest && !sameGameDefinitions(previous, latestEdited);

  return (
    <section className="round-games" aria-label="Round games">
      <header className="game-round-heading">
        <p className="game-hint">{round.eventName}</p>
        <h2>Games · {round.roundName}</h2>
        <p className="game-hint">{round.courseName} · {(round.playerTees?.length ?? 0) > 0 ? 'Default tee: ' : ''}{round.teeName} / {round.teeCategory}
          {(round.playerTees?.length ?? 0) > 0 && ' · Personal tees assigned; points use each golfer’s captured tee.'}</p>
      </header>
      {archived && <p>This trip is archived. Game settings are read-only.</p>}
      {games.length === 0 && <p>No games configured for this round.</p>}
      {round.internalSettlements?.map((settlement) => <InternalSettlement key={`${String(settlement.groupNumber)}:${settlement.gameIds.join(':')}`}
        settlement={settlement} sourceLabels={settlementSourceLabels(settlement, games)}
        unit={settlementUnit(settlement, games)} nassauLink={nassauDotsLink(settlement, games, round)}
        provisional={settlement.gameIds.some((id) => !round.games?.results.find((entry) => entry.gameId === id)
          ?.players.every((player) => player.status === 'complete'))}
        gameNames={settlement.gameIds.map((id) => {
          const game = games.find((game) => game.id === id);
          return game ? gameDisplayName(game) : 'Game unavailable';
        })} />)}
      {visibleGames(games, round.churchyEnabled).map((game) => <div className="round-game" key={game.id}>
        {round.internalSettlements?.some((settlement) => settlement.gameIds.includes(game.id)) ? <details>
          <summary>{gameDisplayName(game)} · Game standings</summary>
          <GameResults game={game} result={round.games?.results.find((result) => result.gameId === game.id)}
            holeNumbers={round.layout.map((hole) => hole.number)} players={round.cards} holePars={round.layout}
            playedHoles={game.kind === 'dots' ? dotsPlayedHoles(round.cards, game.playerIds) : undefined}
            stringRulesVersion={round.stringRulesVersion} dotsCategorySweepsVersion={round.dotsCategorySweepsVersion}
            wolfOrder={wolfOrderFor(game, round)} />
        </details> : <GameResults game={game} result={round.games?.results.find((result) => result.gameId === game.id)}
          holeNumbers={round.layout.map((hole) => hole.number)} players={round.cards} holePars={round.layout}
            playedHoles={game.kind === 'dots' ? dotsPlayedHoles(round.cards, game.playerIds) : undefined}
          stringRulesVersion={round.stringRulesVersion} dotsCategorySweepsVersion={round.dotsCategorySweepsVersion}
          wolfOrder={wolfOrderFor(game, round)} />}
        {canManage && (canManageAllRoundGames(round) || canManageGame(round, game)) && <button type="button"
          disabled={changesBlocked || editor !== null || !supportsRoundGame(round, game.kind ?? 'stableford')
            || !canManageGame(round, game)}
          onClick={() => { open(game); }}>Edit {gameDisplayName(game)}{game.kind === 'churchy'
            && games.filter((entry) => entry.kind === 'churchy').length > 1 ? ` · Group ${String(game.groupNumber)}` : ''}</button>}
        {!readOnly && canDeleteGame(round, game) && <DeleteGameButton game={game} games={games}
          retry={deletion?.gameId === game.id && !working}
          disabled={disabled || editor !== null || deletion !== null && deletion.gameId !== game.id}
          onDelete={() => { void deleteGame(game); }} />}
        {!readOnly && !supportsRoundGame(round, game.kind ?? 'stableford') && <p>Editing this game is temporarily unavailable in this app version.</p>}
      </div>)}
      {round.setupLocked && games.some((game) => game.kind === 'nassau' || game.kind === 'match-play' || game.kind === 'wolf'
        || game.kind === 'dots' || game.kind === 'nines' || game.kind === 'sixes')
        && <p className="game-hint">{scoredGamesHint(round)} Score entry retains hole declarations.</p>}
      {!editor && !archived && canManage && <button type="button" disabled={changesBlocked || games.length >= maximumGamesPerRound}
        onClick={() => { open(); }}>Add game</button>}
      {readOnly && !archived && <EditGamesLink href={editHref} blocked={editBlocked} />}
      {deletion && !working && <button type="button" onClick={() => {
        settleDeletion('Delete discarded. Refresh to see whether it was saved.');
      }}>Discard delete</button>}
      {games.length >= maximumGamesPerRound && <p>This round has reached the 16-game limit.</p>}
      {message && !editorShown && <p role="status" className="game-notice">{message}</p>}
      {templateOffer && !editorShown && templateLibrary && <SaveTemplatePrompt game={templateOffer} library={templateLibrary}
        onClose={() => { setTemplateOffer(null); }} onBusyChange={reportTemplateSaving} />}
      {editorShown && <>
        {editor.conflict && <div className="game-review">
          {editedGameChanged && <p>This game changed in the latest settings. Reviewing keeps your draft for this game and preserves other games.</p>}
          {editor.latest?.eventStatus === 'archived' && <p>The refreshed trip is archived. Your draft is retained, read-only.</p>}
          <div className="game-actions">
            <button type="button" disabled={disabled} onClick={() => { void refresh(); }}>Refresh latest settings</button>
            <button type="button" disabled={disabled || !editor.latest || editor.latest.eventStatus === 'archived'}
              onClick={review}>Review my game against latest settings</button>
          </div>
        </div>}
        <GameSettings draft={editor.draft} disabled={disabled || editor.latest?.eventStatus === 'archived'} notice={message}
          presetStore={presetStore} templateLibrary={templateLibrary}
          sharedTemplates={round.quickRoundGameTemplates === true ? sharedTemplates : undefined}
          roster={editor.roster}
          churchieEnabled={round.churchyEnabled === true} groups={editingRound.groups}
          defaultGroupNumber={defaultGroupNumber}
          supportedGameKinds={round.supportedGameKinds?.filter((kind) => supportsRoundGame(editingRound, kind))}
          games={editor.base} internalOnly={!canManageAllRoundGames(editingRound)}
          existing={editor.base.some((game) => game.id === editor.draft.id)}
          wolfV2Supported={round.wolfRulesVersions?.includes(2) === true && editingRound.wolfRulesVersions?.includes(2) === true}
          wolfHighLowSweepSupported={round.wolfHighLowSweep === true && editingRound.wolfHighLowSweep === true}
          wolfOrderSupported={round.wolfOrderVersion === 1 && editingRound.wolfOrderVersion === 1}
          dotsManualSweepSupported={round.dotsManualSweep === true && editingRound.dotsManualSweep === true}
          dotsV2Supported={round.dotsRulesVersions?.includes(2) === true && editingRound.dotsRulesVersions?.includes(2) === true}
          dotsHighLowSupported={round.dotsHighLowVersion !== undefined && editingRound.dotsHighLowVersion !== undefined}
          dotsV3Supported={round.dotsRulesVersions?.includes(3) === true && editingRound.dotsRulesVersions?.includes(3) === true
            && round.dotsHighLowVersion === 2 && editingRound.dotsHighLowVersion === 2}
          courseHandicaps={editingRound.courseHandicaps ?? []}
          dotsSpecialKinds={dotsSpecialCatalog.filter(({ kind }) => supportsDotsSpecials(round, [{ kind, units: 1 }])
            && supportsDotsSpecials(editingRound, [{ kind, units: 1 }])).map((special) => special.kind)}
          dotsIndividualPlayerCounts={([1, 2, 3, 4] as const).filter((count) =>
            supportsIndividualDotsPlayerCount(round, count) && supportsIndividualDotsPlayerCount(editingRound, count))}
          churchieV3Supported={round.churchyRulesVersions?.includes(3) === true && editingRound.churchyRulesVersions?.includes(3) === true}
          churchieCustomNamesSupported={round.churchyCustomNames === true && editingRound.churchyCustomNames === true}
          holeNumbers={editingRound.layout.map((hole) => hole.number)}
          gameHandicapsSupported={round.gameHandicapRules === 1 && editingRound.gameHandicapRules === 1}
          ninesLinkedDotsSupported={round.ninesLinkedDots === true && editingRound.ninesLinkedDots === true}
          sixesLinkedDotsSupported={round.sixesLinkedDots === true && editingRound.sixesLinkedDots === true}
          ballDropThreeNetSupported={round.ballDropThreeNet === true && editingRound.ballDropThreeNet === true}
          nassauTurnPressSupported={round.nassauTurnPress === true && editingRound.nassauTurnPress === true}
          nassauDotsSupported={round.nassauDots === true && editingRound.nassauDots === true}
          setupLocked={round.setupLocked || editingRound.setupLocked}
          scoredSettingsSupported={scoredSettingsSupported(round, editingRound)}
          scoredSidesSupported={scoredEditSupport(round, editingRound).sides}
          scoredWolfOrderSupported={scoredEditSupport(round, editingRound).wolfOrder}
          scoredSixesOrderSupported={scoredEditSupport(round, editingRound).sixesOrder}
          scoredRotationOrderSupported={scoredEditSupport(round, editingRound).rotationOrder}
          orderPending={scoredOrderPending(editor.base.find((game) => game.id === editor.draft.id), editingRound)}
          allowChurchieCreation={!editor.base.some((game) => game.id === editor.draft.id)}
          saveDisabled={editor.conflict || unsupportedSweep || unsupportedWolfOrder || unsupportedDotsRules} cancelDisabled={working} retry={editor.attempt !== null && !saving}
          onChange={change} onSave={() => { void save(); }} onCancel={() => {
            setEditor(null);
            setMessage(editor.attempt ? 'Closing editing does not undo an earlier save. Refresh to see the saved settings.' : '');
            reportDirty(false);
          }} />
      </>}
      {editor?.draft.kind === 'churchy' && round.churchyEnabled !== true && <button type="button" disabled={working}
        onClick={() => { setEditor(null); reportDirty(false); }}>Cancel unavailable Churchie edit</button>}
    </section>
  );
}

interface DeleteGameButtonProps {
  readonly game: RoundGameDefinition;
  readonly games: readonly RoundGameDefinition[];
  readonly retry: boolean;
  readonly disabled: boolean;
  readonly onDelete: () => void;
}

/** One-step delete. A Dots game linked to this one goes with it, and the button says so. */
function DeleteGameButton({ game, games, retry, disabled, onDelete }: DeleteGameButtonProps) {
  const linked = linkedDotsGames(games, game);
  const noteId = `delete-note-${game.id}`;
  const label = retry ? `Retry delete ${gameDisplayName(game)}` : `Delete ${gameDisplayName(game)}`;
  return <>
    <button type="button" className="game-delete" disabled={disabled} onClick={onDelete}
      aria-describedby={linked.length > 0 ? noteId : undefined}>{label}</button>
    {linked.length > 0 && <p id={noteId} className="game-hint">
      Also deletes {linked.map((entry) => gameDisplayName(entry)).join(', ')}.</p>}
  </>;
}

/** Opens the Games step, or explains what to finish first: following the link would drop unsaved score entries. */
function EditGamesLink({ href, blocked }: { readonly href: string | undefined; readonly blocked: boolean }) {
  if (!blocked) return <a className="game-edit-link" href={href}>Edit games</a>;
  return <div className="game-edit-blocked">
    <button type="button" className="game-edit-link" disabled>Edit games</button>
    <p className="game-hint">Save or discard score changes before editing games.</p>
  </div>;
}
