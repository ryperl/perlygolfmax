import type { FormEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { maximumPointsRows, teamSize } from '../../domain/games';
import { LockedStakeSettings } from './LockedStakeSettings';
import { ScoredRuleSettings } from './ScoredRuleSettings';
import { NassauSideSettings } from './NassauSideSettings';
import { PartnerOrderSettings } from './PartnerOrderSettings';
import { churchiePositionLabels, sixesPositionLabels, wolfPositionLabels } from './partner-order';
import { hasScoredRuleSettings } from './scored-rule-fields';
import { lockedStakeFields } from './locked-stake-fields';
import type { RoundGameKind } from '../../domain/games';
import { roundGameKinds } from '../../domain/games';
import type { GameDraft } from './game-draft';
import { addBand, buildGame, defaultGameGroup, resetTeamAssignments, setFormat, setGameKind, setNassauVariant, setPreset,
  setSixesRotation, teamDraftFeedback, upgradeChurchieDraft } from './game-draft';
import type { RoundGroup } from '../../domain/setup';
import { churchiePairs } from '../../domain/churchie';
import type { RoundGameDefinition } from '../../domain/games';
import { DotsAdvancedSettings, DotsPlayingGroupSelect, DotsSettings, DotSpecialsSettings, legacyDotsSpecialKinds }
  from '../dots';
import type { DotPresetStore } from '../../client/dot-presets';
import type { DotsSpecialKind } from '../../domain/dots';
import type { PlayerCourseHandicap } from '../../domain/scoring';
import { dotsSpecialCatalog } from '../../domain/dots';
import { ChurchieOrderControls } from '../churchie';
import { NinesSettings } from './NinesSettings';
import { SixesSettings } from './SixesSettings';
import { savedGameKindChangeAllowed } from '../../domain/internal-game-management';
import { leftOutNote } from '../dots';
import { dotsNetHint } from './dots-net-hint';
import { AdvancedGameSettings } from './AdvancedGameSettings';
import { GameTemplatePicker } from './GameTemplatePicker';
import { ManageTemplates } from './ManageTemplates';
import { SaveAsTemplate } from './SaveAsTemplate';
import type { SavedGameSettingsTemplate } from './saved-game-templates';
import { applySavedGameTemplate, savedTemplateAvailable } from './saved-game-templates';
import type { GameTemplateLibrary } from './template-library';
import type { LoadTemplates } from './use-saved-templates';
import { useSavedTemplates, useTemplateList } from './use-saved-templates';
import { useAccountSpecials } from './account-specials';
import { TemplatesLoadError, YourTemplates } from './YourTemplates';
import { ChurchieLegacySettings } from './ChurchieLegacySettings';
import { advancedOptionsInUse, hasAdvancedSettings, usesAdvancedSection } from './game-advanced';
import type { GameTemplate } from './game-templates';
import { applyGameTemplate, gameTemplates, templateAvailable } from './game-templates';
import type { QuickRoundGameTemplate } from '../../domain/game-templates';

type DraftKind = NonNullable<GameDraft['kind']>;

/** Sixes and 3s are one game kind, so the Game type list tells them apart by rotation length. */
const sixesChoices = { 'sixes-6': 6, 'sixes-3': 3 } as const;

function gameTypeValue(draft: GameDraft): string {
  if (draft.kind === 'sixes') return `sixes-${String(draft.sixesRotationHoles ?? 6)}`;
  return draft.kind ?? 'stableford';
}

function sixesChoice(value: string): 3 | 6 | undefined {
  if (value === 'sixes-6' || value === 'sixes-3') return sixesChoices[value];
  return undefined;
}

/** Why some game types are greyed out for a saved game, or null when every type is open. */
function kindChangeHint(savedKind: DraftKind | undefined): string | null {
  if (savedKind === undefined) return null;
  if (savedKind === 'dots' || savedKind === 'wolf' || savedKind === 'churchy' || savedKind === 'sixes') {
    return 'To play Nines, Sixes, 3s, Wolf, Dots or Churchie instead, add a separate game.';
  }
  return 'To play Sixes, 3s, Wolf, Dots or Churchie instead, add a separate game.';
}

interface GameSettingsProps {
  readonly draft: GameDraft;
  readonly disabled: boolean;
  readonly saveDisabled: boolean;
  readonly cancelDisabled: boolean;
  readonly retry: boolean;
  readonly onChange: (draft: GameDraft) => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
  readonly roster?: readonly { readonly playerId: string; readonly displayName: string }[];
  readonly churchieEnabled?: boolean;
  readonly groups?: readonly RoundGroup[];
  readonly defaultGroupNumber?: number | undefined;
  readonly setupLocked?: boolean;
  /** The API lets specials, Sweep rules and handicap rules of a money game change after scoring starts. */
  readonly scoredSettingsSupported?: boolean;
  /** The API lets Nassau and Match Play sides change after scoring starts. */
  readonly scoredSidesSupported?: boolean;
  /** The API lets an earned Wolf order change after scoring starts. */
  readonly scoredWolfOrderSupported?: boolean;
  /** The API lets a Sixes or 3s P1-P4 order change after scoring starts. */
  readonly scoredSixesOrderSupported?: boolean;
  /** The API lets rotating Dots and Churchie version 3 change their P1-P4 order after scoring starts. */
  readonly scoredRotationOrderSupported?: boolean;
  /** A scored earned Wolf or Sixes game whose order is still to be chosen on the first hole, so it cannot change yet. */
  readonly orderPending?: boolean;
  readonly allowChurchieCreation?: boolean;
  readonly supportedGameKinds?: readonly RoundGameKind[] | undefined;
  readonly games?: readonly RoundGameDefinition[];
  readonly internalOnly?: boolean;
  readonly wolfV2Supported?: boolean;
  readonly wolfHighLowSweepSupported?: boolean;
  readonly wolfOrderSupported?: boolean;
  readonly dotsManualSweepSupported?: boolean;
  readonly churchieV2Supported?: boolean;
  readonly churchieV3Supported?: boolean;
  readonly churchieCustomNamesSupported?: boolean;
  readonly holeNumbers?: readonly number[];
  readonly dotsV2Supported?: boolean;
  readonly dotsHighLowSupported?: boolean;
  readonly dotsV3Supported?: boolean;
  readonly courseHandicaps?: readonly PlayerCourseHandicap[];
  readonly dotsIndividualPlayerCounts?: readonly number[];
  readonly dotsSpecialKinds?: readonly DotsSpecialKind[] | undefined;
  readonly presetStore?: DotPresetStore | undefined;
  /** The signed-in organizer's saved templates; absent for visitors and APIs that don't offer them. */
  readonly templateLibrary?: GameTemplateLibrary | undefined;
  /** Reads the templates organizers share with Quick rounds; given only in a Quick round that offers them. */
  readonly sharedTemplates?: LoadTemplates<QuickRoundGameTemplate> | undefined;
  readonly existing?: boolean;
  readonly gameHandicapsSupported?: boolean;
  /** The API accepts Dots linked to Nines (`ninesLinkedDots` on the round). */
  readonly ninesLinkedDotsSupported?: boolean;
  /** The API accepts Dots linked to a Sixes game (`sixesLinkedDots` on the round). */
  readonly sixesLinkedDotsSupported?: boolean;
  /** The API accepts the Ball Drop 3 Net format (`ballDropThreeNet` on the round). */
  readonly ballDropThreeNetSupported?: boolean;
  /** Save feedback, shown beside the Save button so it is seen where the scorer acted. */
  readonly notice?: string;
}

function scoreLabel(value: number): string {
  if (value === 0) return 'Par';
  if (value === -1) return 'Birdie · 1 under';
  if (value === -2) return 'Eagle · 2 under';
  if (value === -3) return 'Albatross · 3 under';
  if (value === 1) return 'Bogey · 1 over';
  if (value === 2) return 'Double bogey · 2 over';
  return value < 0 ? `${String(Math.abs(value))} under par` : `${String(value)} over par`;
}

/** A partner order that a scored game may change, shown outside its locked form. */
type ScoredOrderKind = 'wolf' | 'sixes' | 'dots' | 'churchie';

/** Which API capabilities let a scored game change its partner order. */
interface ScoredOrderSupport {
  readonly wolf: boolean;
  readonly sixes: boolean;
  /** Rotating Dots and Churchie version 3. */
  readonly rotation: boolean;
}

/** Which partner order a scored game shows outside its locked form, or null when it has none the API lets change. */
function scoredOrderKind(draft: GameDraft, setupLocked: boolean, support: ScoredOrderSupport): ScoredOrderKind | null {
  if (!setupLocked) return null;
  if (support.wolf && draft.kind === 'wolf' && draft.wolfVersion === 2) return 'wolf';
  if (support.sixes && draft.kind === 'sixes') return 'sixes';
  if (support.rotation && draft.kind === 'dots' && draft.dotsMode === 'rotating') return 'dots';
  if (support.rotation && draft.kind === 'churchy' && draft.churchieVersion === 3) return 'churchie';
  return null;
}

/** The position names of a scored partner order. */
function partnerOrderLabels(draft: GameDraft): readonly string[] {
  if (draft.kind === 'wolf') return wolfPositionLabels;
  if (draft.kind === 'churchy') return churchiePositionLabels[draft.churchieOrderMode ?? 'approach'];
  if (draft.kind === 'dots') return sixesPositionLabels[draft.dotsOrderMode ?? 'tee-flip'];
  return sixesPositionLabels[draft.sixesOrderMode ?? 'tee-flip'];
}

/** The golfers of a partner-order draft, in its order. */
function partnerOrder(draft: GameDraft): readonly string[] {
  if (draft.kind === 'wolf') return draft.wolfPlayers ?? [];
  if (draft.kind === 'churchy') return draft.churchiePlayers ?? [];
  if (draft.kind === 'dots') return draft.dotsPlayerIds ?? draft.dotsPlayers ?? [];
  return draft.sixesPlayers ?? [];
}

function withPartnerOrder(draft: GameDraft, order: readonly string[]): GameDraft {
  if (draft.kind === 'wolf') return { ...draft, wolfPlayers: order };
  if (draft.kind === 'churchy') return { ...draft, churchiePlayers: order };
  if (draft.kind === 'dots') return { ...draft, dotsPlayers: order, dotsPlayerIds: order };
  return { ...draft, sixesPlayers: order };
}

/** The legend of a scored partner-order fieldset. */
function partnerOrderLegend(kind: ScoredOrderKind): string {
  if (kind === 'wolf') return 'Wolf order';
  if (kind === 'sixes') return 'Sixes order';
  if (kind === 'dots') return 'Dots order';
  return 'Churchie order';
}

/** Says what saved scoring still allows for a scored Churchie game. */
function churchieLockedNote(settingsLocked: boolean, orderEditable: boolean): string {
  if (settingsLocked) return 'Saved scoring locks foursome and order; the organizer can still edit the planned amount per dot.';
  if (orderEditable) {
    return 'Saved scoring locks the foursome. The order, specials, the handicap rule and the amount per dot can still change; '
      + 'results for holes already played are recalculated.';
  }
  return 'Saved scoring locks foursome and order. Specials, the handicap rule and the amount per dot can still change; '
    + 'results for holes already played are recalculated.';
}

/** Says what saved scoring still allows for a locked money game. */
function lockedGameNote(stakeEditable: boolean, settingsEditable: boolean, sidesEditable: boolean,
  orderEditable: ScoredOrderKind | null): string {
  if (orderEditable === 'wolf') {
    return 'Saved scoring locks the golfers and playing group of this game. The Wolf order, stake and rules can still change. '
      + 'Choices saved for a different Wolf are kept for review and no longer counted; declare those holes again.';
  }
  if (orderEditable === 'sixes' || orderEditable === 'dots') {
    return 'Saved scoring locks the golfers, playing group and rotation of this game. The order, stake and rules can still '
      + 'change; every played hole is scored with the new teams.';
  }
  if (sidesEditable) {
    return 'Saved scoring locks the format and playing group of this game. Sides, stakes and rules can still change. '
      + 'Hole decisions and presses saved for earlier sides are kept for review and no longer counted.';
  }
  if (settingsEditable) return 'Saved scoring locks the golfers, sides and order of this game. Stakes, specials and rules can still change.';
  if (stakeEditable) return 'Saved scoring locks the golfers, sides and rules of this game. Only the money can change.';
  return 'Saved scoring locks Dots, Nassau and Wolf setup. Other games can still be edited.';
}

export function GameSettings({
  draft, disabled, saveDisabled, cancelDisabled, retry, onChange, onSave, onCancel, roster = [],
  churchieEnabled = false, groups = [], setupLocked = false, scoredSettingsSupported = false, scoredSidesSupported = false,
  scoredWolfOrderSupported = false, scoredSixesOrderSupported = false, scoredRotationOrderSupported = false, orderPending = false,
  allowChurchieCreation = false,
  supportedGameKinds,
  games = [], internalOnly = false, wolfV2Supported = false, churchieV2Supported = false, dotsV2Supported = false,
  dotsIndividualPlayerCounts = [4], dotsSpecialKinds, presetStore, templateLibrary, sharedTemplates, existing = false, churchieV3Supported = false,
  churchieCustomNamesSupported = false, holeNumbers = [], defaultGroupNumber,
  wolfHighLowSweepSupported = false, wolfOrderSupported = false, dotsManualSweepSupported = false, dotsHighLowSupported = false,
  dotsV3Supported = false, courseHandicaps = [],
  gameHandicapsSupported = false, ninesLinkedDotsSupported = false, sixesLinkedDotsSupported = false, ballDropThreeNetSupported = false, notice = '',
}: GameSettingsProps) {
  const noticeRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const element = noticeRef.current;
    if (notice && typeof element?.scrollIntoView === 'function') element.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [notice]);
  // A saved 3 Net game stays selectable so its picker never shows a blank value.
  const showThreeNet = ballDropThreeNetSupported || draft.format === 'ball-drop-three-net';
  const allowanceHint = useId();
  const netHint = useId();
  const startHint = useId();
  const carryHint = useId();
  const stableford = draft.kind === undefined || draft.kind === 'stableford';
  const matchGame = draft.kind === 'nassau' || draft.kind === 'match-play' || draft.kind === 'wolf';
  const matchLocked = (matchGame || draft.kind === 'dots' || draft.kind === 'nines' || draft.kind === 'sixes') && setupLocked;
  const churchieLocked = setupLocked;
  // Once scoring starts, Churchie specials and handicap rule stay editable where the API supports it.
  const churchieSettingsLocked = churchieLocked && !scoredSettingsSupported;
  // Scored Dots show their own settings outside the locked form, with golfers, mode and order locked.
  const scoredDots = matchLocked && scoredSettingsSupported && draft.kind === 'dots';
  const scoredRules = matchLocked && scoredSettingsSupported && hasScoredRuleSettings(draft);
  const stakeEditable = matchLocked && lockedStakeFields(draft).length > 0;
  // Scored Nassau and Match Play show their sides outside the locked form when the API lets them change.
  const scoredSides = matchLocked && scoredSidesSupported && (draft.kind === 'nassau' || draft.kind === 'match-play');
  // Scored earned Wolf and Sixes show their order outside the locked form when the API lets it change.
  const scoredOrder = scoredOrderKind(draft, setupLocked,
    { wolf: scoredWolfOrderSupported, sixes: scoredSixesOrderSupported, rotation: scoredRotationOrderSupported });
  const scoredEditable = stakeEditable || scoredDots || scoredRules || scoredSides || scoredOrder !== null && !orderPending;
  const [teamQuery, setTeamQuery] = useState('');
  const [golferQuery, setGolferQuery] = useState('');
  const [teamPage, setTeamPage] = useState(0);
  const rosterIds = roster.map((player) => player.playerId);
  const dotsPlayerCount = (draft.dotsPlayerIds ?? draft.dotsPlayers ?? []).length;
  const selectedChurchieGroup = groups.find((group) => group.number === draft.churchieGroup);
  const numbers = [...holeNumbers].sort((a, b) => a - b);
  const start = numbers.indexOf(selectedChurchieGroup?.startingHole ?? numbers[0] ?? 0);
  const circuit = start < 0 ? [] : [...numbers.slice(start), ...numbers.slice(0, start)];
  const gameGroup = draft.kind === 'churchy' ? draft.churchieGroup : draft.groupNumber;
  const startGroups = matchGame || draft.kind === 'churchy' || draft.kind === 'dots' || draft.kind === 'nines'
    || draft.kind === 'sixes'
    ? groups.filter((group) => group.number === gameGroup) : groups;
  const legacyWolfSweep = games.some((game) => game.kind === 'dots' && game.mode === 'linked'
    && game.linkedGameId === draft.id && game.sweepRule === undefined
    && game.specials.some((special) => special.kind === 'sweep'));
  const teamFeedback = teamDraftFeedback(draft, rosterIds);
  const assigned = (draft.teams ?? []).flatMap((team) => team.playerIds).filter(Boolean);
  const teams = (draft.teams ?? []).map((team, index) => ({ team, index })).filter(({ team }) =>
    `${team.name} ${team.playerIds.map((id) => roster.find((player) => player.playerId === id)?.displayName ?? '').join(' ')}`
      .toLowerCase().includes(teamQuery.trim().toLowerCase()));
  const pageSize = 6;
  const page = Math.min(teamPage, Math.max(0, Math.ceil(teams.length / pageSize) - 1));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave();
  }
  // A saved game keeps some kinds for good (the API refuses the change), so those types stay closed.
  const savedKind: DraftKind | undefined = existing
    ? games.find((game) => game.id === draft.id)?.kind ?? 'stableford' : undefined;
  const kindClosed = (kind: DraftKind) => savedKind !== undefined && !savedGameKindChangeAllowed(savedKind, kind);
  const kindHint = kindChangeHint(savedKind);
  // An older API never advertises Sixes, so a newer site against it simply does not offer the game.
  const sixesSupported = supportedGameKinds?.includes('sixes') === true;
  // Built-in templates start new games only; a saved game keeps its exact rules.
  const availability = { internalOnly, setupLocked, supportedGameKinds, wolfV2Supported, wolfOrderSupported,
    ballDropThreeNetSupported, dotsV3Supported: dotsV2Supported && dotsV3Supported,
    churchieCreatable: churchieEnabled && churchieV3Supported && allowChurchieCreation };
  const templates = existing ? [] : gameTemplates.filter((template) => templateAvailable(template, availability));
  const templateContext = { rosterCount: roster.length, groups,
    preferredGroupNumber: gameGroup ?? defaultGroupNumber, explicitHandicapRules: gameHandicapsSupported,
    dotsIndividualPlayerCounts, dotsSpecialKinds: dotsSpecialKinds ?? legacyDotsSpecialKinds,
    dotsManualSweepSupported };
  const savedTemplates = useSavedTemplates(templateLibrary);
  const accountSpecials = useAccountSpecials(savedTemplates, templateLibrary);
  const [templateNote, setTemplateNote] = useState<string | null>(null);
  function pickTemplate(template: GameTemplate) {
    setTemplateNote(null);
    onChange(applyGameTemplate(draft, template, templateContext));
  }
  function pickSavedTemplate(template: SavedGameSettingsTemplate) {
    const applied = applySavedGameTemplate(draft, template, templateContext);
    setTemplateNote(leftOutNote(applied.leftOut, applied.draft.kind === 'churchy' ? 'churchie' : 'dots'));
    onChange(applied.draft);
  }
  const sharedList = useTemplateList(sharedTemplates);
  // An organizer sees their own templates; a Quick round sees the ones organizers share with Quick rounds.
  const listed = templateLibrary === undefined
    ? { state: sharedList.state, retry: sharedList.retry, heading: 'Shared templates' }
    : { state: savedTemplates.state, retry: savedTemplates.retry, heading: 'Your templates' };
  const yourTemplates = existing ? undefined : <YourTemplates {...listed} onPick={pickSavedTemplate}
    available={(template) => savedTemplateAvailable(template, availability)} />;
  // Scored Dots show every setting in their own section below the locked form.
  const advancedSupport = { dotsV3Supported };
  const advanced = hasAdvancedSettings(draft, advancedSupport) && !scoredDots;
  function upgradeChurchie() {
    onChange(upgradeChurchieDraft(draft, selectedChurchieGroup?.startingHole ?? numbers[0] ?? 1));
  }
  const netRuleField = draft.kind !== 'dots' && draft.basis === 'net' && <div><label>Net handicap rule
    <select value={draft.handicapRule ?? 'legacy'} aria-describedby={netHint}
      disabled={setupLocked && !(draft.kind === 'churchy' && scoredSettingsSupported) || !gameHandicapsSupported}
      onChange={(event) => {
        const rule = event.target.value;
        if (rule === 'full-course-v1' || rule === 'group-low-v1') onChange({ ...draft, handicapRule: rule });
      }}>
      {draft.handicapRule === undefined && <option value="legacy">Saved legacy rule · unchanged</option>}
      <option value="full-course-v1">{stableford ? 'Full handicap · configured allowance' : 'Full Course Handicap'}</option>
      <option value="group-low-v1">Strokes off lowest in saved playing group</option>
    </select></label>
    <small id={netHint}>SO = full captured CH minus the lowest CH in the whole saved group; personal tees apply.
      {(draft.kind === 'churchy' || draft.kind === 'wolf') && ' Specials remain personal gross.'}
      {!gameHandicapsSupported && ' Requires updated API support.'}</small>
  </div>;
  return (
    <form className="game-settings" onSubmit={submit} noValidate aria-label="Game settings">
      <fieldset disabled={disabled || matchLocked || draft.kind === 'churchy'
        && (draft.churchieVersion === 2 && !churchieV2Supported || draft.churchieVersion === 3 && !churchieV3Supported)}>
        <legend>Edit game</legend>
        <GameTemplatePicker templates={templates} onPick={pickTemplate} yours={yourTemplates} />
        {templateNote !== null && <p role="status">{templateNote}</p>}
        <label>Game type<select value={gameTypeValue(draft)}
          disabled={draft.kind === 'churchy' || existing && (internalOnly || draft.kind === 'match-play' || draft.kind === 'wolf' && draft.wolfVersion !== 2)} onChange={(event) => {
          const value = event.target.value;
          const sixesRotation = sixesChoice(value);
          if (sixesRotation !== undefined) {
            if (!sixesSupported || internalOnly || kindClosed('sixes')) return;
            const base = draft.kind === 'sixes' ? draft : defaultGameGroup(setGameKind(gameHandicapsSupported
              ? { ...draft, handicapRule: 'full-course-v1' } : draft, 'sixes', roster.length), groups, dotsIndividualPlayerCounts,
            draft.groupNumber ?? defaultGroupNumber);
            onChange(setSixesRotation(base, sixesRotation));
            return;
          }
          const kind = value;
          const nextKind = roundGameKinds.find((entry) => entry === kind);
          if (nextKind && kindClosed(nextKind)) return;
          if ((!internalOnly && (kind === 'stableford' || kind === 'ball-drop' || kind === 'skins'))
            || (kind === 'wolf' && (existing || wolfV2Supported)
              || !internalOnly && (kind === 'stroke-play' || kind === 'nassau' || kind === 'nines'
                || kind === 'match-play' && !existing)) && supportedGameKinds?.includes(kind)
            || kind === 'dots' && supportedGameKinds?.includes('dots')
            || kind === 'churchy' && churchieEnabled && churchieV3Supported && allowChurchieCreation && !setupLocked) {
            onChange(defaultGameGroup(setGameKind(gameHandicapsSupported
              ? { ...draft, handicapRule: 'full-course-v1' } : draft, kind, roster.length), groups, dotsIndividualPlayerCounts,
              (draft.kind === 'churchy' ? draft.churchieGroup : draft.groupNumber) ?? defaultGroupNumber));
          }
        }}>
          {!internalOnly && <><option value="stableford">Stableford</option><option value="ball-drop">Ball Drop</option><option value="skins">Skins</option>
          <option value="stroke-play" disabled={!supportedGameKinds?.includes('stroke-play')}>Stroke Play</option>
          <option value="nassau" disabled={setupLocked || !supportedGameKinds?.includes('nassau')}>Nassau · Match play</option>
          <option value="match-play" disabled={setupLocked || existing && draft.kind !== 'match-play' || !supportedGameKinds?.includes('match-play')}>Match Play · With presses</option>
          <option value="nines" disabled={setupLocked || !supportedGameKinds?.includes('nines') || kindClosed('nines')}>Nines · 9 points, 3 golfers</option>
          {(sixesSupported || draft.kind === 'sixes') && <>
            <option value="sixes-6" disabled={setupLocked || !sixesSupported || kindClosed('sixes')}>Sixes · High/Low, partners every 6</option>
            <option value="sixes-3" disabled={setupLocked || !sixesSupported || kindClosed('sixes')}>3s · High/Low, partners every 3</option></>}</>}
          <option value="wolf" disabled={setupLocked || !supportedGameKinds?.includes('wolf') || !existing && !wolfV2Supported
            || kindClosed('wolf')}>Wolf / PIG · Earned dots</option>
          <option value="dots" disabled={setupLocked || !supportedGameKinds?.includes('dots') || kindClosed('dots')}>Dots · Separate specials</option>
          {churchieEnabled && (draft.kind === 'churchy' || churchieV3Supported && allowChurchieCreation && !churchieLocked) && <option value="churchy">Churchie</option>}
        </select></label>
        {kindHint && <small>{kindHint}</small>}
        <label>Game name
          <input value={draft.name} disabled={draft.kind === 'churchy' && (churchieLocked || !churchieCustomNamesSupported)} maxLength={100} onChange={(event) => {
            onChange({ ...draft, name: event.target.value, preserveName: true });
          }} />
        </label>
        {draft.kind === 'nines' && <NinesSettings draft={draft} groups={groups} playerIds={rosterIds}
          playerName={(id) => roster.find((player) => player.playerId === id)?.displayName ?? 'Golfer'} onChange={onChange} />}
        {draft.kind === 'sixes' && <SixesSettings draft={draft} groups={groups} playerIds={rosterIds}
          playerName={(id) => roster.find((player) => player.playerId === id)?.displayName ?? 'Golfer'} onChange={onChange} />}
        {matchGame && <label>Playing group<select value={draft.groupNumber ?? ''} onChange={(event) => {
          const group = groups.find((entry) => entry.number === Number(event.target.value));
          if (group) onChange({ ...draft, groupNumber: group.number,
            ...(draft.kind === 'wolf' ? { wolfPlayers: group.playerIds } : {
              nassauSides: (draft.nassauSides ?? []).map((side) => ({ ...side, playerIds: side.playerIds.map(() => '') })),
            }) });
        }}><option value="">Choose saved playing group</option>
          {groups.filter((group) => draft.kind !== 'wolf' || group.playerIds.length === 4).map((group) =>
            <option key={group.number} value={group.number}>Group {group.number}</option>)}
        </select></label>}
        <section aria-label="Shared starting holes">
          {startGroups.map((group) => <p key={group.number}>Group {group.number} starts at hole {group.startingHole ?? holeNumbers[0] ?? '—'}.</p>)}
          <small>Shared by every game in the playing group. {setupLocked ? 'Locked by saved scoring.'
            : internalOnly ? 'Only authorized round setup can change the start; game editing does not grant setup access.'
              : 'Cancel game editing and change the start in round setup before scoring.'}</small>
        </section>
        {draft.kind === 'dots' && <DotsPlayingGroupSelect draft={draft} groups={groups}
          individualPlayerCounts={dotsIndividualPlayerCounts} ninesLinkSupported={ninesLinkedDotsSupported}
          onChange={(patch) => { onChange({ ...draft, ...patch }); }} />}
        {draft.kind === 'churchy' && <label>Churchie playing group<select value={draft.churchieGroup ?? ''} disabled={churchieLocked} onChange={(event) => {
          const group = groups.find((entry) => entry.number === Number(event.target.value));
          if (group?.playerIds.length === 4) onChange({ ...draft, churchieGroup: group.number, churchiePlayers: group.playerIds });
        }}>
          <option value="">Choose saved foursome</option>
          {groups.filter((entry) => entry.playerIds.length === 4).map((group) => <option key={group.number} value={group.number}>Group {group.number}</option>)}
        </select></label>}
        {draft.kind === 'churchy' && !churchieCustomNamesSupported
          && <small>Custom Churchie names are temporarily unavailable in this app version. Your saved name is unchanged.</small>}
        {!matchGame && draft.kind !== 'dots' && draft.kind !== 'skins' && draft.kind !== 'churchy' && draft.kind !== 'stroke-play'
          && draft.kind !== 'nines' && draft.kind !== 'sixes' && <label>Game format
          <select value={draft.format ?? 'individual'} onChange={(event) => {
            const value = event.target.value;
            if (value === 'individual' || value === 'two-net-better-ball' || value === 'two-net-aggregate' || value === 'four-two-net'
              || value === 'ball-drop-net-gross' || value === 'ball-drop-two-net' || value === 'ball-drop-three-net'
              || value === 'ball-drop-two-gross') {
              onChange(setFormat(draft, value === 'individual' ? undefined : value, roster.length));
            }
          }}>
            {stableford ? <><option value="individual">Individual Stableford</option>
            <option value="two-net-better-ball">2-man net Better Ball · best one</option>
            <option value="four-two-net">4-man 2-net Stableford · Standard or Modified preset</option>
            <option value="two-net-aggregate">2-man net Aggregate · both count</option></> : <>
              <option value="ball-drop-net-gross">1 Net + 1 Gross</option>
              <option value="ball-drop-two-net">2 Net</option>
              {showThreeNet && <option value="ball-drop-three-net">3 Net</option>}
              <option value="ball-drop-two-gross"
                disabled={setupLocked && draft.handicapRule === 'group-low-v1'}>2 Gross</option>
            </>}
          </select>
        </label>}
        {draft.kind !== 'churchy' && draft.kind !== 'dots' && <label>Score basis
          <select value={draft.basis} disabled={draft.format !== undefined || setupLocked && draft.handicapRule === 'group-low-v1'} onChange={(event) => {
            if (event.target.value === 'gross' || event.target.value === 'net') {
              onChange({ ...draft, basis: event.target.value,
                ...(event.target.value === 'gross' && draft.handicapRule === 'group-low-v1'
                  ? { handicapRule: 'full-course-v1' as const } : {}) });
            }
          }}>
            <option value="gross">Gross</option>
            <option value="net">Net</option>
          </select>
        </label>}
        {!usesAdvancedSection(draft) && netRuleField}
        {draft.kind === 'dots' && <small>{dotsNetHint(draft, games)} All specials and calls qualify on personal gross scores, never SO.</small>}
        {matchGame && <section aria-label={`${draft.kind === 'wolf' ? 'Wolf' : draft.kind === 'match-play' ? 'Match Play' : 'Nassau'} setup`}>
          <p>Configure before this round&apos;s first saved score. Setup locks once scoring starts.
            {draft.handicapRule === undefined && <> Legacy net uses captured CH off the lowest {draft.kind === 'nassau' || draft.kind === 'match-play' ? 'within each match' : 'of the four golfers'}.</>}</p>
          {draft.kind === 'wolf' ? <>
            <details><summary>Wolf rules</summary><p>Wolf tees last; choose a partner immediately after their drive, before the next drive, or pass all.
              Blind Wolf passes all after seeing drives (double); PIG is declared before any tee shots (triple).
              Timing is honor-system. Ties award zero; no carry.
              {draft.wolfVersion === 2 ? ' Partnered High and Low earn one dot each per winning teammate. Solo Blind Wolf earns two, PIG three, per winning golfer.'
                : ' Legacy transfer-balance rules are preserved; no dollar settlement.'}</p>
              {draft.wolfVersion === 2 && <p>Final two holes: the lowest earned total after the opening 7 or 16 holes chooses Wolf, including explicitly linked Dots.
                Ties use the next printed rotation. Saved selection survives later corrections.</p>}
            </details>
            {draft.wolfOrderMode ? <>
              <p>Choose the Wolf rotation on this group&apos;s first tee, before the Wolf declaration.</p>
              {!wolfOrderSupported && <p>First-tee Wolf order is temporarily unavailable.</p>}
            </> : <p>Saved Wolf order: {(draft.wolfPlayers ?? []).map((id) =>
              roster.find((entry) => entry.playerId === id)?.displayName ?? 'Golfer unavailable').join(' → ')}. Unchanged.</p>}
            {draft.wolfVersion === 2 && <>
              <label><input type="checkbox" checked={draft.wolfHighLowSweep ?? false}
                disabled={!wolfHighLowSweepSupported || legacyWolfSweep && !draft.wolfHighLowSweep}
                onChange={(event) => { onChange({ ...draft, wolfHighLowSweep: event.target.checked }); }} />
                High/Low Sweep · +1 dot per winning teammate
              </label>
              {!wolfHighLowSweepSupported && <small>High/Low Sweep is temporarily unavailable in this app version.</small>}
              {legacyWolfSweep && <small>Remove or explicitly convert the legacy linked High/Low Sweep in Dots before enabling this option.</small>}
              <label>$ per dot difference<span>$ <input aria-label="$ per dot difference" inputMode="decimal" value={draft.stake ?? ''}
                onChange={(event) => { onChange({ ...draft, stake: event.target.value }); }} /></span></label>
              <small>Optional dollars and cents. Blank or 0 means points-only; one individual settlement per opponent.</small>
              {!wolfV2Supported && <p>Earned Wolf editing is temporarily unavailable in this app version.</p>}
            </>}
            {draft.wolfVersion !== 2 && <p>Legacy Wolf · This game will not convert to earned-dot rules.</p>}
            <label>Allow PIG<input type="checkbox" checked={draft.allowPig ?? false} onChange={(event) => { onChange({ ...draft, allowPig: event.target.checked }); }} /></label>
          </> : <>
            <p>{draft.kind === 'match-play' ? 'One match and stake over the saved 9- or 18-hole playing circuit. Ties push; no carry.'
              : '18 holes only. Front 1–9, back 10–18 and overall are independent match bets. Ties push; no carry.'}</p>
            <label>{draft.kind === 'match-play' ? 'Match Play' : 'Nassau'} format<select value={draft.nassauVariant ?? 'singles'} onChange={(event) => {
              const value = event.target.value;
              if (value === 'singles' || value === 'three-way' || value === 'one-v-two' || value === 'two-v-two-best-ball' || value === 'two-v-two-aggregate') onChange(setNassauVariant(draft, value));
            }}><option value="singles">Singles · 1 vs 1</option><option value="three-way">Three-way · three pairwise matches</option>
              <option value="one-v-two">1 vs 2 · Best ball</option><option value="two-v-two-best-ball">2 vs 2 · Best ball</option>
              <option value="two-v-two-aggregate">2 vs 2 · Aggregate</option></select></label>
            {draft.nassauVariant === 'singles' && draft.nassauSides?.every((side) => side.playerIds.every((id) =>
              roster.some((player) => player.playerId === id))) && <p className="match-setup-preview">
              {draft.nassauSides.map((side) => side.playerIds.map((id) =>
                roster.find((player) => player.playerId === id)?.displayName ?? 'Golfer unavailable').join(' + ')).join(' vs ')}
            </p>}
            <NassauSideSettings draft={draft} roster={roster} groups={groups} onChange={onChange} />
            {(draft.kind === 'match-play' ? [{ label: 'Match', index: 2 }]
              : ['Front', 'Back', 'Overall'].map((label, index) => ({ label, index }))).map(({ label, index }) => <label key={label}>{label} stake per side · $<input inputMode="decimal"
              value={draft.nassauStakes?.[index] ?? ''} onChange={(event) => { onChange({ ...draft,
                nassauStakes: [0, 1, 2].map((position) => position === index ? event.target.value : draft.nassauStakes?.[position] ?? '') }); }} /></label>)}
            <button type="button" onClick={() => { onChange({ ...draft, nassauStakes: ['0', '0', '0'] }); }}>No planned money</button>
            <small>Enter dollars and cents, including explicit 0. No default stake or payment. Presses inherit their parent&apos;s stake and end hole.</small>
            <label>Automatic two-down presses<input type="checkbox" checked={draft.automaticPresses ?? false}
              onChange={(event) => { onChange({ ...draft, automaticPresses: event.target.checked }); }} /></label>
            <p>Manual presses are available from saved results. Each bet may automatically press once; nested presses may do the same, starting next hole.</p>
          </>}
        </section>}
        {draft.kind === 'dots' && !scoredDots && <DotsSettings draft={draft} groups={groups} players={roster} hidePlayingGroup
          v2Supported={dotsV2Supported}
          highLowSupported={dotsHighLowSupported}
          v3Supported={dotsV3Supported} locked={setupLocked} handicaps={courseHandicaps} defaultStartingHole={numbers[0]} existing={existing}
          manualSweepSupported={dotsManualSweepSupported}
          individualPlayerCounts={dotsIndividualPlayerCounts}
          {...(dotsSpecialKinds ? { supportedKinds: dotsSpecialKinds } : {})}
          {...(presetStore ? { presetStore } : {})} accountPresets={accountSpecials}
          wolves={games.filter((game) => game.kind === 'wolf')}
          nines={games.filter((game) => game.kind === 'nines')} ninesLinkSupported={ninesLinkedDotsSupported}
          sixes={games.filter((game) => game.kind === 'sixes')} sixesLinkSupported={sixesLinkedDotsSupported}
          advancedElsewhere onChange={(patch) => { onChange({ ...draft, ...patch }); }} />}
        {draft.kind === 'churchy' && <section aria-label="Churchie setup">
          {draft.churchieGroup && <h3>Group {draft.churchieGroup} · Churchie</h3>}
          {draft.churchieVersion === 3 && <>
            <label>Choose Churchie partners<select value={draft.churchieOrderMode ?? 'approach'} disabled={churchieLocked}
              onChange={(event) => {
                const mode = event.target.value;
                if (mode === 'tee' || mode === 'approach') onChange({ ...draft, churchieOrderMode: mode });
              }}><option value="approach">After the first approach shots</option><option value="tee">Set the order at the tee</option></select></label>
            {draft.churchieOrderMode === 'tee' ? <ChurchieOrderControls mode="tee" value={draft.churchiePlayers ?? []}
              players={(selectedChurchieGroup?.playerIds ?? []).flatMap((id) => {
                const player = roster.find((player) => player.playerId === id);
                return player ? [player] : [];
              })} circuit={circuit} disabled={churchieLocked}
              onChange={(ids) => { onChange({ ...draft, churchiePlayers: ids }); }} />
              : <p>Choose closest, farthest and next farthest in score entry after approaches on the group&apos;s first played hole.</p>}
            <fieldset disabled={churchieSettingsLocked} className="churchie-specials-container"><details className="game-specials-disclosure">
              <summary>Specials and presets · {(draft.churchieSpecialSelections ?? []).length} selected</summary>
              <DotSpecialsSettings mode="linked" context="churchie"
              specials={draft.churchieSpecialSelections ?? []}
              supportedKinds={dotsSpecialCatalog.map((special) => special.kind)}
              {...(presetStore ? { presetStore } : {})} accountPresets={accountSpecials}
              onChange={(specials) => { onChange({ ...draft, churchieSpecialSelections: specials }); }} />
            </details></fieldset>
          </>}
          {draft.churchieVersion !== 3 && (draft.churchiePlayers ?? []).map((id, index) => <label key={index}>P{index + 1}<select value={id} disabled={churchieLocked} onChange={(event) => {
            const ids = [...(draft.churchiePlayers ?? [])];
            const previousIndex = ids.indexOf(event.target.value);
            if (previousIndex >= 0) { ids[previousIndex] = id; ids[index] = event.target.value; onChange({ ...draft, churchiePlayers: ids }); }
          }}>{groups.find((group) => group.number === draft.churchieGroup)?.playerIds.map((playerId) => <option key={playerId} value={playerId}>
            {roster.find((player) => player.playerId === playerId)?.displayName ?? 'Golfer unavailable'}
          </option>)}</select></label>)}
          <details><summary>Partners and rules</summary>
          {draft.churchieVersion !== 3 && [1, 4, 7].map((number) => <p key={number}>Holes {number}–{number + 2} and {number + 9}–{number + 11}: {churchiePairs(draft.churchiePlayers ?? [], number)?.map((pair) =>
            pair.map((id) => roster.find((entry) => entry.playerId === id)?.displayName ?? 'Golfer unavailable').join(' + ')).join(' vs ') ?? 'Choose a foursome'}</p>)}
          {draft.churchieVersion === 3 && <p>Partners change every three played holes from the group&apos;s actual start.
            Closest + farthest, then closest + next farthest, then closest + the remaining golfer; repeat after nine played holes.
            Stakes 1, 2, 3 follow the playing circuit. Murphy presses multiply its configured units; Sweep uses its units times the current stake.</p>}
          <p>High and Low carry independently across all holes. Stakes 1, 2, 3 repeat; sweep adds only the current stake.
            Both partners earn the full dots. Net ball comparisons use the selected handicap rule and captured personal tees; specials remain gross.</p>
          {draft.churchieVersion === 2 && <p>Birdie 2 and Eagle 4 require exactly one and two under gross par respectively, never both.
            Sandy counts each qualifying occurrence on exact gross par. Sticky is a scorer-confirmed approach inside the flagstick; Other accepts whole dots.</p>}
          </details>
          <label>$ per dot<input aria-label="$ per dot" inputMode="decimal" value={draft.amountPerDotMinor ?? ''} onChange={(event) => {
            onChange({ ...draft, amountPerDotMinor: event.target.value });
          }} /></label>
          <small>{draft.churchieVersion === 3 ? 'Per-opponent planned settlement; blank or 0 is points-only. Nothing paid.'
            : draft.churchieVersion === 2 ? 'Per-opponent planned settlement; 0 is points-only. Nothing paid.'
            : 'Dollars and cents: 1.00 = $1 per dot; 0 = no planned money. Planned shared pot only, no payments.'}</small>
          {churchieLocked && <p>{churchieLockedNote(churchieSettingsLocked, scoredOrder === 'churchie' && !orderPending)}</p>}
        </section>}
        {draft.kind === 'skins' && <label>Carry tied skins forward
          <input type="checkbox" checked={draft.carryovers ?? false} onChange={(event) => {
            onChange({ ...draft, carryovers: event.target.checked,
              ...(event.target.checked && gameHandicapsSupported ? { carryOrder: 'shared-group-v1' as const } : {}) });
          }} />
        </label>}
        {!stableford && !matchGame && draft.kind !== 'churchy' && draft.kind !== 'dots' && draft.kind !== 'nines'
          && draft.kind !== 'sixes' && <p>Net uses the selected captured handicap rule. Numeric saved strokes only; pickup and DNF are ineligible.
          {draft.kind === 'stroke-play' ? ' Lowest score relative to personal par ranks first. Totals remain partial until all holes have numeric scores; pickup or DNF makes a valid stroke total unavailable.'
            : draft.kind === 'skins' ? ' All golfers must save a disposition before a hole is awarded. Final unclaimed skins remain unawarded.'
            : ' The lowest valid two-ball combination counts, from two different golfers. Par is 0, birdie −1, bogey +1. Lowest team total wins.'}</p>}
        {draft.format && <section className="game-teams" aria-label="Team assignments">
          <h4>Team assignments · this round and game only</h4>
          <p>Teams are separate from playing groups. Assign every current round golfer exactly once. Partners are never chosen automatically.</p>
          {stableford ? <p>{draft.format === 'two-net-better-ball' ? 'Highest one net points score per hole.'
            : draft.format === 'four-two-net' ? 'Highest two net points scores per hole; counting golfers may change each hole.' : 'Both net points scores count each hole.'}
            {' '}Team-hole points remain pending until every teammate has saved individual points.</p>
            : <p>Two different golfers count. Wait for all four saved dispositions; fewer than two numeric scores makes that hole unavailable.</p>}
          {draft.assignmentsCleared && <p role="status">Team size changed. Previous assignments were cleared; choose all members again.</p>}
          <p>{draft.teams?.length ?? 0} teams · {new Set(assigned.filter((id) => rosterIds.includes(id))).size}/{roster.length} golfers assigned</p>
          <label>Find teams or assigned golfers<input type="search" value={teamQuery} onChange={(event) => {
            setTeamQuery(event.target.value); setTeamPage(0);
          }} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} /></label>
          <label>Find golfers for member choices<input type="search" value={golferQuery} onChange={(event) => {
            setGolferQuery(event.target.value);
          }} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} /></label>
          <p>Searching and changing pages keeps all team selections, including choices outside the search.</p>
          {teams.slice(page * pageSize, (page + 1) * pageSize).map(({ team, index: teamIndex }) => <fieldset key={team.id}>
            <legend>Team {teamIndex + 1}</legend>
            <label>Team {teamIndex + 1} name
              <input value={team.name} maxLength={100} onChange={(event) => { onChange({
                ...draft, teams: draft.teams?.map((item) => item.id === team.id ? { ...item, name: event.target.value } : item),
              }); }} />
            </label>
            {team.playerIds.map((playerId, memberIndex) => <label key={memberIndex}>
              Team {teamIndex + 1} member {memberIndex + 1}
              <select value={playerId} onChange={(event) => { onChange({
                ...draft, teams: draft.teams?.map((item) => item.id === team.id ? {
                  ...item, playerIds: item.playerIds.map((id, index) => index === memberIndex ? event.target.value : id),
                } : item),
              }); }}>
                <option value="">Choose golfer</option>
                {playerId && !rosterIds.includes(playerId) && <option value={playerId}>Selected golfer · no longer in round</option>}
                {roster.filter((player) => player.playerId === playerId
                  || player.displayName.toLowerCase().includes(golferQuery.trim().toLowerCase())).map((player) => <option key={player.playerId} value={player.playerId}
                  disabled={player.playerId !== playerId && assigned.includes(player.playerId)}>
                  {player.displayName}{player.playerId !== playerId && assigned.includes(player.playerId) ? ' · already assigned' : ''}
                </option>)}
              </select>
            </label>)}
          </fieldset>)}
          {teams.length === 0 && <p>No teams match your search. All selections are retained.</p>}
          {teams.length > pageSize && <nav className="game-actions" aria-label="Team assignment pages">
            <button type="button" disabled={page === 0} onClick={() => { setTeamPage(page - 1); }}>Previous teams</button>
            <span>Page {page + 1} of {Math.ceil(teams.length / pageSize)}</span>
            <button type="button" disabled={(page + 1) * pageSize >= teams.length} onClick={() => { setTeamPage(page + 1); }}>Next teams</button>
          </nav>}
          <p role="status">{teamFeedback ?? `All ${String(roster.length)} golfers assigned in full ${String(teamSize(draft.format))}-person teams.`}</p>
          {roster.some((player) => !assigned.includes(player.playerId)) && <p>Unassigned golfers: {roster.filter((player) =>
            !assigned.includes(player.playerId)).length}. Use the member choices to assign them manually.</p>}
          {(draft.teams ?? []).flatMap((team) => team.playerIds).length !== roster.length && <div>
            <p>If the roster size changed, reset the team slots to fit the current round. This clears all member selections; assign the teams again before saving.</p>
            <button type="button" disabled={roster.length < teamSize(draft.format) || roster.length % teamSize(draft.format) !== 0}
              onClick={() => { onChange(resetTeamAssignments(draft, roster.length)); }}>Reset team assignments</button>
          </div>}
        </section>}
        {advanced && <AdvancedGameSettings inUse={advancedOptionsInUse(draft, advancedSupport)}>
          {netRuleField}
          {draft.kind === 'dots' && <DotsAdvancedSettings draft={draft} v3Supported={dotsV3Supported}
            highLowSupported={dotsHighLowSupported} manualSweepSupported={dotsManualSweepSupported} locked={setupLocked}
            onChange={(patch) => { onChange({ ...draft, ...patch }); }} />}
          {draft.kind === 'churchy' && <ChurchieLegacySettings draft={draft} onChange={onChange} locked={churchieLocked}
            settingsLocked={churchieSettingsLocked} v3Supported={churchieV3Supported} onUpgrade={upgradeChurchie} />}
          {stableford && draft.basis === 'net' && draft.handicapRule !== 'group-low-v1' && <div><label>Handicap allowance (%)
          <input inputMode="numeric" aria-describedby={allowanceHint} value={draft.allowance}
            onChange={(event) => { onChange({ ...draft, allowance: event.target.value, allowanceConfigured: true }); }} />
        </label><small id={allowanceHint}>Whole percent, 1–100.</small></div>}
          {stableford && <label>Points preset
          <select value={draft.preset} onChange={(event) => {
            if (event.target.value === 'standard' || event.target.value === 'modified') {
              onChange(setPreset(draft, event.target.value));
            }
          }}>
            <option value="standard">Standard</option>
            <option value="modified">Modified Stableford</option>
          </select>
        </label>}
          {stableford && <><div className="game-scroll" role="region" aria-label="Editable points table" tabIndex={0}>
          <table>
            <caption>Points by strokes relative to par</caption>
            <thead><tr><th scope="col">Relative to par</th><th scope="col">Points</th></tr></thead>
            <tbody>
              <tr><th scope="row">Better than listed</th><td>
                <input aria-label="Better than listed points" inputMode="text" value={draft.better}
                  onChange={(event) => { onChange({ ...draft, better: event.target.value }); }} />
              </td></tr>
              {draft.rows.map((row) => <tr key={row.scoreToPar}>
                <th scope="row">{scoreLabel(row.scoreToPar)}</th>
                <td><input aria-label={`Points at ${String(row.scoreToPar)} relative to par`} inputMode="text"
                  value={row.points} onChange={(event) => { onChange({
                    ...draft, rows: draft.rows.map((item) => item.scoreToPar === row.scoreToPar
                      ? { ...item, points: event.target.value } : item),
                  }); }} /></td>
              </tr>)}
              <tr><th scope="row">Worse than listed</th><td>
                <input aria-label="Worse than listed points" inputMode="text" value={draft.worse}
                  onChange={(event) => { onChange({ ...draft, worse: event.target.value }); }} />
              </td></tr>
            </tbody>
          </table>
        </div>
        <div className="game-actions">
          <button type="button" disabled={draft.rows.length >= maximumPointsRows}
            onClick={() => { onChange(addBand(draft, 'better')); }}>Add better band</button>
          <button type="button" disabled={draft.rows.length >= maximumPointsRows}
            onClick={() => { onChange(addBand(draft, 'worse')); }}>Add worse band</button>
        </div>
        <p className="game-hint">Pickup and DNF receive the lowest configured points. Enter strokes on the scorecard.</p></>}
          {draft.kind === 'nassau' && <div><label>Starting-hole order
          <select value={draft.playOrder ?? 'legacy'} aria-describedby={startHint} disabled={setupLocked || !gameHandicapsSupported}
            onChange={(event) => { if (event.target.value === 'shared-group-v1') onChange({ ...draft, playOrder: 'shared-group-v1' }); }}>
            {!draft.playOrder && <option value="legacy">Saved printed order · unchanged</option>}
            <option value="shared-group-v1">Shared group circuit</option>
          </select></label>
          <small id={startHint}>Front remains holes 1–9, Back remains 10–18; each bet follows actual played order.</small>
        </div>}
          {draft.kind === 'skins' && draft.carryovers && <div><label>Skins carry order
          <select value={draft.carryOrder ?? 'legacy'} aria-describedby={carryHint} disabled={setupLocked || !gameHandicapsSupported}
            onChange={(event) => { if (event.target.value === 'shared-group-v1') onChange({ ...draft, carryOrder: 'shared-group-v1' }); }}>
            {!draft.carryOrder && <option value="legacy">Saved printed order · unchanged</option>}
            <option value="shared-group-v1">One foursome · shared starting-hole circuit</option>
          </select></label>
          <small id={carryHint}>New or changed carryovers require exactly one saved foursome in the entire round. Unchanged legacy carries are retained.</small>
        </div>}
        </AdvancedGameSettings>}
      </fieldset>
      {scoredDots && <fieldset disabled={disabled} className="scored-dots-settings">
        <legend>Dots settings</legend>
        <DotsSettings draft={draft} groups={groups} players={roster} hidePlayingGroup
          v2Supported={dotsV2Supported} highLowSupported={dotsHighLowSupported} v3Supported={dotsV3Supported}
          locked handicaps={courseHandicaps} defaultStartingHole={numbers[0]} existing={existing}
          manualSweepSupported={dotsManualSweepSupported} individualPlayerCounts={dotsIndividualPlayerCounts}
          {...(dotsSpecialKinds ? { supportedKinds: dotsSpecialKinds } : {})}
          {...(presetStore ? { presetStore } : {})} accountPresets={accountSpecials}
          wolves={games.filter((game) => game.kind === 'wolf')}
          nines={games.filter((game) => game.kind === 'nines')} ninesLinkSupported={ninesLinkedDotsSupported}
          sixes={games.filter((game) => game.kind === 'sixes')} sixesLinkSupported={sixesLinkedDotsSupported}
          onChange={(patch) => { onChange({ ...draft, ...patch }); }} />
      </fieldset>}
      {scoredSides && <fieldset disabled={disabled} className="locked-stake-settings">
        <legend>Sides</legend>
        <NassauSideSettings draft={draft} roster={roster} groups={groups} onChange={onChange} />
      </fieldset>}
      {scoredOrder !== null && <fieldset disabled={disabled || orderPending} className="locked-stake-settings">
        <legend>{partnerOrderLegend(scoredOrder)}</legend>
        {orderPending ? <p>Choose the order on this group&apos;s first hole first.</p>
          : <PartnerOrderSettings labels={partnerOrderLabels(draft)} order={partnerOrder(draft)} roster={roster}
            onChange={(order) => { onChange(withPartnerOrder(draft, order)); }} />}
      </fieldset>}
      {matchLocked && !scoredDots && <LockedStakeSettings draft={draft} disabled={disabled} onChange={onChange} />}
      {scoredRules && <ScoredRuleSettings draft={draft} disabled={disabled} gameHandicapsSupported={gameHandicapsSupported}
        wolfHighLowSweepSupported={wolfHighLowSweepSupported} legacyWolfSweep={legacyWolfSweep} onChange={onChange} />}
      {matchLocked && <p>{lockedGameNote(stakeEditable, scoredEditable && scoredSettingsSupported, scoredSides,
        orderPending ? null : scoredOrder)}</p>}
      {draft.kind === 'churchy' && draft.churchieVersion === 2 && !churchieV2Supported
        && <p>Churchie edits are temporarily unavailable in this app version. Saved games are unchanged.</p>}
      {draft.kind === 'churchy' && draft.churchieVersion === 3 && !churchieV3Supported
        && <p>Updated Churchie edits are temporarily unavailable in this app version. Saved games are unchanged.</p>}
      {draft.kind !== 'churchy' && supportedGameKinds === undefined && <p>Stroke Play, Wolf and Nassau setup are temporarily unavailable in this app version.</p>}
      {notice && <p ref={noticeRef} role="status" className="game-notice">{notice}</p>}
      <div className="game-actions">
        <button type="submit" disabled={disabled || matchLocked && !scoredEditable || saveDisabled
          || draft.kind === 'dots' && draft.dotsMode === 'rotating' && !dotsV2Supported
          || draft.kind === 'dots' && (draft.dotsMode ?? 'individual') === 'individual'
            && dotsPlayerCount > 0 && !dotsIndividualPlayerCounts.includes(dotsPlayerCount)
          || draft.kind === 'churchy' && draft.churchieVersion === 2 && !churchieV2Supported
          || draft.kind === 'churchy' && draft.churchieVersion === 3 && !churchieV3Supported
          || draft.format !== undefined && !buildGame(draft, rosterIds)
          || (draft.kind === 'nines' || draft.kind === 'sixes') && !buildGame(draft, rosterIds)}>{retry ? 'Retry save' : 'Save game'}</button>
        <button type="button" disabled={cancelDisabled} onClick={onCancel}>Cancel editing</button>
      </div>
      {templateLibrary !== undefined && <div className="game-templates-account">
        {/* An existing game has no template picker, so a failed read is shown here, where it matters. */}
        {existing && savedTemplates.state.status === 'error' && <TemplatesLoadError
          message={savedTemplates.state.message} retry={savedTemplates.retry} />}
        <SaveAsTemplate game={buildGame(draft, rosterIds)} suggestedName={draft.name}
          library={templateLibrary} saved={savedTemplates} />
        <ManageTemplates saved={savedTemplates} library={templateLibrary} />
      </div>}
    </form>
  );
}
