import { moneyText, parseMoney } from '../../domain/money';
import type { TiltMultiplierCap, TiltScoreBasis, TiltSettings } from '../../domain/tilt-settings';
import { tiltMultiplierCaps, tiltSettingsIssues, tiltSettingsIssueText } from '../../domain/tilt-settings';

/** What the organizer has typed. Text stays as typed so an unfinished entry is never lost or rewritten. */
export interface TiltSettingsDraft {
  readonly negativePoints: boolean;
  readonly scoreBasis: TiltScoreBasis;
  readonly allowance: string;
  readonly betweenRounds: 'reset' | 'carry';
  readonly cap: 'none' | '3' | '4' | '5';
  readonly roundsMode: 'all' | 'best';
  readonly bestCount: string;
  readonly missedRound: 'zero' | 'excluded';
  readonly pool: string;
  readonly percents: readonly string[];
  readonly tieHandling: 'split' | 'tiebreakers';
  readonly dailyPrizeOn: boolean;
  readonly dailyPrize: string;
}

const defaultDailyPrize = '50';

export function draftFromSettings(settings: TiltSettings, roundCount: number): TiltSettingsDraft {
  const counted = settings.roundsCounted;
  return {
    negativePoints: settings.negativePoints,
    scoreBasis: settings.scoreBasis,
    allowance: String(settings.handicapAllowancePercent),
    betweenRounds: settings.multiplierBetweenRounds,
    cap: capText(settings.multiplierCap),
    roundsMode: counted.kind,
    bestCount: String(counted.kind === 'best' ? counted.count : Math.max(roundCount - 1, 1)),
    missedRound: settings.missedRound,
    pool: moneyText(settings.payout.poolMinor),
    percents: settings.payout.placePercents.map(String),
    tieHandling: settings.tieHandling,
    dailyPrizeOn: settings.dailyPrizeMinor !== null,
    dailyPrize: settings.dailyPrizeMinor === null ? defaultDailyPrize : moneyText(settings.dailyPrizeMinor),
  };
}

/** Gross ignores the allowance; this placeholder keeps a cleared allowance from blocking Gross settings. */
const ignoredGrossAllowance = 100;

/** Whole numbers only; anything else becomes NaN so validation reports it. */
function wholeNumber(text: string): number {
  if (!/^\d{1,6}$/.test(text.trim())) return Number.NaN;
  return Number(text.trim());
}

function capText(cap: TiltMultiplierCap | null): TiltSettingsDraft['cap'] {
  if (cap === 3) return '3';
  if (cap === 4) return '4';
  if (cap === 5) return '5';
  return 'none';
}

function multiplierCap(cap: TiltSettingsDraft['cap']): TiltMultiplierCap | null {
  return tiltMultiplierCaps.find((value) => String(value) === cap) ?? null;
}

/** The typed allowance on Net; Gross keeps the typed text for a later switch back but does not validate it. */
function allowanceFor(draft: TiltSettingsDraft): number {
  if (draft.scoreBasis === 'gross') return ignoredGrossAllowance;
  return wholeNumber(draft.allowance);
}

export type DraftResult =
  | { readonly kind: 'valid'; readonly settings: TiltSettings }
  | { readonly kind: 'invalid'; readonly problems: readonly string[] };

/** Turns the draft into settings, or lists what the organizer still needs to fix. */
export function settingsFromDraft(draft: TiltSettingsDraft, roundCount: number): DraftResult {
  const pool = parseMoney(draft.pool.trim());
  const dailyPrize = draft.dailyPrizeOn ? parseMoney(draft.dailyPrize.trim()) : null;
  const moneyProblems: string[] = [];
  if (pool === null) moneyProblems.push('Enter the pool in dollars, such as 500 or 12.50.');
  if (draft.dailyPrizeOn && dailyPrize === null) {
    moneyProblems.push('Enter the daily prize in dollars, such as 50 or 12.50.');
  }
  const settings: TiltSettings = {
    version: 1,
    negativePoints: draft.negativePoints,
    scoreBasis: draft.scoreBasis,
    handicapAllowancePercent: allowanceFor(draft),
    multiplierBetweenRounds: draft.betweenRounds,
    multiplierCap: multiplierCap(draft.cap),
    roundsCounted: draft.roundsMode === 'all' ? { kind: 'all' } : { kind: 'best', count: wholeNumber(draft.bestCount) },
    missedRound: draft.roundsMode === 'all' ? 'zero' : draft.missedRound,
    payout: { poolMinor: pool ?? 1, placePercents: draft.percents.map(wholeNumber) },
    tieHandling: draft.tieHandling,
    dailyPrizeMinor: dailyPrize,
  };
  const ruleProblems = tiltSettingsIssues(settings, roundCount)
    // A pool that does not parse is already explained above.
    .filter((issue) => !(pool === null && issue === 'invalid-pool'))
    .map(tiltSettingsIssueText);
  const problems = [...moneyProblems, ...ruleProblems];
  if (problems.length > 0) return { kind: 'invalid', problems };
  return { kind: 'valid', settings };
}
