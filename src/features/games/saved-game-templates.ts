import { asPlaceholderGame } from '../../contracts/game-templates';
import type { DotsSpecialSelection } from '../../domain/dots';
import type { RoundGameDefinition } from '../../domain/games';
import type { GameTemplateSummary, TemplateGameSettings } from '../../domain/game-templates';
import { fitPresetSpecials } from '../dots';
import type { LeftOutSpecial } from '../dots';
import type { GameDraft } from './game-draft';
import { draftFromGame, setFormat, setNassauVariant, setSixesRotation, setTurnPress } from './game-draft';
import type { GameTemplate, TemplateAvailability, TemplateContext, TemplateGameKind } from './game-templates';
import { draftOfKind, templateAvailable } from './game-templates';

/** A saved or shared template that holds a whole game's settings (the picker lists these). */
export interface SavedGameSettingsTemplate extends GameTemplateSummary {
  readonly content: { readonly kind: 'game'; readonly game: TemplateGameSettings };
}

export function isGameSettingsTemplate(template: GameTemplateSummary): template is SavedGameSettingsTemplate {
  return template.content.kind === 'game';
}

/** The template's specials, for a specials-only template; undefined for a whole-game template. */
export function templateSpecials(template: GameTemplateSummary): readonly DotsSpecialSelection[] | undefined {
  if (template.content.kind !== 'specials') return undefined;
  return template.content.specials;
}

/** The game type a saved template starts, as the Game type list names it. */
export function savedTemplateKind(settings: TemplateGameSettings): TemplateGameKind {
  return settings.kind ?? 'stableford';
}

/**
 * The built-in template whose availability rule applies to these settings: the 3 Net and rotating Dots
 * templates have their own capability checks, every other game only needs its game type offered.
 */
function availabilityStandIn(settings: TemplateGameSettings): GameTemplate {
  const kind = savedTemplateKind(settings);
  const common = { kind, label: '', detail: '' };
  if (settings.kind === 'ball-drop' && settings.format === 'ball-drop-three-net') {
    return { ...common, id: 'ball-drop-three-net' };
  }
  if (settings.kind === 'dots' && settings.mode === 'rotating') return { ...common, id: 'dots-threes' };
  return { ...common, id: 'saved' };
}

/** Whether a saved template can start a game here: the same rules as the built-in templates and Game type list. */
export function savedTemplateAvailable(template: SavedGameSettingsTemplate, availability: TemplateAvailability): boolean {
  return templateAvailable(availabilityStandIn(template.content.game), availability);
}

/** Draft fields that carry a game's settings. Everything else (group, golfers, sides, teams) stays the round's. */
const settingFields = [
  'basis', 'handicapRule', 'carryOrder', 'playOrder', 'preset', 'allowance', 'allowanceConfigured', 'rows', 'better',
  'worse', 'carryovers', 'stake', 'allowPig', 'wolfVersion', 'wolfHighLowSweep', 'wolfOrderMode', 'nassauStakes',
  'automaticPresses', 'turnPress', 'amountPerDotMinor', 'churchieVersion', 'churchieOrderMode', 'churchieSpecialSelections',
  'dotsVersion', 'dotsMode', 'dotsRotationHoles', 'dotsOrderMode', 'dotsHighLow', 'dotsHighLowHandicapRule',
  'dotsSpecials', 'dotsSweepRule', 'dotsLegacySweep', 'sixesOrderMode', 'sixesHighLowSweep', 'nassauDotPrice',
] as const satisfies readonly (keyof GameDraft)[];

function withField(target: GameDraft, source: GameDraft, field: (typeof settingFields)[number]): GameDraft {
  const value = source[field];
  if (value === undefined) return target;
  return { ...target, [field]: value };
}

/**
 * The form without its optional game settings. A template decides each of them itself, so a setting it was
 * saved without (no High/Low, a gross game, Skins without carries) must not survive from the form's previous
 * game or from the defaults a game type switch adds. Required settings are always copied from the template.
 */
function withoutOptionalSettings(draft: GameDraft): GameDraft {
  const {
    handicapRule, carryOrder, playOrder, allowanceConfigured, carryovers, stake, allowPig, wolfVersion,
    wolfHighLowSweep, wolfOrderMode, nassauStakes, automaticPresses, turnPress, amountPerDotMinor, churchieVersion,
    churchieOrderMode, churchieSpecialSelections, dotsVersion, dotsMode, dotsRotationHoles, dotsOrderMode,
    dotsHighLow, dotsHighLowHandicapRule, dotsSpecials, dotsSweepRule, dotsLegacySweep, sixesOrderMode,
    sixesHighLowSweep, nassauDotPrice, ...rest
  } = draft;
  const cleared = [
    handicapRule, carryOrder, playOrder, allowanceConfigured, carryovers, stake, allowPig, wolfVersion,
    wolfHighLowSweep, wolfOrderMode, nassauStakes, automaticPresses, turnPress, amountPerDotMinor, churchieVersion,
    churchieOrderMode, churchieSpecialSelections, dotsVersion, dotsMode, dotsRotationHoles, dotsOrderMode,
    dotsHighLow, dotsHighLowHandicapRule, dotsSpecials, dotsSweepRule, dotsLegacySweep, sixesOrderMode,
    sixesHighLowSweep, nassauDotPrice,
  ];
  void cleared;
  return rest;
}

function copySettings(target: GameDraft, source: GameDraft): GameDraft {
  let copied = withoutOptionalSettings(target);
  for (const field of settingFields) copied = withField(copied, source, field);
  return copied;
}

/**
 * Partnered Dots (fixed or rotating) needs a saved foursome, while the form's Dots group choice follows the
 * individual player counts; a partnered template therefore picks its group as a foursome game.
 */
function groupContext(settings: TemplateGameSettings, context: TemplateContext): TemplateContext {
  if (settings.kind !== 'dots' || settings.mode === 'individual') return context;
  return { ...context, dotsIndividualPlayerCounts: [4] };
}

/** The draft switched to the template's kind, with its format, variant or rotation set as the form would set them. */
function shapedDraft(draft: GameDraft, settings: TemplateGameSettings, context: TemplateContext): GameDraft {
  const kinded = draftOfKind(draft, savedTemplateKind(settings), groupContext(settings, context));
  if (settings.kind === 'nassau' || settings.kind === 'match-play') return setNassauVariant(kinded, settings.variant);
  if (settings.kind === 'sixes') return setSixesRotation(kinded, settings.rotationHoles);
  // An individual template sets no format, which must still clear a team format left in the form.
  return setFormat(kinded, settings.format, context.rosterCount);
}

/**
 * The specials the template's Dots game can use here, and the ones left out. The template's specials were
 * valid for its own game, so only this API's support can leave one out: a whole-game template keeps a Sweep the
 * organizer chose next to High/Low. Churchie's specials are checked by Churchie's own rules, not Dots flags.
 */
function fittedSpecials(game: RoundGameDefinition, context: TemplateContext) {
  if (game.kind !== 'dots') return undefined;
  return fitPresetSpecials(game.specials, { mode: game.mode, supportedKinds: context.dotsSpecialKinds,
    manualSweep: context.dotsManualSweepSupported, highLowSweep: false });
}

export interface AppliedSavedTemplate {
  readonly draft: GameDraft;
  /** Specials this round's API or game mode can't use; the form says so. */
  readonly leftOut: readonly LeftOutSpecial[];
}

/**
 * Fills a new game's form from a saved template: its settings, with this round's group and golfers picked as
 * the Game type list would pick them, and the template's name as the game name. Nothing stays linked.
 */
export function applySavedGameTemplate(draft: GameDraft, template: SavedGameSettingsTemplate,
  context: TemplateContext): AppliedSavedTemplate {
  const settings = template.content.game;
  const game = asPlaceholderGame(settings);
  if (game === null) return { draft, leftOut: [] };
  const shaped = shapedDraft(draft, settings, context);
  let filled = copySettings(shaped, draftFromGame(game));
  // An API without explicit handicap rules saves only the legacy rule, so the template's rule is left out.
  if (!context.explicitHandicapRules) {
    const { handicapRule, ...legacy } = filled;
    void handicapRule;
    filled = legacy;
  }
  // An API that does not advertise the turn press would refuse the save, so the template's Nassau starts without it.
  if (context.nassauTurnPressSupported !== true) filled = setTurnPress(filled, false);
  const fit = fittedSpecials(game, context);
  if (fit !== undefined) filled = { ...filled, dotsSpecials: fit.specials };
  return {
    draft: { ...filled, name: template.name, preserveName: true },
    leftOut: fit?.leftOut ?? [],
  };
}

const kindLabels: Readonly<Record<TemplateGameKind, string>> = {
  stableford: 'Stableford', nassau: 'Nassau', skins: 'Skins', 'ball-drop': 'Ball Drop', 'stroke-play': 'Stroke Play',
  'match-play': 'Match Play', wolf: 'Wolf', sixes: 'Sixes', nines: 'Nines', dots: 'Dots', churchy: 'Churchie',
};

function rotatingDotsLabel(rotationHoles: number | undefined): string {
  if (rotationHoles === 3) return 'Dots · 3s';
  return 'Dots · Sixes';
}

function basisLabel(basis: 'net' | 'gross'): string {
  if (basis === 'net') return 'Net';
  return 'Gross';
}

/** The one-line summary under a saved template's name: its game type, plus net or gross where it has one. */
export function savedTemplateDetail(settings: TemplateGameSettings): string {
  const kind = savedTemplateKind(settings);
  let label = kindLabels[kind];
  if (settings.kind === 'sixes' && settings.rotationHoles === 3) label = '3s';
  if (settings.kind === 'dots' && settings.mode === 'rotating') label = rotatingDotsLabel(settings.rotationHoles);
  if (!('basis' in settings)) return label;
  return `${label} · ${basisLabel(settings.basis)}`;
}
