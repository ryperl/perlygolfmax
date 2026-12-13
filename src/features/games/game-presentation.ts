import type { BallDropFormat, StrokeGameUnavailableReason, RoundGameDefinition } from '../../domain/games';
import { ballDropCountingBases, isTeamGameDefinition, sameGameDefinitions } from '../../domain/games';
import type { DotsGameDefinition } from '../../domain/dots';
import type { SixesGameDefinition } from '../../domain/sixes';
import { stablefordPoints } from '../../domain/stableford';

const reasons: Record<StrokeGameUnavailableReason, string> = {
  'missing-handicap-index': 'No captured Handicap Index is available.',
  'invalid-handicap-index': 'The captured Handicap Index cannot be used.',
  'missing-tee-ratings': 'Tee ratings are unavailable.',
  'missing-stroke-index': 'Hole stroke indexes are unavailable.',
  'missing-score-data': 'Score data is unavailable.',
  'invalid-stroke-score': 'Required numeric saved strokes are unavailable or ineligible.',
  'arithmetic-range': 'The stroke total exceeds the exact arithmetic range.',
};

export function gameUnavailableMessage(reason: StrokeGameUnavailableReason | undefined): string {
  return reasons[reason ?? 'missing-score-data'];
}

const ballDropFormatLabels: Record<BallDropFormat, string> = {
  'ball-drop-net-gross': '1 Net + 1 Gross',
  'ball-drop-two-net': '2 Net',
  'ball-drop-three-net': '3 Net',
  'ball-drop-two-gross': '2 Gross',
};

/** The short Ball Drop format name golfers use, such as "2 Net". */
export function ballDropFormatLabel(format: BallDropFormat): string {
  return ballDropFormatLabels[format];
}

const countingBallWords = ['', 'one', 'two', 'three', 'four'];

/** Explains how a Ball Drop team scores each hole, for the results view. */
export function ballDropResultHint(format: BallDropFormat): string {
  const count = ballDropCountingBases(format).length;
  return `Lowest ${countingBallWords[count] ?? String(count)}-ball score relative to each golfer's par, from different golfers.`
    + ' All four saved dispositions are required. Totals are provisional while holes are pending.';
}

export function gameDisplayName(game: RoundGameDefinition): string {
  // 'Churcie' is an older saved default name, shown with today's spelling.
  return game.kind === 'churchy' && game.name === 'Churcie' ? 'Churchie' : game.name;
}

/** Leads with how the Dots game is played, so an individual game is never mistaken for a partner game. */
function dotsScoringLabel(game: DotsGameDefinition): string {
  if (game.mode === 'individual') return 'Individual · Every golfer for themselves · Gross specials';
  if (game.mode === 'fixed') return 'Fixed partners · Shared gross specials';
  // Linked to Nines, every golfer is their own side, so the label names neither teams nor sharing.
  if (game.mode === 'linked') return 'Linked · Sides from the linked game · Gross specials';
  const name = game.rotationHoles === 6 ? '6s' : '3s';
  if (!game.highLow) return `${name} · Partners change every ${String(game.rotationHoles)} · Shared gross specials`;
  const handicap = game.highLow.handicapRule === 'group-low-v1' ? 'Strokes off low' : 'Full handicap';
  return `${name} · Net High/Low + gross specials · ${handicap}`;
}

export function gameScoringLabel(game: RoundGameDefinition): string {
  if (game.kind === 'dots') return dotsScoringLabel(game);
  const netRule = game.handicapRule === 'group-low-v1' ? 'SO off lowest in saved group' : '100% Course Handicap';
  if (game.kind === 'wolf') return `${game.basis === 'gross' ? 'Gross' : 'Net'} Wolf${game.allowPig ? ' / PIG' : ''} · ${game.version === 2 ? 'Earned dots' : 'Legacy dot balance'}`;
  if (game.kind === 'nassau') return `${game.basis === 'gross' ? 'Gross' : 'Net'} Nassau · Match play · ${game.variant.replaceAll('-', ' ')}`;
  if (game.kind === 'match-play') return `${game.basis === 'gross' ? 'Gross' : 'Net'} Match Play · One match with presses · ${game.variant.replaceAll('-', ' ')}`;
  if (game.kind === 'stroke-play') return `${game.basis === 'gross' ? 'Gross' : 'Net'} Stroke Play · Lowest to personal par${game.basis === 'net' ? ` · ${netRule}` : ''}`;
  if (game.kind === 'churchy') return `Group ${String(game.groupNumber)} · Rotating partners · Earned dots`;
  if (game.kind === 'nines') return ninesScoringLabel(game.basis, netRule, game.groupNumber);
  if (game.kind === 'sixes') return sixesScoringLabel(game, netRule);
  if (game.kind === 'ball-drop') {
    const netSuffix = game.basis === 'net' ? ` · ${netRule}` : '';
    return `Ball Drop · ${ballDropFormatLabel(game.format)} · 4-person teams · Lowest to par${netSuffix}`;
  }
  if (game.kind === 'skins') return `${game.basis === 'gross' ? 'Gross' : 'Net'} Skins · ${game.carryovers ? 'Carryovers on' : 'Carryovers off'}${game.basis === 'net' ? ` · ${netRule}` : ''}${game.carryovers && game.carryOrder ? ' · Shared starting-hole circuit' : ''}`;
  const preset = game.preset === 'standard' ? 'Standard Stableford' : 'Modified Stableford';
  const custom = !sameGameDefinitions([game], [{ ...game, points: stablefordPoints(game.preset) }]);
  const format = !isTeamGameDefinition(game) ? '' : game.format === 'two-net-better-ball'
    ? '2-man net Better Ball · ' : game.format === 'two-net-aggregate' ? '2-man net Aggregate · ' : '4-man 2-net Stableford · ';
  return `${format}${preset}${custom ? ' · Custom points' : ''} · ${game.basis === 'gross' ? 'Gross'
    : game.handicapRule === 'group-low-v1' ? `Net · ${netRule}` : `Net · ${String(game.handicapAllowancePercent)}% allowance`}`;
}

/** For example "Group 2 · Nines 5-3-1 · Net · SO off lowest in saved group". */
function ninesScoringLabel(basis: 'gross' | 'net', netRule: string, groupNumber: number): string {
  const scoring = basis === 'gross' ? 'Gross' : `Net · ${netRule}`;
  return `Group ${String(groupNumber)} · Nines 5-3-1 · ${scoring}`;
}

/** For example "Group 1 · 3s · High/Low + Sweep · Net · SO off lowest in saved group". */
function sixesScoringLabel(game: SixesGameDefinition, netRule: string): string {
  const name = game.rotationHoles === 3 ? '3s' : 'Sixes';
  const contests = game.highLowSweep ? 'High/Low + Sweep' : 'High/Low';
  const scoring = game.basis === 'gross' ? 'Gross' : `Net · ${netRule}`;
  return `Group ${String(game.groupNumber)} · ${name} · ${contests} · ${scoring}`;
}
