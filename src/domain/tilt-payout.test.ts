import { describe, expect, it } from 'vitest';
import { calculateTiltDailyPrize, calculateTiltPayout, splitPlaceMoney } from './tilt-payout.js';
import { calculateTiltStandings, tiltRoundLeaderboard } from './tilt-standings.js';
import { birdie, completeRound, grossSettings, playerRound } from './tilt.test-support.js';

function golfer(playerId: string, place: number | null) {
  return { playerId, displayName: playerId, place };
}

const defaultPlaces = [250_00, 150_00, 100_00];

describe('Tilt payout', () => {
  it('test 5: two golfers tied for 2nd split 2nd and 3rd place money, $125 each', () => {
    const awards = splitPlaceMoney(defaultPlaces, [golfer('alex', 1), golfer('blake', 2), golfer('casey', 2)]);
    expect(awards.map((award) => [award.playerId, award.place, award.tied, award.amountMinor])).toEqual([
      ['alex', 1, false, 250_00], ['blake', 2, true, 125_00], ['casey', 2, true, 125_00],
    ]);
  });

  it('splits only the paid places a tie reaches into', () => {
    const awards = splitPlaceMoney(defaultPlaces, [golfer('a', 1), golfer('b', 2), golfer('c', 3), golfer('d', 3),
      golfer('e', 3)]);
    expect(awards.filter((award) => award.place === 3).map((award) => award.amountMinor))
      .toEqual([33_33, 33_33, 33_33]);
  });

  it('pays nobody below the paid places or without a place', () => {
    const awards = splitPlaceMoney(defaultPlaces, [golfer('a', 1), golfer('b', 2), golfer('c', 3), golfer('d', 4),
      golfer('e', null)]);
    expect(awards.map((award) => award.playerId)).toEqual(['a', 'b', 'c']);
  });

  it('pays the default pool from standings and reports cents that cannot be split as unallocated', () => {
    const rounds = [completeRound('r1', { alex: [birdie], blake: [], casey: [], devon: [] })];
    const roster = ['alex', 'blake', 'casey', 'devon'].map((id) => ({ playerId: id, displayName: id }));
    const settings = grossSettings();
    const payout = calculateTiltPayout(settings, calculateTiltStandings(settings, { roster, rounds }));
    // Alex wins $250; three golfers tie for 2nd and split $250, leaving one cent.
    expect(payout.awards.map((award) => award.amountMinor)).toEqual([250_00, 83_33, 83_33, 83_33]);
    expect(payout.unallocatedMinor).toBe(1);
    expect(payout.projected).toBe(false);
  });

  it('keeps unoccupied places unallocated and the payout projected while rounds are unfinished', () => {
    const rounds = [{ roundId: 'r1', name: 'One', players: [playerRound('alex', [birdie])] }];
    const roster = [{ playerId: 'alex', displayName: 'Alex' }];
    const settings = grossSettings();
    const payout = calculateTiltPayout(settings, calculateTiltStandings(settings, { roster, rounds }));
    expect(payout.awards.map((award) => award.amountMinor)).toEqual([250_00]);
    expect(payout.unallocatedMinor).toBe(250_00);
    expect(payout.projected).toBe(true);
  });
});

describe('Tilt daily prize', () => {
  const rounds = [completeRound('r1', { alex: [birdie], blake: [birdie], casey: [] })];
  const roster = ['alex', 'blake', 'casey'].map((id) => ({ playerId: id, displayName: id }));

  it('is off by default', () => {
    const settings = grossSettings();
    const rows = tiltRoundLeaderboard(calculateTiltStandings(settings, { roster, rounds }), 'r1');
    expect(calculateTiltDailyPrize(settings, rows)).toBeNull();
  });

  it('splits the prize between tied best rounds', () => {
    const settings = grossSettings({ dailyPrizeMinor: 25_00 });
    const rows = tiltRoundLeaderboard(calculateTiltStandings(settings, { roster, rounds }), 'r1');
    const prize = calculateTiltDailyPrize(settings, rows);
    expect(prize?.awards.map((award) => [award.playerId, award.amountMinor]))
      .toEqual([['alex', 12_50], ['blake', 12_50]]);
    expect(prize?.unallocatedMinor).toBe(0);
  });
});
