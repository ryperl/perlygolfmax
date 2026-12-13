import type { GameHandicapRule } from '../../domain/game-handicaps';
import type { GameDraft } from './game-draft';

/**
 * The handicap basis of a game, as the setup form asks it: one question in place of the old Score basis
 * and Net handicap rule selects. `legacy` is a net game with no explicit rule, saved before explicit
 * rules existed (or made while the API offers none); it keeps its original rule.
 */
export type HandicapBasis = 'gross' | 'full' | 'so' | 'legacy';

/** One button of the basis question. */
export interface BasisChoice {
  readonly value: HandicapBasis;
  readonly label: string;
  readonly disabled: boolean;
}

/** What decides which basis choices a game shows and which it may change to. */
export interface BasisContext {
  /** The API accepts explicit handicap rules (Full handicap and SO). */
  readonly gameHandicapsSupported: boolean;
  /** Saved scoring has locked this round's setup. */
  readonly setupLocked: boolean;
  /** The API lets a scored game change its handicap rule (Churchie keeps its rule editable in the form). */
  readonly scoredSettingsSupported: boolean;
}

/** Nines and Sixes save a net game with no rule as Full Course Handicap, so they have no legacy rule. */
function savesMissingRuleAsFull(draft: GameDraft): boolean {
  return draft.kind === 'nines' || draft.kind === 'sixes';
}

/** The rule a net draft uses now, or undefined for a legacy net game. */
function effectiveRule(draft: GameDraft): GameHandicapRule | undefined {
  if (draft.handicapRule !== undefined) return draft.handicapRule;
  if (savesMissingRuleAsFull(draft)) return 'full-course-v1';
  return undefined;
}

function ruleOf(choice: HandicapBasis): GameHandicapRule | undefined {
  if (choice === 'full') return 'full-course-v1';
  if (choice === 'so') return 'group-low-v1';
  return undefined;
}

/** The basis this draft plays now. */
export function currentBasis(draft: GameDraft): HandicapBasis {
  if (draft.basis === 'gross') return 'gross';
  const rule = effectiveRule(draft);
  if (rule === 'group-low-v1') return 'so';
  if (rule === 'full-course-v1') return 'full';
  return 'legacy';
}

/**
 * The basis a game's format or kind fixes, or null when gross and net are both open. A team format
 * decides gross or net itself, and Churchie always compares net balls.
 */
function fixedBasis(draft: GameDraft): GameDraft['basis'] | null {
  if (draft.format !== undefined) return draft.basis;
  if (draft.kind === 'churchy') return 'net';
  return null;
}

/** The choices a game allows, in display order. The current choice is always listed. */
function allowedChoices(draft: GameDraft, context: BasisContext): readonly HandicapBasis[] {
  const fixed = fixedBasis(draft);
  const current = currentBasis(draft);
  const allowed: HandicapBasis[] = [];
  if (fixed !== 'net') allowed.push('gross');
  if (fixed !== 'gross') {
    if (context.gameHandicapsSupported || savesMissingRuleAsFull(draft)) {
      allowed.push('full', 'so');
    } else {
      allowed.push('legacy');
    }
    // Net with the rule the draft already holds is always reachable, so a game without a saved rule
    // (legacy) can go to gross and back even when the explicit rules are locked or not offered.
    const netWithSavedRule = currentBasis({ ...draft, basis: 'net' });
    if (!allowed.includes(netWithSavedRule)) allowed.push(netWithSavedRule);
  }
  if (!allowed.includes(current)) allowed.push(current);
  const order: readonly HandicapBasis[] = ['gross', 'full', 'so', 'legacy'];
  return order.filter((choice) => allowed.includes(choice));
}

function choiceLabel(choice: HandicapBasis, context: BasisContext): string {
  if (choice === 'gross') return 'Gross';
  if (choice === 'full') return 'Full handicap';
  if (choice === 'so') return 'Strokes off low';
  if (context.gameHandicapsSupported) return 'Saved net rule';
  return 'Net';
}

/** Whether the score basis itself (gross or net) may change. */
function basisLocked(draft: GameDraft, context: BasisContext): boolean {
  // A scored SO game keeps net: its saved strokes depend on the whole group's lowest handicap.
  return context.setupLocked && draft.handicapRule === 'group-low-v1';
}

/** Whether the net handicap rule may change. */
function ruleLocked(draft: GameDraft, context: BasisContext): boolean {
  if (!context.gameHandicapsSupported) return true;
  if (!context.setupLocked) return false;
  return !(draft.kind === 'churchy' && context.scoredSettingsSupported);
}

function choiceDisabled(draft: GameDraft, choice: HandicapBasis, context: BasisContext): boolean {
  const current = currentBasis(draft);
  if (choice === current) return false;
  const targetBasis = choice === 'gross' ? 'gross' : 'net';
  if (targetBasis !== draft.basis && basisLocked(draft, context)) return true;
  if (choice === 'gross') return false;
  const ruleChanges = ruleOf(choice) !== effectiveRule(draft);
  return ruleChanges && ruleLocked(draft, context);
}

/** The buttons of the basis question for this draft. */
export function basisChoices(draft: GameDraft, context: BasisContext): readonly BasisChoice[] {
  return allowedChoices(draft, context).map((value) => ({
    value,
    label: choiceLabel(value, context),
    disabled: choiceDisabled(draft, value, context),
  }));
}

/**
 * The draft with a new basis. Gross keeps a Full rule for a later switch back to net, and leaves SO,
 * since SO only means something for net scores. A net choice changes the rule only when it differs.
 */
export function withHandicapBasis(draft: GameDraft, choice: HandicapBasis): GameDraft {
  if (choice === 'gross') {
    if (draft.handicapRule === 'group-low-v1') return { ...draft, basis: 'gross', handicapRule: 'full-course-v1' };
    return { ...draft, basis: 'gross' };
  }
  const rule = ruleOf(choice);
  if (rule === undefined || rule === effectiveRule(draft)) return { ...draft, basis: 'net' };
  return { ...draft, basis: 'net', handicapRule: rule };
}

/** One sentence on how the chosen basis gives strokes, for the hint under the question. */
export function basisHint(draft: GameDraft): string {
  const choice = currentBasis(draft);
  if (choice === 'gross') return 'Scores count as played, with no handicap strokes.';
  if (choice === 'full') return fullHandicapHint(draft);
  if (choice === 'so') return 'SO: each golfer\'s CH minus the lowest CH in the whole saved playing group, on their own tees.';
  return 'This saved game keeps its original net rule until you pick another.';
}

/** Stableford scales Full handicap by its allowance, which is set under Advanced. */
function fullHandicapHint(draft: GameDraft): string {
  const stableford = draft.kind === undefined || draft.kind === 'stableford';
  if (stableford) {
    return `Each golfer gets ${draft.allowance}% of their Course Handicap, on their own tees. `
      + 'Change the allowance under Advanced.';
  }
  return 'Each golfer gets strokes from their full Course Handicap on their own tees.';
}
