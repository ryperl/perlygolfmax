import type { RoundGameKind } from '../../domain/games';
import type { RoundGroup } from '../../domain/setup';
import type { GameDraft } from './game-draft';
import { defaultGameGroup, setFormat, setGameKind, setPreset } from './game-draft';

/** Kinds that have built-in templates. Other game types keep their plain form for now. */
export type TemplateGameKind = 'stableford' | 'nassau' | 'skins';

/**
 * A built-in, one-tap starting point for a new game. It only fills the game form: nothing is stored,
 * and every field stays editable before saving.
 */
export interface GameTemplate {
  readonly id: string;
  readonly kind: TemplateGameKind;
  readonly label: string;
  readonly detail: string;
}

/** The planned stake per Nassau bet in the "$5 Nassau" template, in dollars as the scorer would type it. */
const nassauTemplateStake = '5';

/** Full Course Handicap, the "full CH" in the Stableford template. */
const fullHandicapAllowance = '100';

export const gameTemplates: readonly GameTemplate[] = [
  { id: 'net-stableford', kind: 'stableford', label: 'Net Stableford', detail: 'Full handicap · standard points' },
  { id: 'gross-stableford', kind: 'stableford', label: 'Gross Stableford', detail: 'No handicap · standard points' },
  { id: 'nassau-5-net', kind: 'nassau', label: '$5 Nassau', detail: 'Net · front, back, overall' },
  { id: 'net-skins', kind: 'skins', label: 'Net Skins', detail: 'Full handicap · no carry' },
  { id: 'gross-skins', kind: 'skins', label: 'Gross Skins', detail: 'No handicap · no carry' },
];

/** What decides whether a template may be offered: the same rules as the Game type list. */
export interface TemplateAvailability {
  readonly internalOnly: boolean;
  readonly setupLocked: boolean;
  readonly supportedGameKinds: readonly RoundGameKind[] | undefined;
}

/** Whether a template's game type can be chosen here. The UI never offers what the API does not advertise. */
export function templateAvailable(template: GameTemplate, availability: TemplateAvailability): boolean {
  if (availability.internalOnly) return false;
  if (template.kind !== 'nassau') return true;
  if (availability.setupLocked) return false;
  return availability.supportedGameKinds?.includes('nassau') === true;
}

/** Round facts a template needs to fill the form the same way choosing the Game type does. */
export interface TemplateContext {
  readonly rosterCount: number;
  readonly groups: readonly RoundGroup[];
  readonly preferredGroupNumber: number | undefined;
  /** The API takes explicit handicap rules, so new net games save full Course Handicap. */
  readonly explicitHandicapRules: boolean;
}

/** Switches the draft to the template's game type, as the Game type list would. */
function draftOfKind(draft: GameDraft, kind: TemplateGameKind, context: TemplateContext): GameDraft {
  const withRule: GameDraft = context.explicitHandicapRules ? { ...draft, handicapRule: 'full-course-v1' } : draft;
  const switched = setGameKind(withRule, kind, context.rosterCount);
  return defaultGameGroup(switched, context.groups, [4], context.preferredGroupNumber);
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

function skinsTemplate(draft: GameDraft, net: boolean): GameDraft {
  // Carries need the whole round to be one saved foursome, so templates leave them off.
  return { ...withBasis(draft, net ? 'net' : 'gross'), carryovers: false };
}

/** Fills a new game's form from a built-in template. Saved games are never passed here. */
export function applyGameTemplate(draft: GameDraft, template: GameTemplate, context: TemplateContext): GameDraft {
  const kinded = draftOfKind(draft, template.kind, context);
  if (template.id === 'net-stableford') return stablefordTemplate(kinded, true, context);
  if (template.id === 'gross-stableford') return stablefordTemplate(kinded, false, context);
  if (template.id === 'nassau-5-net') return nassauTemplate(kinded);
  if (template.id === 'net-skins') return skinsTemplate(kinded, true);
  return skinsTemplate(kinded, false);
}
