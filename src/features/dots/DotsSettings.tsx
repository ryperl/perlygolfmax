import { useId, type ReactNode } from 'react';
import type { DotsGameDefinition, DotsSpecialKind, DotsSpecialSelection } from '../../domain/dots';
import type { DotPresetStore } from '../../client/dot-presets';
import type { RoundGroup } from '../../domain/setup';
import type { WolfGameDefinition } from '../../domain/wolf';
import type { NinesGameDefinition } from '../../domain/nines';
import { ninesPlayerCount } from '../../domain/nines';
import type { SixesGameDefinition } from '../../domain/sixes';
import { sixesGameName } from '../../domain/sixes';
import type { NassauGameDefinition } from '../../domain/nassau';
import type { GameHandicapRule } from '../../domain/game-handicaps';
import { gameHandicap } from '../../domain/game-handicaps';
import type { PlayerCourseHandicap } from '../../domain/scoring';
import { dotsSpecialCatalog } from '../../domain/dots';
import { formatMoney, parseMoney } from '../../domain/money';
import { DotSpecialsSettings } from './DotSpecialsSettings';
import type { PresetFitRules } from './dot-preset-options';
import { dotSpecialModeCompatible, fitPreset, legacyDotsSpecialKinds } from './dot-preset-options';
import { useFollowedPreset } from './use-followed-preset';
import { dotsModeChange } from './dots-mode-change';
import { HighLowRuleSelect, LegacySweepControls, RotatingUpgradeButton } from './DotsAdvancedSettings';
import { hasLegacySweep } from './dots-advanced';
import { FirstTeamsChoice } from './FirstTeamsChoice';
import './dots-settings.css';
import type { AccountSpecialsPresets } from './account-presets';
import type { NassauDotPriceDraft } from './nassau-dot-price';
import { NassauDotPriceField } from './NassauDotPriceField';
import { linkableNassaus, nassauGolferIds, nassauHasPartners, nassauLinkGroups, nassauLinkHint } from './nassau-link';

export interface DotsSetupDraft {
  readonly groupNumber?: number;
  readonly dotsMode?: DotsGameDefinition['mode'];
  readonly dotsVersion?: 1 | 2 | 3;
  readonly dotsOrderMode?: 'tee-flip' | 'approach';
  readonly dotsRotationHoles?: 3 | 6;
  readonly dotsHighLow?: boolean;
  readonly dotsHighLowHandicapRule?: GameHandicapRule;
  readonly dotsPlayers?: readonly string[];
  readonly dotsPlayerIds?: readonly string[];
  readonly dotsSpecials?: readonly DotsSpecialSelection[];
  readonly dotsSweepRule?: 'manual-v1';
  readonly dotsLegacySweep?: boolean;
  readonly linkedGameId?: string;
  readonly stake?: string;
  /** Only on Dots linked to a Nassau; undefined clears it when the link moves elsewhere. */
  readonly nassauDotPrice?: NassauDotPriceDraft | undefined;
}

interface DotsPlayingGroupProps {
  readonly draft: DotsSetupDraft;
  readonly groups: readonly RoundGroup[];
  readonly onChange: (patch: DotsSetupDraft) => void;
  readonly individualPlayerCounts?: readonly number[];
  /** The API accepts Dots linked to a Nines group of three. */
  readonly ninesLinkSupported?: boolean;
  /** Groups with a Nassau linked Dots may join: there a group of two or three may link too. */
  readonly nassauLinkGroups?: readonly number[];
}

interface GroupLinks {
  readonly ninesLinkSupported: boolean;
  /** The group has a Nassau that linked Dots may join. */
  readonly nassauLink: boolean;
}

function supportsGroup(mode: DotsGameDefinition['mode'], size: number, individualPlayerCounts: readonly number[],
  links: GroupLinks = { ninesLinkSupported: false, nassauLink: false }) {
  if (mode === 'individual') return size >= 1 && size <= 4 && individualPlayerCounts.includes(size);
  if (mode === 'linked' && links.ninesLinkSupported && size === ninesPlayerCount) return true;
  // A Nassau may be singles or three-way in a group of two or three; its Dots plays the Nassau's golfers.
  if (mode === 'linked' && links.nassauLink && size >= 2) return true;
  return size === 4;
}

export function DotsPlayingGroupSelect({ draft, groups, onChange, individualPlayerCounts = [4],
  ninesLinkSupported = false, nassauLinkGroups = [] }: DotsPlayingGroupProps) {
  const eligibleGroup = (entry: RoundGroup) => supportsGroup(draft.dotsMode ?? 'individual', entry.playerIds.length,
    individualPlayerCounts, { ninesLinkSupported, nassauLink: nassauLinkGroups.includes(entry.number) });
  const partnerMode = (draft.dotsMode ?? 'individual') !== 'individual';
  const smallerGroupClosed = partnerMode && groups.some((entry) => !eligibleGroup(entry));
  return <><label>Dots playing group<select value={draft.groupNumber ?? ''} onChange={(event) => {
    const selected = groups.find((entry) => entry.number === Number(event.target.value));
    if (selected && eligibleGroup(selected)) onChange({ groupNumber: selected.number,
      dotsPlayers: selected.playerIds, dotsPlayerIds: selected.playerIds, linkedGameId: '', nassauDotPrice: undefined,
      ...(selected.playerIds.length === 1 ? { stake: '' } : {}) });
  }}><option value="">Choose saved playing group</option>{groups.filter((entry) =>
    eligibleGroup(entry) || entry.number === draft.groupNumber).map((entry) =>
    <option key={entry.number} value={entry.number} disabled={!eligibleGroup(entry)}>
      Group {entry.number}{entry.playerIds.length === 4 ? '' : ` · ${String(entry.playerIds.length)} ${entry.playerIds.length === 1 ? 'player' : 'players'}`}</option>)}</select></label>
    {smallerGroupClosed && <small>This way of playing Dots needs a foursome. For a smaller group, choose Individual first.</small>}
  </>;
}

/** The shared money line shown under the linked game picker; a Nassau link has its own price instead. */
function linkedRateText(wolf: WolfGameDefinition | undefined, nines: NinesGameDefinition | undefined,
  sixes: SixesGameDefinition | undefined): string {
  if (nines) {
    const rate = nines.stakeMinor ? `${formatMoney(nines.stakeMinor, 'USD')} per point difference` : 'No money configured';
    return `Nines: each golfer plays alone · ${rate}`;
  }
  if (sixes) {
    const rate = sixes.stakeMinor ? `${formatMoney(sixes.stakeMinor, 'USD')} per point difference` : 'No money configured';
    return `${sixesGameName(sixes.rotationHoles)}: current partners from the saved order · ${rate}`;
  }
  const rate = wolf?.stakeMinor == null ? 'No money configured' : `${formatMoney(wolf.stakeMinor, 'USD')} per dot difference`;
  return `Wolf sides and multiplier · Shared rate: ${rate}`;
}

/** The Dots mode as one value: rotating games carry their rotation length. */
function modeValue(draft: DotsSetupDraft): string {
  const mode = draft.dotsMode ?? 'individual';
  return mode === 'rotating' ? `rotating-${String(draft.dotsRotationHoles ?? 3)}` : mode;
}

/** What the linked mode is called: named after the only game it can join, or "Link to a game". */
function linkChoiceLabel(ninesTrio: boolean, otherLinksSupported: boolean, groupHasNassau: boolean): string {
  if (ninesTrio && !groupHasNassau) return 'Link to Nines';
  if (otherLinksSupported || groupHasNassau) return 'Link to a game';
  return 'Link to Wolf';
}

/** The Dots modes as one row of equal choices, in the order the group plays them most. */
function dotsModeChoices(linkLabel: string): readonly { value: string; label: string }[] {
  return [{ value: 'rotating-3', label: '3s' }, { value: 'rotating-6', label: '6s' },
    { value: 'individual', label: 'Individual' }, { value: 'fixed', label: 'Fixed partners' },
    { value: 'linked', label: linkLabel }];
}

interface ModeLimits {
  readonly locked: boolean;
  readonly smallGroup: boolean;
  /** A group of two or three that may still link: to its Nines game, or to a Nassau of its golfers. */
  readonly smallGroupLink: boolean;
  readonly v2Supported: boolean;
  readonly existing: boolean;
  readonly version: 1 | 2 | 3 | undefined;
}

/** A saved game keeps its rules family, and partner modes need a foursome. */
function dotsModeChoiceDisabled(value: string, limits: ModeLimits): boolean {
  const { locked, smallGroup, smallGroupLink, v2Supported, existing, version } = limits;
  if (locked) return true;
  const newerRules = existing && (version === 2 || version === 3);
  if (value === 'rotating-3' || value === 'rotating-6') return smallGroup || !v2Supported || existing && version === 1;
  if (value === 'individual') return newerRules;
  if (value === 'fixed') return smallGroup || newerRules;
  return smallGroup && !smallGroupLink || newerRules;
}

/** One line on what the chosen mode means for whose dots count together. */
function dotsModeHint(mode: DotsGameDefinition['mode'], rotationHoles: 3 | 6, linkedToNines: boolean,
  linkedNassau: NassauGameDefinition | undefined): string {
  if (mode === 'rotating') return `Partners change every ${String(rotationHoles)} holes, and you share dots with your partner.`;
  if (mode === 'fixed') return 'The same partners all round, and you share dots with your partner.';
  if (mode === 'linked' && linkedToNines) return 'Linked to Nines: every golfer is their own side, and nothing is shared.';
  if (mode === 'linked' && linkedNassau) return nassauLinkHint(linkedNassau.variant);
  if (mode === 'linked') return 'Sides come from the linked game, and dots follow them.';
  return 'Every golfer for themselves: each keeps their own dots, and nothing is shared.';
}

interface DotsStepProps {
  readonly cards: boolean;
  readonly numbered: boolean;
  readonly number: number;
  readonly title: string;
  readonly label?: string;
  readonly children: ReactNode;
}

/**
 * One Dots setup step: a numbered card in the game form, or a titled section elsewhere. The card repeats
 * the game form's question-card markup (same classes, region named by its title) instead of importing it,
 * because a feature reaches another only through its index, and games already depends on dots.
 */
function DotsStep({ cards, numbered, number, title, label, children }: DotsStepProps) {
  const headingId = useId();
  if (cards) return <section className="game-question" aria-labelledby={headingId}>
    <h3 className="game-question-title">
      <span className="game-question-number" aria-hidden="true">{number}</span>
      <span id={headingId}>{title}</span>
    </h3>
    {children}
  </section>;
  return <section aria-label={label ?? title}>
    <h4>{numbered ? `${String(number)}. ${title}` : title}</h4>
    {children}
  </section>;
}

/** The empty choice in the linked game picker, naming the games this group can link to. */
function linkPlaceholder(hasNines: boolean, hasSixes: boolean, hasNassau: boolean): string {
  if (hasNassau) return 'Choose the game to link';
  if (hasNines) return 'Choose compatible Wolf or Nines game';
  if (hasSixes) return 'Choose compatible Wolf, Sixes or 3s game';
  return 'Choose compatible Wolf game';
}

/** How the selected specials score, shown with the specials grid. */
function DotsSpecialsNotes({ specials, manualSweep, manualSweepSupported }: {
  readonly specials: readonly DotsSpecialSelection[];
  readonly manualSweep: boolean;
  readonly manualSweepSupported: boolean;
}) {
  const selected = (kind: DotsSpecialKind) => specials.some((special) => special.kind === kind);
  return <>
    {!manualSweepSupported && <small>Manual Sweep is temporarily unavailable in this app version.</small>}
    <small>Qualifying scores are gross. Automatic dots are calculated from saved scores and selections.</small>
    {manualSweep && selected('sweep')
      && <small>Manual Sweep is a separate agreed bonus. Never enter it to repeat an automatic sweep.</small>}
    {selected('king-of-the-hill')
      && <small>King of the Hill is an individual round bonus, not a shared hole award.</small>}
  </>;
}

/** The High/Low rules the draft would save: rotating version 3 games use High/Low version 2. */
function describedHighLowVersion(draft: DotsSetupDraft): 1 | 2 | undefined {
  if (draft.dotsMode !== 'rotating' || !draft.dotsHighLow) return undefined;
  if (draft.dotsVersion === 3) return 2;
  return 1;
}

export function DotsSettings({ draft, groups, players, wolves, nines = [], ninesLinkSupported = false,
  sixes = [], sixesLinkSupported = false, nassaus = [], nassauLinkSupported = false, onChange,
  v2Supported = false, individualPlayerCounts = [4],
  supportedKinds, presetStore, accountPresets, hidePlayingGroup = false, manualSweepSupported = false, highLowSupported = false,
  v3Supported = false, locked = false, handicaps = [], defaultStartingHole, existing = true, advancedElsewhere = false,
  stakeElsewhere = false, firstStep, stepsBeforeReview }: {
  readonly draft: DotsSetupDraft;
  readonly groups: readonly RoundGroup[];
  readonly players: readonly { readonly playerId: string; readonly displayName: string }[];
  readonly wolves: readonly WolfGameDefinition[];
  /** Nines games in the round; a group of three may link Dots to its Nines game. */
  readonly nines?: readonly NinesGameDefinition[];
  readonly ninesLinkSupported?: boolean;
  /** Sixes games (Sixes or 3s) in the round; a foursome may link Dots to its Sixes game. */
  readonly sixes?: readonly SixesGameDefinition[];
  readonly sixesLinkSupported?: boolean;
  /** Nassau games in the round; Dots may link to one in its group, playing the Nassau's golfers. */
  readonly nassaus?: readonly NassauGameDefinition[];
  /** The API accepts Dots linked to a Nassau (`nassauDots` on the round). */
  readonly nassauLinkSupported?: boolean;
  readonly onChange: (patch: DotsSetupDraft) => void;
  readonly v2Supported?: boolean;
  readonly individualPlayerCounts?: readonly number[];
  readonly supportedKinds?: readonly DotsSpecialKind[];
  readonly presetStore?: DotPresetStore;
  readonly accountPresets?: AccountSpecialsPresets | undefined;
  readonly hidePlayingGroup?: boolean;
  readonly manualSweepSupported?: boolean;
  readonly highLowSupported?: boolean;
  readonly v3Supported?: boolean;
  /**
   * Saved scoring locks the golfers, mode, link, partners, first-team method and whether High/Low is
   * played. Specials, Sweep rules, the High/Low handicap rule and the stake stay editable.
   */
  readonly locked?: boolean;
  readonly handicaps?: readonly PlayerCourseHandicap[];
  readonly defaultStartingHole?: number | undefined;
  readonly existing?: boolean;
  /**
   * The game form shows the High/Low rule, the version 2 upgrade and legacy Sweep in its Advanced
   * section, so they are left out here.
   */
  readonly advancedElsewhere?: boolean;
  /**
   * The game form asks for the stake in its own numbered Stake card, so the field is left out here, and
   * so are this section's step numbers, which would clash with the cards' numbers.
   */
  readonly stakeElsewhere?: boolean;
  /** The game form's next card number: each Dots step then shows as its own numbered card. */
  readonly firstStep?: number;
  /** The game form's own cards (golfers, stake), shown after the Dots questions and before the review. */
  readonly stepsBeforeReview?: {
    readonly count: number;
    readonly render: (firstNumber: number) => ReactNode;
  };
}) {
  const modeName = useId();
  const modeHintId = useId();
  const group = groups.find((entry) => entry.number === draft.groupNumber);
  const linkedWolf = wolves.find((game) => game.id === draft.linkedGameId);
  const linkedNines = nines.find((game) => game.id === draft.linkedGameId);
  const linkedSixes = sixes.find((game) => game.id === draft.linkedGameId);
  const linkedNassau = nassaus.find((game) => game.id === draft.linkedGameId);
  const specials = draft.dotsSpecials ?? [];
  const mode = draft.dotsMode ?? 'individual';
  const solo = mode === 'individual' && group?.playerIds.length === 1;
  const smallGroup = group !== undefined && group.playerIds.length !== 4;
  const groupNines = ninesLinkSupported ? nines.filter((game) => game.groupNumber === draft.groupNumber) : [];
  const ninesTrio = group?.playerIds.length === ninesPlayerCount && groupNines.length > 0;
  const groupSixes = sixesLinkSupported ? sixes.filter((game) => game.groupNumber === draft.groupNumber) : [];
  const groupNassaus = nassauLinkSupported ? linkableNassaus(nassaus, draft.groupNumber) : [];
  const smallGroupLink = ninesTrio || smallGroup && groupNassaus.length > 0;
  const linkTargets = [...wolves.filter((game) => game.version === 2 && game.groupNumber === draft.groupNumber),
    ...groupNines, ...groupSixes, ...groupNassaus];
  // Nines golfers each play alone, so a Nines link follows individual Dots rules for specials.
  const linkedToNines = mode === 'linked' && (linkedNines !== undefined || ninesTrio && linkedNassau === undefined);
  const specialsMode = linkSpecialsMode(draft);
  const legacySweep = hasLegacySweep(draft);
  const manualSweep = draft.dotsSweepRule === 'manual-v1' || manualSweepSupported && !legacySweep;
  const compatible = (kind: DotsSpecialKind, mode: DotsGameDefinition['mode']) => dotSpecialModeCompatible(kind, mode, manualSweep);
  const updated = draft.dotsVersion === 3;
  const rule = draft.dotsHighLowHandicapRule ?? 'full-course-v1';
  const netAvailable = updated ? v3Supported : highLowSupported;
  const name = (id: string) => players.find((player) => player.playerId === id)?.displayName ?? 'Golfer unavailable';
  const format = (value: number | null) => value === null ? 'Unavailable' : value < 0 ? `+${String(-value)}` : String(value);
  const rate = draft.stake?.trim() ? parseMoney(draft.stake) : 0;
  const rotationHoles = draft.dotsRotationHoles ?? 3;
  const scoringShown = mode === 'rotating' && (updated || rotationHoles === 3);
  // Steps number on from the game form's own cards when it passes firstStep.
  const base = firstStep ?? 1;
  const rotatingSteps = scoringShown ? 2 : 1;
  const afterDots = base + 1 + (mode === 'rotating' ? rotatingSteps : 0);
  const reviewNumber = afterDots + (stepsBeforeReview?.count ?? 0);
  const cards = firstStep !== undefined;
  const stepProps = { cards, numbered: !stakeElsewhere };
  /**
   * The mode whose special rules a draft follows. Nines golfers, and Nassau golfers without a partner (singles,
   * three-way, 1v2), each play alone, so those links follow individual Dots rules: no Assassin.
   */
  function linkSpecialsMode(next: DotsSetupDraft): DotsGameDefinition['mode'] {
    const nextMode = next.dotsMode ?? 'individual';
    if (nextMode !== 'linked') return nextMode;
    const nassau = nassaus.find((game) => game.id === next.linkedGameId);
    if (nassau) return nassauHasPartners(nassau.variant) ? 'linked' : 'individual';
    if (nines.some((game) => game.id === next.linkedGameId) || ninesTrio) return 'individual';
    return 'linked';
  }
  /** What the specials must fit for a draft: presets are matched and fitted against the same rules as the grid. */
  function specialRules(next: DotsSetupDraft): PresetFitRules {
    return { mode: linkSpecialsMode(next), supportedKinds: supportedKinds ?? legacyDotsSpecialKinds,
      manualSweep: next.dotsSweepRule === 'manual-v1' || manualSweepSupported && !hasLegacySweep(next),
      highLowSweep: describedHighLowVersion(next) === 2 };
  }
  const followed = useFollowedPreset(specials, specialRules(draft), existing);
  /**
   * Changes how Dots is played. In a new game the picked preset follows the change, so Individual to 3s brings
   * Assassin back; specials the user set by hand, and every saved game, keep only what the change itself does.
   */
  function changePlay(patch: DotsSetupDraft) {
    const next = { ...draft, ...patch };
    const preset = existing ? null : followed.preset;
    if (preset === null) {
      if (patch.dotsSpecials !== undefined) followed.stop(patch.dotsSpecials);
      onChange(patch);
      return;
    }
    const rules = specialRules(next);
    const refitted = fitPreset(preset, rules, 'dots').specials;
    followed.follow(preset, refitted);
    const manualSweepOn = rules.manualSweep && refitted.some((special) => special.kind === 'sweep');
    onChange({ ...patch, dotsSpecials: refitted, ...(manualSweepOn ? { dotsSweepRule: 'manual-v1' } : {}) });
  }
  const modeLocked = (value: string) => dotsModeChoiceDisabled(value, { locked, smallGroup, smallGroupLink, v2Supported,
    existing, version: draft.dotsVersion });
  const groupPlayers = group?.playerIds ?? [];
  /** Leaving a Nassau link: the price goes, and Dots plays the whole group again. */
  const leaveNassau: DotsSetupDraft = draft.nassauDotPrice === undefined ? {}
    : { nassauDotPrice: undefined, dotsPlayers: groupPlayers, dotsPlayerIds: groupPlayers };
  /**
   * Changing mode away from a Nassau link also clears the link itself. Otherwise switching back to "Link to a game"
   * would show the Nassau still chosen but without its price or golfers, and the save would be refused.
   */
  const leaveNassauMode: DotsSetupDraft = draft.nassauDotPrice === undefined ? {}
    : { ...leaveNassau, linkedGameId: '' };
  /**
   * Links Dots to a game. A Nassau brings its price and golfers, keeps only the specials its format allows, and
   * makes a Sweep manual, because a Nassau plays no High/Low. Sixes owns the automatic High/Low Sweep, so a
   * Sweep linked to it is manual too.
   */
  function changeLink(linkedGameId: string) {
    const sweepEntered = specials.some((special) => special.kind === 'sweep');
    const nassau = nassaus.find((game) => game.id === linkedGameId);
    if (nassau) {
      const golfers = nassauGolferIds(nassau);
      const allowed: DotsGameDefinition['mode'] = nassauHasPartners(nassau.variant) ? 'linked' : 'individual';
      changePlay({ linkedGameId, nassauDotPrice: draft.nassauDotPrice ?? { kind: 'half-front' },
        dotsPlayers: golfers, dotsPlayerIds: golfers,
        dotsSpecials: specials.filter((special) => compatible(special.kind, allowed)),
        ...(sweepEntered ? { dotsSweepRule: 'manual-v1' as const, dotsLegacySweep: false } : {}) });
      return;
    }
    if (nines.some((game) => game.id === linkedGameId)) {
      changePlay({ ...leaveNassau, linkedGameId,
        dotsSpecials: specials.filter((special) => compatible(special.kind, 'individual')) });
      return;
    }
    if (sixes.some((game) => game.id === linkedGameId) && sweepEntered) {
      changePlay({ ...leaveNassau, linkedGameId, dotsSweepRule: 'manual-v1', dotsLegacySweep: false });
      return;
    }
    changePlay({ ...leaveNassau, linkedGameId });
  }
  return <section className="dots-settings" aria-label="Dots setup">
    <DotsStep {...stepProps} number={base} title="How are you playing Dots?">
    <div className="dots-setup-fields">
    {!hidePlayingGroup && <DotsPlayingGroupSelect draft={draft} groups={groups} onChange={onChange}
      individualPlayerCounts={individualPlayerCounts} ninesLinkSupported={ninesLinkSupported}
      nassauLinkGroups={nassauLinkGroups(nassaus, nassauLinkSupported)} />}
    </div>
    <div className="game-basis dots-mode-choice" role="radiogroup" aria-label="Dots mode" aria-describedby={modeHintId}>
      {dotsModeChoices(linkChoiceLabel(ninesTrio, sixesLinkSupported || nassauLinkSupported, groupNassaus.length > 0))
        .map((choice) => <label key={choice.value} className="game-basis-option">
        <input type="radio" name={modeName} value={choice.value} checked={choice.value === modeValue(draft)}
          disabled={modeLocked(choice.value)} onChange={() => {
            const patch = dotsModeChange(draft, choice.value,
              { existing, smallGroup, ninesLink: smallGroupLink, v2Supported, v3Supported, compatible });
            if (patch) changePlay({ ...leaveNassauMode, ...patch });
          }} />
        <span>{choice.label}</span>
      </label>)}
    </div>
    <small id={modeHintId}>{dotsModeHint(mode, rotationHoles, linkedToNines, linkedNassau)} Changing mode clears specials that don&apos;t fit it.</small>
    {mode === 'individual' && smallGroup && !supportsGroup(mode, group.playerIds.length, individualPlayerCounts)
      && <p role="alert">Individual Dots for this group size is temporarily unavailable in this app version. Your draft is retained.</p>}
    {smallGroup && <small>Partner modes require four players.{ninesTrio && ' A group of three may link to its Nines game.'}
      {groupNassaus.length > 0 && ' This group may link to its Nassau.'}</small>}
    {existing && draft.dotsVersion === 1 && <small>Saved version-1 rules stay unchanged. Create a separate rotating Dots game before scoring to use 3s or Sixes.</small>}
    {!v2Supported && <small>Rotating Dots is temporarily unavailable in this app version.</small>}
    {draft.dotsMode === 'linked' ? <>
      <label>Linked game<select value={draft.linkedGameId ?? ''} disabled={locked}
        onChange={(event) => { changeLink(event.target.value); }}>
        <option value="">{linkPlaceholder(groupNines.length > 0, groupSixes.length > 0, groupNassaus.length > 0)}</option>
        {linkTargets.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}</select></label>
      {linkedNassau ? <>
        <p className="dots-linked-rate">{nassauGolferIds(linkedNassau).map(name).join(' · ')}</p>
        <NassauDotPriceField price={draft.nassauDotPrice ?? { kind: 'half-front' }}
          frontMinor={linkedNassau.stakes.frontMinor} onChange={(price) => { onChange({ nassauDotPrice: price }); }} />
      </> : (linkedWolf || linkedNines || linkedSixes || !ninesTrio) && <p className="dots-linked-rate">
        {linkedRateText(linkedWolf, linkedNines, linkedSixes)}</p>}
    </> : solo ? <>
      <p>Solo stats only · No money or opponent payments.</p>
      {draft.stake?.trim() && Number(draft.stake) !== 0 && <button type="button" onClick={() => { onChange({ stake: '' }); }}>Clear planned rate for solo play</button>}
    </> : <>
      {draft.dotsMode === 'fixed' && (draft.dotsPlayers ?? []).map((id, index) => <label key={index}>
        Team {index < 2 ? '1' : '2'} golfer {index % 2 + 1}<select value={id} disabled={locked} onChange={(event) => {
          const ids = [...(draft.dotsPlayers ?? [])], other = ids.indexOf(event.target.value);
          if (other >= 0) { ids[other] = id; ids[index] = event.target.value; onChange({ dotsPlayers: ids }); }
        }}>{group?.playerIds.map((playerId) => <option key={playerId} value={playerId}>
          {players.find((player) => player.playerId === playerId)?.displayName ?? 'Golfer unavailable'}</option>)}</select></label>)}
      {!stakeElsewhere && <DotsStakeField draft={draft} onChange={onChange} />}
    </>}
    <DotSpecialsSettings specials={specials} mode={specialsMode} manualSweep={manualSweep} folded={cards}
      highLowSweep={describedHighLowVersion(draft) === 2}
      {...(supportedKinds === undefined ? {} : { supportedKinds })}
      {...(presetStore === undefined ? {} : { presetStore })}
      accountPresets={accountPresets}
      notes={<DotsSpecialsNotes specials={specials} manualSweep={manualSweep}
        manualSweepSupported={manualSweepSupported} />}
      onChange={(dotsSpecials, picked) => {
        if (picked === undefined) followed.stop(dotsSpecials);
        else followed.follow(picked, dotsSpecials);
        const manualSweepOn = manualSweep && dotsSpecials.some((special) => special.kind === 'sweep');
        onChange({ dotsSpecials, ...(manualSweepOn ? { dotsSweepRule: 'manual-v1' } : {}) });
      }} />
    </DotsStep>
    {mode === 'rotating' && <DotsStep {...stepProps} number={base + 1} title="First teams">
      {updated ? <>
        <FirstTeamsChoice value={draft.dotsOrderMode ?? 'tee-flip'} disabled={locked || !v3Supported}
          onChange={(method) => { onChange({ dotsOrderMode: method }); }} />
        <p>{draft.dotsOrderMode === 'approach'
          ? 'On your first played hole, rank the approaches. Closest + farthest play the middle two.'
          : 'On the first tee, choose the flip order. First + second play third + fourth.'}</p>
        {!v3Supported && <small>These team and scoring rules are temporarily unavailable. Your draft is kept.</small>}
      </> : <>
        <p>Choose P1–P4 on your first played hole in score entry. Partners rotate in your playing circuit.</p>
        {draft.dotsVersion === 2 && v3Supported && !locked && !advancedElsewhere
          && <RotatingUpgradeButton onChange={onChange} />}
      </>}
      <small>Names are chosen in score entry, not now. Saving that order locks it for this game.</small>
    </DotsStep>}
    {scoringShown && <DotsStep {...stepProps} number={base + 2} title="High/Low scoring">
      <label><input type="checkbox" checked={draft.dotsHighLow === true} disabled={locked || !netAvailable}
        onChange={(event) => { changePlay({ dotsHighLow: event.target.checked }); }} />Net High/Low</label>
      {draft.dotsHighLow && <>
        <HighLowRuleSelect draft={draft} onChange={onChange} disabled={!netAvailable} />
        <small>High and Low each earn one dot per winning teammate. Ties push; no carry. Specials still use gross scores.</small>
        {updated && <p>Automatic High/Low Sweep: win both contests and each teammate earns one extra dot.
          High 1 + Low 1 + Sweep 1 = 3 each. Do not enter this bonus manually.</p>}
        {handicaps.length > 0 && group && <div className="game-scroll"><table>
          <caption>Net handicap preview · Freezes with first saved scoring</caption>
          <thead><tr><th scope="col">Golfer</th><th scope="col">CH</th><th scope="col">{rule === 'group-low-v1' ? 'SO' : 'Used for net'}</th></tr></thead>
          <tbody>{group.playerIds.map((id) => {
            const ch = handicaps.find((entry) => entry.playerId === id)?.courseHandicap ?? null;
            const used = gameHandicap(rule, id, handicaps.map((entry) => ({
              playerId: entry.playerId, handicap: entry.courseHandicap ?? entry.unavailableReason ?? null,
            })), groups);
            return <tr key={id}><th scope="row">{name(id)}</th><td>{format(ch)}</td>
              <td>{format(typeof used === 'number' ? used : null)}</td></tr>;
          })}</tbody>
        </table></div>}
      </>}
      {!draft.dotsHighLow && <small>Specials only · No base match points.</small>}
      {!netAvailable && <small>Net High/Low is temporarily unavailable in this app version.</small>}
    </DotsStep>}
    {mode === 'rotating' && !scoringShown && <small>Specials only · No base match points.</small>}
    {legacySweep && !advancedElsewhere
      && <LegacySweepControls onChange={onChange} manualSweepSupported={manualSweepSupported} />}
    {stepsBeforeReview?.render(afterDots)}
    {mode === 'rotating' && <DotsStep {...stepProps} number={reviewNumber} title="Review before saving" label="Review Dots setup">
      <p>{rotationHoles === 3 ? '3s' : 'Sixes'} · Group {draft.groupNumber ?? 'not chosen'}
        {' · '}Start: {group?.startingHole ?? defaultStartingHole ?? 'round default'} · Partners change every {rotationHoles} played holes.</p>
      {group && <p>{group.playerIds.map(name).join(' · ')}</p>}
      {updated && <p>{draft.dotsOrderMode === 'approach' ? 'Approach ranking: closest + farthest versus middle two.'
        : 'Tee flip: first + second versus third + fourth.'}</p>}
      <p>{draft.dotsHighLow ? `${rule === 'group-low-v1' ? 'Off lowest golfer' : 'Full Course Handicap'} · Net High/Low${updated ? ' + automatic High/Low Sweep' : ''}`
        : 'Specials-only sharing; no High/Low contest.'} · Special scores stay gross.</p>
      <p>{rate === null ? 'Check the dollar rate before saving.' : rate === 0 ? 'Points only · No money configured.'
        : `${formatMoney(rate, 'USD')} per dot difference · Planned settlement, not paid.`}</p>
      <details><summary>Selected special dots ({specials.length})</summary>
        <p>{specials.map((special) => `${special.kind === 'sweep' && manualSweep ? 'Manual Sweep'
          : dotsSpecialCatalog.find((entry) => entry.kind === special.kind)?.label ?? special.kind}: ${String(special.units)}`).join(' · ') || 'None selected'}</p>
      </details>
    </DotsStep>}
  </section>;
}

/** The Dots rate per dot difference, typed in dollars. */
export function DotsStakeField({ draft, onChange }: {
  readonly draft: DotsSetupDraft;
  readonly onChange: (patch: DotsSetupDraft) => void;
}) {
  return <>
    <label className="dots-stake">$ per dot difference<span className="dots-stake-field"><span aria-hidden="true">$</span>
      <input aria-label="$ per dot difference" inputMode="decimal" value={draft.stake ?? ''}
        onChange={(event) => { onChange({ stake: event.target.value }); }} /></span></label>
    <small>Blank or 0: points only. Enter dollars, e.g. .50.</small>
  </>;
}
