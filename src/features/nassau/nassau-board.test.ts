import { describe, expect, it } from 'vitest';
import type { NassauMatchResult } from '../../domain/nassau';
import {
  betHoleNumbers, betRecord, betRunningPositions, betStatusThrough, betTree, betVisibleThrough, followsPlayedNines,
  latestSavedIndex, namesPlayedNines, nineTitle, playerBetRecord, positionMark, rankedSettlement, segmentTitle,
  sideMarks, sideNetMinor, turnPressText,
} from './nassau-board';
import { pressingNassau } from './nassau-board.test-support';
import { turnPressNassau } from './turn-press.test-support';

const names = { a: 'Fictional Red', b: 'Fictional Blue' };

function onlyMatch(): NassauMatchResult {
  const match = pressingNassau().result.matches[0];
  if (!match) throw new Error('Missing fictional match');
  return match;
}

function bet(match: NassauMatchResult, id: string) {
  const found = match.bets.find((entry) => entry.id === `${match.id}:${id}`);
  if (!found) throw new Error(`Missing fictional bet ${id}`);
  return found;
}

describe('Nassau board helpers', () => {
  it('counts a hole the server marks unavailable as saved, but a pending one as not', () => {
    const match = onlyMatch();
    const withHole = (status: 'pending' | 'unavailable') => ({ ...match, holes: match.holes.map((hole) =>
      hole.number === 18 ? { ...hole, status, outcome: null } : hole) });
    expect(latestSavedIndex(withHole('unavailable'))).toBe(17);
    expect(latestSavedIndex(withHole('pending'))).toBe(16);
  });

  it('nests each automatic press under the bet it pressed', () => {
    const match = onlyMatch();
    const tree = betTree(match.bets).map((entry) => [entry.bet.id.slice(match.id.length + 1), entry.depth]);
    expect(tree).toEqual([
      ['front', 0], ['front:auto:3', 1], ['front:auto:3:auto:9', 2],
      ['back', 0], ['back:auto:17', 1],
      ['overall', 0], ['overall:auto:3', 1], ['overall:auto:3:auto:9', 2], ['overall:auto:3:auto:9:auto:15', 3],
      ['overall:auto:3:auto:9:auto:15:auto:18', 4],
    ]);
  });

  it('keeps a press whose main bet is missing, at the top level', () => {
    const match = onlyMatch();
    const orphan = bet(match, 'back:auto:17');
    expect(betTree([orphan])).toEqual([{ bet: orphan, depth: 0 }]);
  });

  it('replays running positions that agree with the saved bet position', () => {
    const match = onlyMatch();
    const positions = betRunningPositions(match, bet(match, 'front'));
    expect(positions?.map((entry) => entry.position)).toEqual([1, 2, 2, 2, 2, 2, 3, 4, 5]);
    const press = betRunningPositions(match, bet(match, 'front:auto:3'));
    expect(press?.map((entry) => entry.number)).toEqual([3, 4, 5, 6, 7, 8, 9]);
  });

  it('shows no running positions when the saved outcomes disagree with the server position', () => {
    const match = onlyMatch();
    const disagreeing = { ...bet(match, 'front'), currentPosition: 4 };
    expect(betRunningPositions(match, disagreeing)).toBeNull();
    expect(betRunningPositions(match, { ...bet(match, 'front'), status: 'stale' })).toBeNull();
  });

  it('describes bets after an earlier hole, including dormie and presses still to start', () => {
    const match = onlyMatch();
    const afterSixteen = 15;
    expect(betStatusThrough(match, bet(match, 'back'), afterSixteen, names))
      .toEqual({ text: 'Fictional Red 2 up · 2 to play · dormie', tone: 'live' });
    expect(betStatusThrough(match, bet(match, 'back:auto:17'), afterSixteen, names))
      .toEqual({ text: 'Starts hole 17', tone: 'upcoming' });
    expect(betStatusThrough(match, bet(match, 'front'), afterSixteen, names))
      .toEqual({ text: 'Fictional Red won', tone: 'settled' });
    expect(betStatusThrough(match, bet(match, 'back'), 7, names)).toEqual({ text: 'Starts hole 10', tone: 'upcoming' });
  });

  it('uses the saved result at the latest hole and flags stale bets for review', () => {
    const match = onlyMatch();
    expect(latestSavedIndex(match)).toBe(17);
    expect(betStatusThrough(match, bet(match, 'overall'), 17, names).text).toBe('Fictional Red won');
    expect(betStatusThrough(match, { ...bet(match, 'overall'), status: 'stale' }, 17, names))
      .toEqual({ text: 'Review required', tone: 'review' });
  });

  it('shows live positions from the saved result in an unfinished round', () => {
    const match = pressingNassau(12).result.matches[0];
    if (!match) throw new Error('Missing fictional match');
    expect(latestSavedIndex(match)).toBe(11);
    expect(betStatusThrough(match, bet(match, 'overall'), 11, names).text).toBe('Fictional Red 5 up · 6 to play');
    expect(betStatusThrough(match, bet(match, 'back'), 11, names).text).toBe('All square · 6 to play');
  });

  it('counts bet records and side money from saved settlements only', () => {
    const { result } = pressingNassau();
    const match = onlyMatch();
    const overall = match.bets.filter((entry) => entry.segment === 'overall');
    expect(betRecord(overall)).toEqual({ a: 5, b: 0, pushed: 0 });
    expect(sideNetMinor(overall, match.sideA)).toBe(2500);
    expect(sideNetMinor(overall, match.sideB)).toBe(-2500);
    expect(playerBetRecord(result, match.sideA.playerIds[0] ?? '')).toEqual({ won: 10, lost: 0, pushed: 0 });
    expect(playerBetRecord(result, match.sideB.playerIds[0] ?? '')).toEqual({ won: 0, lost: 10, pushed: 0 });
  });

  it('gives no side money while any bet amount is unknown', () => {
    const match = pressingNassau(12).result.matches[0];
    if (!match) throw new Error('Missing fictional match');
    expect(sideNetMinor(match.bets.filter((entry) => entry.segment === 'back'), match.sideA)).toBeNull();
  });

  it('ranks equal planned nets together and leaves unknown amounts unranked', () => {
    const ranked = rankedSettlement([
      { playerId: 'one', netMinor: 100, paysMinor: 0, collectsMinor: 100 },
      { playerId: 'two', netMinor: null, paysMinor: null, collectsMinor: null },
      { playerId: 'three', netMinor: 100, paysMinor: 0, collectsMinor: 100 },
      { playerId: 'four', netMinor: -200, paysMinor: 200, collectsMinor: 0 },
    ]);
    expect(ranked.map((entry) => [entry.player.playerId, entry.position]))
      .toEqual([['one', 1], ['three', 1], ['four', 3], ['two', null]]);
  });

  it('marks sides by initial, falling back to A and B when initials match', () => {
    expect(sideMarks({ a: 'Robin', b: 'Blake' })).toEqual({ a: 'R', b: 'B' });
    expect(sideMarks(names)).toEqual({ a: 'A', b: 'B' });
    expect(positionMark(2, { a: 'R', b: 'B' })).toBe('R2');
    expect(positionMark(-1, { a: 'R', b: 'B' })).toBe('B1');
    expect(positionMark(0, { a: 'R', b: 'B' })).toBe('AS');
  });

  it('follows the playing circuit for a match that starts mid-card', () => {
    const match = onlyMatch();
    const wrapped = { ...match, holes: [...match.holes.slice(7), ...match.holes.slice(0, 7)] };
    const overall = { ...bet(match, 'overall'), startHole: 8, endHole: 7 };
    expect(betHoleNumbers(wrapped, overall)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6, 7]);
    const front = bet(match, 'front');
    expect(betHoleNumbers(wrapped, front)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('marks a bet won once the replayed lead is more than the holes left, like the server', () => {
    const match = onlyMatch();
    const afterEight = 7;
    expect(betStatusThrough(match, bet(match, 'front'), afterEight, names))
      .toEqual({ text: 'Fictional Red won', tone: 'settled' });
    expect(betStatusThrough(match, bet(match, 'front'), 6, names))
      .toEqual({ text: 'Fictional Red won', tone: 'settled' });
    expect(betStatusThrough(match, bet(match, 'front'), 5, names))
      .toEqual({ text: 'Fictional Red 2 up · 3 to play', tone: 'live' });
  });

  it('shows a segment press once its parent bet’s previous hole is saved, even across the circuit', () => {
    // The group starts on 8, so golfer 1 goes 2 up on 8 and 9 and the Front press starts on hole 1.
    const match = pressingNassau(18, { startingHole: 8 }).result.matches[0];
    if (!match) throw new Error('Missing fictional match');
    const press = match.bets.find((entry) => entry.segment === 'front' && entry.origin === 'automatic');
    if (!press) throw new Error('Missing fictional Front press');
    expect(press.startHole).toBe(1);
    const view = (through: number) => ({ match, names, through, latest: false, singleMatch: false });
    expect(betVisibleThrough(view(0), press)).toBe(false);
    expect(betVisibleThrough(view(1), press)).toBe(true);
  });
});

describe('Nassau board with the turn press', () => {
  function turnMatch(startingHole: number, pressed = false): NassauMatchResult {
    const match = turnPressNassau({ startingHole, pressed, playedThrough: 18 }).result.matches[0];
    if (!match) throw new Error('Missing fictional turn-press match');
    return match;
  }

  it('walks Front and Back as the first and second nine played from hole 10', () => {
    const match = turnMatch(10);
    expect(followsPlayedNines(match)).toBe(true);
    expect(betHoleNumbers(match, bet(match, 'front'))).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(betHoleNumbers(match, bet(match, 'back'))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(betRunningPositions(match, bet(match, 'front'))?.at(-1)).toEqual({ number: 18, position: 1 });
  });

  it('walks a mid-circuit start without dropping holes from either nine', () => {
    const match = turnMatch(5);
    expect(betHoleNumbers(match, bet(match, 'front'))).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(betHoleNumbers(match, bet(match, 'back'))).toEqual([14, 15, 16, 17, 18, 1, 2, 3, 4]);
  });

  it('keeps printed nines on a shared circuit without the turn press', () => {
    const match = pressingNassau(18, { startingHole: 10 }).result.matches[0];
    if (!match) throw new Error('Missing fictional match');
    expect(followsPlayedNines(match)).toBe(false);
    expect(betHoleNumbers(match, bet(match, 'front'))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('names the nines First and Second for a start on 10 or mid-circuit, keeping the bet segments', () => {
    for (const start of [10, 5]) {
      const match = turnMatch(start);
      expect(namesPlayedNines(match)).toBe(true);
      expect(segmentTitle(bet(match, 'front'), false, match)).toBe('First nine');
      expect(segmentTitle(bet(match, 'back'), false, match)).toBe('Second nine');
      expect(nineTitle('overall', match)).toBe('Overall');
      expect(bet(match, 'back').segment).toBe('back');
    }
  });

  it('keeps Front and Back for a turn-press start on 1 and for printed nines', () => {
    const fromOne = turnMatch(1);
    expect(namesPlayedNines(fromOne)).toBe(false);
    expect(segmentTitle(bet(fromOne, 'front'), false, fromOne)).toBe('Front');
    expect(segmentTitle(bet(fromOne, 'back'), false, fromOne)).toBe('Back');
    const printed = pressingNassau(18, { startingHole: 10 }).result.matches[0];
    if (!printed) throw new Error('Missing fictional match');
    expect(segmentTitle(bet(printed, 'front'), false, printed)).toBe('Front');
  });

  it('names the turn press and the doubled stake only on the pressed second nine', () => {
    const match = turnMatch(1, true);
    expect(turnPressText(bet(match, 'back'), names)).toBe('Pressed at the turn by Fictional Blue · $10.00 a side');
    expect(turnPressText(bet(match, 'front'), names)).toBeNull();
    expect(turnPressText(bet(turnMatch(1), 'back'), names)).toBeNull();
  });
});
