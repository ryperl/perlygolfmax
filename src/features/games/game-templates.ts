import { defaultChurchieSpecialSelections } from '../../domain/churchie';
import type { DotsSpecialKind } from '../../domain/dots';
import type { RoundGameKind } from '../../domain/games';
import type { RoundGroup } from '../../domain/setup';
import { dotsCommonSpecials, fitPresetSpecials } from '../dots';
import type { GameDraft } from './game-draft';
import { defaultGameGroup, setFormat, setGameKind, setNassauVariant, setPreset, setSixesRotation } from './game-draft';

/** Kinds that have built-in templates: every kind a new game can be. */
export type TemplateGameKind =
  | 'stableford' | 'nassau' | 'skins' | 'ball-drop' | 'stroke-play' | 'match-play' | 'wolf' | 'sixes' | 'nines'
  | 'dots' | 'churchy';

/**
 * A built-in, one-tap starting point for a new game. It only fills the game form: nothing is stored,
 * and every field stays editable before saving.
 */
export interface GameTemplate {
  readonly id: string;
  readonly kind: TemplateGameKind;
  readonly label: string;
  readonly detail: string;
  /** Less common starting points sit behind "More templates", as in the Games step mockup. */
  readonly more?: true;
}

/** The planned stake per Nassau bet in the "$5 Nassau" template, in dollars as the scorer would type it. */
const nassauTemplateStake = '5';

/** The planned stake per side for the one match in the "$5 Match Play" template. */
const matchPlayTemplateStake = '5';

/** Full Course Handicap, the "full CH" in the Stableford template. */
const fullHandicapAllowance = '100';

/**
 * Listed in the order the picker shows them. The group's own games lead, as the user chose on 2026-12-13:
 * Dots 3s, Dots 6s, Dots Individual, Churchie, Wolf, Nines, $5 Nassau and Ball Drop. Everything else waits
 * behind "More templates".
 */
export const gameTemplates: readonly GameTemplate[] = [
  { id: 'dots-threes', kind: 'dots', label: 'Dots · 3s',
    detail: 'Foursome · strokes off low · partners on approach · common specials' },
  { id: 'dots-sixes', kind: 'dots', label: 'Dots · 6s',
    detail: 'Foursome · strokes off low · partners on approach · common specials' },
  { id: 'dots', kind: 'dots', label: 'Dots · Individual', detail: 'Every golfer for themselves · common specials' },
  { id: 'churchie', kind: 'churchy', label: 'Churchie', detail: 'Foursome · familiar specials · partners after approaches' },
  { id: 'wolf', kind: 'wolf', label: 'Wolf', detail: 'Net · earned dots · order on the first tee' },
  { id: 'nines', kind: 'nines', label: 'Nines', detail: 'Group of three · 5, 3, 1 points' },
  { id: 'nassau-5-net', kind: 'nassau', label: '$5 Nassau', detail: 'Net · front, back, overall' },
  { id: 'ball-drop', kind: 'ball-drop', label: 'Ball Drop', detail: 'Foursome teams · 1 net + 1 gross' },
  { id: 'net-stableford', kind: 'stableford', label: 'Net Stableford', detail: 'Full handicap · standard points', more: true },
  { id: 'gross-stableford', kind: 'stableford', label: 'Gross Stableford', detail: 'No handicap · standard points',
    more: true },
  { id: 'match-play-5-net', kind: 'match-play', label: '$5 Match Play', detail: 'Net singles · one match, no auto presses',
    more: true },
  { id: 'net-skins', kind: 'skins', label: 'Net Skins', detail: 'Full handicap · no carry', more: true },
  { id: 'gross-skins', kind: 'skins', label: 'Gross Skins', detail: 'No handicap · no carry', more: true },
  { id: 'net-stroke-play', kind: 'stroke-play', label: 'Net Stroke Play', detail: 'Full handicap · vs personal par',
    more: true },
  { id: 'gross-stroke-play', kind: 'stroke-play', label: 'Gross Stroke Play', detail: 'No handicap · vs personal par',
    more: true },
  { id: 'ball-drop-three-net', kind: 'ball-drop', label: 'Ball Drop · 3 Net', detail: 'Foursome teams · best three net',
    more: true },
  { id: 'sixes', kind: 'sixes', label: 'Sixes', detail: 'Foursome · new partners every 6', more: true },
  { id: 'threes', kind: 'sixes', label: '3s', detail: 'Foursome · new partners every 3', more: true },
];

/** What decides whether a template may be offered: the same rules as the Game type list. */
export interface TemplateAvailability {
  readonly internalOnly: boolean;
  readonly setupLocked: boolean;
  readonly supportedGameKinds: readonly RoundGameKind[] | undefined;
  /** The API takes new earned-dot Wolf games (`wolfRulesVersions` includes 2). */
  readonly wolfV2Supported: boolean;
  /** The API takes the first-tee Wolf order the Wolf template uses (`wolfOrderVersion: 1`). */
  readonly wolfOrderSupported: boolean;
  /** The API takes the Ball Drop 3 Net format (`ballDropThreeNet`). */
  readonly ballDropThreeNetSupported: boolean;
  /** The API takes new rotating Dots on version 3 rules with High/Low version 2. */
  readonly dotsV3Supported: boolean;
  /** A new Churchie can be created here: the game is on, version 3 is advertised and this is a new game. */
  readonly churchieCreatable: boolean;
}

/** Game types the Game type list closes once scoring locks setup. */
const kindsClosedBySetupLock: readonly TemplateGameKind[] = [
  'nassau', 'match-play', 'wolf', 'sixes', 'nines', 'dots', 'churchy',
];

/** Game types every API version takes, so the Game type list never needs them advertised. */
const kindsAlwaysOffered: readonly TemplateGameKind[] = ['stableford', 'skins', 'ball-drop'];

/** Whether a template's game type can be chosen here. The UI never offers what the API does not advertise. */
export function templateAvailable(template: GameTemplate, availability: TemplateAvailability): boolean {
  if (availability.internalOnly) return false;
  if (template.id === 'ball-drop-three-net' && !availability.ballDropThreeNetSupported) return false;
  if (kindsAlwaysOffered.includes(template.kind)) return true;
  if (availability.setupLocked && kindsClosedBySetupLock.includes(template.kind)) return false;
  // A new Wolf is version 2 with the order chosen on the first tee; without both, Save would stay disabled.
  if (template.kind === 'wolf' && !(availability.wolfV2Supported && availability.wolfOrderSupported)) return false;
  // A new rotating Dots uses version 3 rules; an older API would fall back to version 2 instead.
  if ((template.id === 'dots-threes' || template.id === 'dots-sixes') && !availability.dotsV3Supported) return false;
  // Churchie is never in the advertised game kinds; it has its own switch and version support.
  if (template.kind === 'churchy') return availability.churchieCreatable;
  return availability.supportedGameKinds?.includes(template.kind) === true;
}

/** Round facts a template needs to fill the form the same way choosing the Game type does. */
export interface TemplateContext {
  readonly rosterCount: number;
  readonly groups: readonly RoundGroup[];
  readonly preferredGroupNumber: number | undefined;
  /** The API takes explicit handicap rules, so new net games save full Course Handicap. */
  readonly explicitHandicapRules: boolean;
  /** Group sizes the API takes for individual Dots. */
  readonly dotsIndividualPlayerCounts: readonly number[];
  /** Dots specials the API takes; a template leaves out the rest. */
  readonly dotsSpecialKinds: readonly DotsSpecialKind[];
  /** The API takes a scorer-declared manual Sweep in standalone Dots. */
  readonly dotsManualSweepSupported: boolean;
  /** The API takes the Nassau turn press (`nassauTurnPress`); without it a template's turn press is left out. */
  readonly nassauTurnPressSupported?: boolean;
}

/** What the API takes for Dots specials. */
export type DotsSpecialsSupport = Pick<TemplateContext, 'dotsSpecialKinds' | 'dotsManualSweepSupported'>;

/** Switches the draft to the template's game type, as the Game type list would. */
export function draftOfKind(draft: GameDraft, kind: TemplateGameKind, context: TemplateContext): GameDraft {
  const withRule: GameDraft = context.explicitHandicapRules ? { ...draft, handicapRule: 'full-course-v1' } : draft;
  const switched = setGameKind(withRule, kind, context.rosterCount);
  return defaultGameGroup(switched, context.groups, context.dotsIndividualPlayerCounts, context.preferredGroupNumber);
}

/** A gross game never keeps the SO rule, which only applies to net scores. */
function withBasis(draft: GameDraft, basis: GameDraft['basis']): GameDraft {
  if (basis === 'gross' && draft.handicapRule === 'group-low-v1') {
    return { ...draft, basis, handicapRule: 'full-course-v1' };
  }
  return { ...draft, basis };
}

function stablefordTemplate(draft: GameDraft, net: boolean, context: TemplateContext): GameDraft {
  const individual = setFormat(draft, undefined, context.rosterCount);
  const standard = setPreset(individual, 'standard');
  if (!net) return withBasis(standard, 'gross');
  return { ...withBasis(standard, 'net'), allowance: fullHandicapAllowance, allowanceConfigured: true };
}

function nassauTemplate(draft: GameDraft): GameDraft {
  const stakes = [nassauTemplateStake, nassauTemplateStake, nassauTemplateStake];
  return { ...withBasis(draft, 'net'), nassauStakes: stakes };
}

/**
 * Match Play keeps its one stake in the overall slot; front and back stay at an explicit zero.
 * Picking the template again on a customized Match Play draft returns it to one singles match without
 * automatic presses, but keeps singles golfers already chosen.
 */
function matchPlayTemplate(draft: GameDraft): GameDraft {
  const singles = draft.nassauVariant === 'singles' ? draft : setNassauVariant(draft, 'singles');
  return { ...withBasis(singles, 'net'), nassauStakes: ['0', '0', matchPlayTemplateStake], automaticPresses: false };
}

function skinsTemplate(draft: GameDraft, net: boolean): GameDraft {
  // Carries need the whole round to be one saved foursome, so templates leave them off.
  return { ...withBasis(draft, net ? 'net' : 'gross'), carryovers: false };
}

/** Ball Drop formats are always net except 2 Gross, so setting the format also sets the basis. */
function ballDropTemplate(draft: GameDraft, threeNet: boolean, context: TemplateContext): GameDraft {
  const format = threeNet ? 'ball-drop-three-net' : 'ball-drop-net-gross';
  return setFormat(draft, format, context.rosterCount);
}

function sixesTemplate(draft: GameDraft, rotationHoles: 3 | 6): GameDraft {
  return setSixesRotation(withBasis(draft, 'gross'), rotationHoles);
}

/**
 * Dots with the "Dots common" specials the game can use. A Sweep stays manual, as choosing it in the form
 * would make it; in 3s it is left out, because High/Low already adds the Sweep.
 */
function withCommonSpecials(draft: GameDraft, context: DotsSpecialsSupport): GameDraft {
  const fit = fitPresetSpecials(dotsCommonSpecials(), { mode: draft.dotsMode ?? 'individual',
    supportedKinds: context.dotsSpecialKinds, manualSweep: context.dotsManualSweepSupported,
    highLowSweep: draft.dotsMode === 'rotating' && draft.dotsHighLow === true });
  const sweep = fit.specials.some((special) => special.kind === 'sweep');
  return { ...draft, dotsSpecials: fit.specials, ...(sweep ? { dotsSweepRule: 'manual-v1' as const } : {}) };
}

/** Individual Dots with the common specials: how every new Dots game starts. Picked over a 3s draft, it turns High/Low off as the mode list would. */
export function startingDots(draft: GameDraft, context: DotsSpecialsSupport): GameDraft {
  return withCommonSpecials({ ...draft, dotsMode: 'individual', dotsVersion: 1, dotsHighLow: false }, context);
}

/** Rotating Dots needs a saved foursome; prefer the group already chosen. */
function dotsFoursome(draft: GameDraft, context: TemplateContext): GameDraft {
  const foursomes = context.groups.filter((group) => group.playerIds.length === 4);
  const group = foursomes.find((entry) => entry.number === context.preferredGroupNumber) ?? foursomes[0];
  if (!group) return draft;
  return { ...draft, groupNumber: group.number, dotsPlayers: group.playerIds, dotsPlayerIds: group.playerIds };
}

/**
 * Rotating Dots on version 3 rules, as the group plays it: partners decided on the approach, net High/Low
 * with strokes off the low golfer in the group, and the common specials.
 */
function rotatingDotsTemplate(draft: GameDraft, context: TemplateContext, rotationHoles: 3 | 6): GameDraft {
  const rotating: GameDraft = { ...dotsFoursome(draft, context), dotsMode: 'rotating', dotsRotationHoles: rotationHoles,
    dotsVersion: 3, dotsOrderMode: 'approach', dotsHighLow: true, dotsHighLowHandicapRule: 'group-low-v1' };
  return withCommonSpecials(rotating, context);
}

/**
 * Version 3 Churchie with partners after approaches and the familiar specials. Picked again on a changed
 * Churchie draft, it restores those, keeping the chosen group and name.
 */
function churchieTemplate(draft: GameDraft): GameDraft {
  return { ...draft, basis: 'net', churchieVersion: 3, churchieOrderMode: 'approach',
    churchieSpecialSelections: defaultChurchieSpecialSelections.map((special) => ({ ...special })) };
}

/** Fills a new game's form from a built-in template. Saved games are never passed here. */
export function applyGameTemplate(draft: GameDraft, template: GameTemplate, context: TemplateContext): GameDraft {
  const kinded = draftOfKind(draft, template.kind, context);
  switch (template.id) {
    case 'net-stableford': return stablefordTemplate(kinded, true, context);
    case 'gross-stableford': return stablefordTemplate(kinded, false, context);
    case 'nassau-5-net': return nassauTemplate(kinded);
    case 'match-play-5-net': return matchPlayTemplate(kinded);
    case 'net-skins': return skinsTemplate(kinded, true);
    case 'gross-skins': return skinsTemplate(kinded, false);
    case 'ball-drop': return ballDropTemplate(kinded, false, context);
    case 'ball-drop-three-net': return ballDropTemplate(kinded, true, context);
    case 'net-stroke-play': return withBasis(kinded, 'net');
    case 'gross-stroke-play': return withBasis(kinded, 'gross');
    case 'wolf': return withBasis(kinded, 'net');
    case 'sixes': return sixesTemplate(kinded, 6);
    case 'threes': return sixesTemplate(kinded, 3);
    case 'nines': return withBasis(kinded, 'gross');
    case 'dots': return startingDots(kinded, context);
    case 'dots-threes': return rotatingDotsTemplate(kinded, context, 3);
    case 'dots-sixes': return rotatingDotsTemplate(kinded, context, 6);
    case 'churchie': return churchieTemplate(kinded);
    default: return kinded;
  }
}
