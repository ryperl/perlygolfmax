import { defaultHandicapAllowancePercent, defaultTeamHandicapAllowancePercent } from '../../domain/games';
import { stablefordPoints } from '../../domain/stableford';
import { hasDotsAdvancedSettings, hasLegacySweep, onOlderRotatingRules, playsHighLow } from '../dots';
import type { GameDraft } from './game-draft';

/** Game types whose rarely used options, such as the Stableford allowance, sit in the collapsed Advanced section. */
const advancedKinds: readonly string[] = [
  'stableford', 'nassau', 'skins', 'ball-drop', 'stroke-play', 'match-play', 'wolf', 'sixes', 'nines', 'dots', 'churchy',
];

/** Whether this game type keeps its rarely used options under Advanced rather than in the main form. */
export function usesAdvancedSection(draft: GameDraft): boolean {
  return advancedKinds.includes(draft.kind ?? 'stableford');
}

/** Options that are always under Advanced for the kind, whatever the score basis. */
function hasKindOptions(draft: GameDraft): boolean {
  const kind = draft.kind ?? 'stableford';
  if (kind === 'stableford' || kind === 'nassau') return true;
  // Only Churchie versions 1 and 2 have options here: their legacy rules, kept and never converted.
  if (kind === 'churchy') return draft.churchieVersion === 1 || draft.churchieVersion === 2;
  return kind === 'skins' && draft.carryovers === true;
}

/** What the API offers that decides whether a saved rule is an older one. */
export interface AdvancedSupport {
  /** New rotating Dots use version 3, so a version 2 game keeps older rules. */
  readonly dotsV3Supported: boolean;
}

const noSupport: AdvancedSupport = { dotsV3Supported: false };

/**
 * Whether the Advanced section has anything to show. Gross or net and the handicap rule are asked in
 * the form's own Net or gross card, so Stroke Play, Ball Drop, Wolf, Sixes or Nines draw no empty section.
 */
export function hasAdvancedSettings(draft: GameDraft, support: AdvancedSupport = noSupport): boolean {
  if (!usesAdvancedSection(draft)) return false;
  // Dots has no game net rule: its High/Low keeps its own rule.
  if (draft.kind === 'dots') return hasDotsAdvancedSettings(draft, support.dotsV3Supported);
  return hasKindOptions(draft);
}

/** True when the points table differs from its preset's standard table. */
function customPoints(draft: GameDraft): boolean {
  const standard = stablefordPoints(draft.preset);
  if (draft.better !== String(standard.betterScorePoints)) return true;
  if (draft.worse !== String(standard.worseScorePoints)) return true;
  if (draft.rows.length !== standard.rows.length) return true;
  return draft.rows.some((row, index) => {
    const expected = standard.rows[index];
    return expected === undefined || row.scoreToPar !== expected.scoreToPar || row.points !== String(expected.points);
  });
}

/** The allowance a new game of this format gets, so only other values count as an Advanced choice. */
function defaultAllowance(draft: GameDraft): string {
  if (draft.format === undefined) return String(defaultHandicapAllowancePercent);
  return String(defaultTeamHandicapAllowancePercent);
}

function stablefordInUse(draft: GameDraft): readonly string[] {
  const used: string[] = [];
  if (draft.preset === 'modified') used.push('Modified points');
  if (customPoints(draft)) used.push('Custom points');
  const allowanceApplies = draft.basis === 'net' && draft.handicapRule !== 'group-low-v1';
  if (allowanceApplies && draft.allowance !== defaultAllowance(draft)) used.push(`${draft.allowance}% allowance`);
  return used;
}

function dotsInUse(draft: GameDraft, support: AdvancedSupport): readonly string[] {
  const used: string[] = [];
  if (playsHighLow(draft) && draft.dotsHighLowHandicapRule === 'group-low-v1') used.push('SO High/Low');
  if (onOlderRotatingRules(draft, support.dotsV3Supported)) used.push('Version 2 team rules');
  if (hasLegacySweep(draft)) used.push('Saved legacy Sweep');
  return used;
}

/** Churchie versions 1 and 2 are legacy: kept readable and editable, never converted. */
function churchieInUse(draft: GameDraft): readonly string[] {
  if (draft.churchieVersion === 1 || draft.churchieVersion === 2) {
    return [`Churchie version ${String(draft.churchieVersion)} rules`];
  }
  return [];
}

/**
 * The Advanced options this draft uses that differ from a new game's defaults, named for the
 * section's summary. A saved game that uses any of them opens with Advanced expanded, so nothing
 * that changes how it scores is hidden from the person editing it.
 */
export function advancedOptionsInUse(draft: GameDraft, support: AdvancedSupport = noSupport): readonly string[] {
  if (!usesAdvancedSection(draft)) return [];
  const used: string[] = [];
  const kind = draft.kind ?? 'stableford';
  if (kind === 'stableford') used.push(...stablefordInUse(draft));
  if (kind === 'dots') used.push(...dotsInUse(draft, support));
  if (kind === 'churchy') used.push(...churchieInUse(draft));
  if (kind === 'nassau' && draft.playOrder === undefined) used.push('Printed hole order');
  if (kind === 'skins' && draft.carryovers === true && draft.carryOrder === undefined) used.push('Printed carry order');
  return used;
}
