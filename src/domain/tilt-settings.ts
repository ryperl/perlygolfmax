/**
 * Event-wide Tilt settings: a modified Stableford points game where streaks of net birdies multiply later holes.
 * Rules are in docs/game-rules.md ("Tilt").
 */

export type TiltScoreBasis = 'net' | 'gross';
export type TiltMultiplierCap = 3 | 4 | 5;
export const tiltMultiplierCaps: readonly TiltMultiplierCap[] = [3, 4, 5];

export type TiltRoundsCounted =
  | { readonly kind: 'all' }
  | { readonly kind: 'best'; readonly count: number };

/** How each paid place is funded: whole percentages of the pool that must total 100. */
export interface TiltPayoutSettings {
  readonly poolMinor: number;
  readonly placePercents: readonly number[];
}

export interface TiltSettings {
  readonly version: 1;
  /** Off makes a double bogey or worse worth 0 instead of -4; it still resets the multiplier. */
  readonly negativePoints: boolean;
  readonly scoreBasis: TiltScoreBasis;
  /** Whole percent of captured Course Handicap; strokes follow each hole's stroke index. */
  readonly handicapAllowancePercent: number;
  readonly multiplierBetweenRounds: 'reset' | 'carry';
  /** `null` means no cap. */
  readonly multiplierCap: TiltMultiplierCap | null;
  readonly roundsCounted: TiltRoundsCounted;
  /** `excluded` is only meaningful with Best N: a round without scores can never be one of the N. */
  readonly missedRound: 'zero' | 'excluded';
  readonly payout: TiltPayoutSettings;
  readonly tieHandling: 'split' | 'tiebreakers';
  /** `null` turns the best-single-round prize off. */
  readonly dailyPrizeMinor: number | null;
}

const defaultPoolMinor = 500_00;
const defaultPlacePercents: readonly number[] = [50, 30, 20];
const maximumPaidPlaces = 10;
const maximumPoolMinor = 1_000_000_00;

/** Defaults from the agreed spec. Multi-round events carry the multiplier between rounds by default. */
export function defaultTiltSettings(roundCount: number): TiltSettings {
  return {
    version: 1,
    negativePoints: true,
    scoreBasis: 'net',
    handicapAllowancePercent: 100,
    multiplierBetweenRounds: roundCount > 1 ? 'carry' : 'reset',
    multiplierCap: null,
    roundsCounted: { kind: 'all' },
    missedRound: 'zero',
    payout: { poolMinor: defaultPoolMinor, placePercents: defaultPlacePercents },
    tieHandling: 'split',
    dailyPrizeMinor: null,
  };
}

export type TiltSettingsIssue =
  | 'invalid-allowance'
  | 'invalid-best-count'
  | 'excluded-needs-best'
  | 'invalid-pool'
  | 'invalid-places'
  | 'percents-not-100'
  | 'invalid-daily-prize';

function isWholeNumberBetween(value: number, minimum: number, maximum: number): boolean {
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

function payoutIssues(payout: TiltPayoutSettings): TiltSettingsIssue[] {
  const issues: TiltSettingsIssue[] = [];
  if (!isWholeNumberBetween(payout.poolMinor, 1, maximumPoolMinor)) issues.push('invalid-pool');
  const places = payout.placePercents;
  const validPlaces = places.length >= 1 && places.length <= maximumPaidPlaces
    && places.every((percent) => isWholeNumberBetween(percent, 0, 100));
  if (!validPlaces) {
    issues.push('invalid-places');
    return issues;
  }
  const total = places.reduce((sum, percent) => sum + percent, 0);
  if (total !== 100) issues.push('percents-not-100');
  return issues;
}

/** Lists every problem with the settings for an event with `roundCount` rounds; empty means valid. */
export function tiltSettingsIssues(settings: TiltSettings, roundCount: number): readonly TiltSettingsIssue[] {
  const issues: TiltSettingsIssue[] = [];
  if (!isWholeNumberBetween(settings.handicapAllowancePercent, 0, 100)) issues.push('invalid-allowance');
  const counted = settings.roundsCounted;
  if (counted.kind === 'best' && !isWholeNumberBetween(counted.count, 1, Math.max(roundCount, 1))) {
    issues.push('invalid-best-count');
  }
  if (settings.missedRound === 'excluded' && counted.kind !== 'best') issues.push('excluded-needs-best');
  issues.push(...payoutIssues(settings.payout));
  const daily = settings.dailyPrizeMinor;
  if (daily !== null && !isWholeNumberBetween(daily, 1, maximumPoolMinor)) issues.push('invalid-daily-prize');
  return issues;
}

/** Player-facing explanation for each settings problem. */
export function tiltSettingsIssueText(issue: TiltSettingsIssue): string {
  switch (issue) {
    case 'invalid-allowance': return 'Handicap allowance must be a whole percent from 0 to 100.';
    case 'invalid-best-count': return 'Best N must be at least 1 and no more than the number of rounds.';
    case 'excluded-needs-best': return 'Excluding missed rounds only applies when counting the best N rounds.';
    case 'invalid-pool': return 'Enter a pool amount greater than zero.';
    case 'invalid-places': return 'Pay between 1 and 10 places, each a whole percent.';
    case 'percents-not-100': return 'Place percentages must total 100%.';
    case 'invalid-daily-prize': return 'Enter a daily prize amount greater than zero, or turn it off.';
  }
}

/** Splits the pool into whole-cent place amounts. Cents a percentage cannot divide exactly stay unallocated. */
export function tiltPlaceAmounts(payout: TiltPayoutSettings): readonly number[] {
  return payout.placePercents.map((percent) => Math.floor((payout.poolMinor * percent) / 100));
}
