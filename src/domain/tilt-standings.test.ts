import { describe, expect, it } from 'vitest';
import type { TiltEventInput, TiltStanding } from './tilt-standings.js';
import { calculateTiltStandings, tiltRoundLeaderboard, tiltScoringStarted } from './tilt-standings.js';
import { birdie, bogey, completeRound, double, grossSettings, playerRound } from './tilt.test-support.js';
import type { TiltRoundInput } from './tilt.js';

const roster = [
  { playerId: 'alex', displayName: 'Alex Fairway' },
  { playerId: 'blake', displayName: 'Blake Birdie' },
  { playerId: 'casey', displayName: 'Casey Green' },
];

function standingFor(players: readonly TiltStanding[], playerId: string): TiltStanding {
  const standing = players.find((player) => player.playerId === playerId);
  if (!standing) throw new Error(`No standing for ${playerId}`);
  return standing;
}

function event(rounds: readonly TiltRoundInput[]): TiltEventInput {
  return { roster, rounds };
}

/** 16 pars then two birdies: 36 points and finishes on 3x. */
const finishOnThree = [...Array.from({ length: 16 }, () => 0), birdie, birdie];

describe('Tilt multiplier across rounds', () => {
  it('test 4: starts round 2 at 1x when the multiplier resets each round', () => {
    const settings = grossSettings({ multiplierBetweenRounds: 'reset' });
    const rounds = [completeRound('r1', { alex: finishOnThree }), completeRound('r2', { alex: [] })];
    const alex = standingFor(calculateTiltStandings(settings, event(rounds)).players, 'alex');
    expect(alex.rounds[1]?.startingMultiplier).toBe(1);
    expect(alex.rounds[1]?.points).toBe(36);
  });

  it('test 4: starts round 2 at 3x when the multiplier carries over', () => {
    const settings = grossSettings({ multiplierBetweenRounds: 'carry' });
    const rounds = [completeRound('r1', { alex: finishOnThree }), completeRound('r2', { alex: [] })];
    const alex = standingFor(calculateTiltStandings(settings, event(rounds)).players, 'alex');
    expect(alex.rounds[1]?.startingMultiplier).toBe(3);
    // The first par scores 2 x 3, then the multiplier resets.
    expect(alex.rounds[1]?.points).toBe(36 + 4);
  });

  it('keeps round 2 waiting while round 1 is unfinished and the multiplier carries over', () => {
    const settings = grossSettings({ multiplierBetweenRounds: 'carry' });
    const rounds = [{ roundId: 'r1', name: 'One', players: [playerRound('alex', [birdie])] },
      completeRound('r2', { alex: [] })];
    const alex = standingFor(calculateTiltStandings(settings, event(rounds)).players, 'alex');
    expect(alex.rounds[1]?.status).toBe('waiting');
    expect(alex.total).toBe(4);
    expect(alex.status).toBe('provisional');
  });
});

describe('Tilt counted rounds', () => {
  // Alex: 36, then a missed round, then -72 (all doubles). Blake plays all three for 36 each.
  const allDoubles = Array.from({ length: 18 }, () => double);
  const rounds = [
    completeRound('r1', { alex: [], blake: [] }),
    completeRound('r2', { blake: [] }),
    completeRound('r3', { alex: allDoubles, blake: [] }),
  ];

  it('adds every round by default, a missed round counting 0', () => {
    const alex = standingFor(calculateTiltStandings(grossSettings(), event(rounds)).players, 'alex');
    expect(alex.total).toBe(-36);
    expect(alex.roundsPlayed).toBe(2);
  });

  it('can count a missed round as 0 among the best N, ahead of a negative round', () => {
    const settings = grossSettings({ roundsCounted: { kind: 'best', count: 2 }, missedRound: 'zero' });
    const alex = standingFor(calculateTiltStandings(settings, event(rounds)).players, 'alex');
    expect(alex.total).toBe(36);
    expect(alex.countedRoundIds).toEqual(['r1', 'r2']);
  });

  it('never counts an excluded missed round among the best N', () => {
    const settings = grossSettings({ roundsCounted: { kind: 'best', count: 2 }, missedRound: 'excluded' });
    const alex = standingFor(calculateTiltStandings(settings, event(rounds)).players, 'alex');
    expect(alex.total).toBe(-36);
    expect(alex.countedRoundIds).toEqual(['r1', 'r3']);
  });
});

describe('Tilt rounds with unknown points', () => {
  it('never counts a round still waiting on its carry as 0 among the best N', () => {
    // Round 1 is unfinished at -4 (a double then an unplayed hole); round 2 waits on round 1's multiplier.
    const settings = grossSettings({ multiplierBetweenRounds: 'carry', missedRound: 'excluded',
      roundsCounted: { kind: 'best', count: 1 } });
    const rounds = [{ roundId: 'r1', name: 'One', players: [playerRound('alex', [double])] },
      completeRound('r2', { alex: [] })];
    const alex = standingFor(calculateTiltStandings(settings, { roster: roster.slice(0, 1), rounds }).players, 'alex');
    expect(alex.rounds[1]?.status).toBe('waiting');
    expect(alex.total).toBe(-4);
    expect(alex.countedRoundIds).toEqual(['r1']);
  });

  it('does not rank or pay a golfer whose saved holes have no counted points yet', () => {
    // Blake saved hole 2 but not hole 1, so nothing counts yet; Casey is on -4.
    const rounds = [{ roundId: 'r1', name: 'One', players: [playerRound('alex', [birdie]),
      playerRound('blake', [null, birdie]), playerRound('casey', [double])] }];
    const { players } = calculateTiltStandings(grossSettings(), event(rounds));
    expect(players.map((player) => [player.playerId, player.place])).toEqual([
      ['alex', 1], ['casey', 2], ['blake', null],
    ]);
  });
});

describe('Tilt ranking', () => {
  it('shares a place between equal totals when ties split', () => {
    const rounds = [completeRound('r1', { alex: [birdie], blake: [birdie], casey: [] })];
    const { players } = calculateTiltStandings(grossSettings(), event(rounds));
    expect(players.map((player) => [player.playerId, player.place, player.tied]))
      .toEqual([['alex', 1, true], ['blake', 1, true], ['casey', 3, false]]);
  });

  it('breaks an equal total on birdies or better across the event first', () => {
    // Alex birdies then bogeys (4 + 0); Blake pars twice (2 + 2). Both total the same.
    const rounds = [completeRound('r1', { alex: [birdie, bogey], blake: [0, 0] })];
    const settings = grossSettings({ tieHandling: 'tiebreakers' });
    const { players } = calculateTiltStandings(settings, { roster: roster.slice(0, 2), rounds });
    expect(standingFor(players, 'alex').total).toBe(standingFor(players, 'blake').total);
    expect(players.map((player) => [player.playerId, player.place])).toEqual([['alex', 1], ['blake', 2]]);
  });

  it('then compares the final round score, then its back nine', () => {
    // Both total 38 with one birdie. Alex's birdie streak is on the front nine (back nine 16), Blake's on the
    // back nine (back nine 22). Missing holes are pars.
    const alexCard = [birdie, 0, 0, 0, 0, 0, 0, 0, 0, bogey];
    const blakeCard = [bogey, 0, 0, 0, 0, 0, 0, 0, 0, birdie];
    const rounds = [completeRound('r1', { alex: alexCard, blake: blakeCard })];
    const settings = grossSettings({ tieHandling: 'tiebreakers' });
    const { players } = calculateTiltStandings(settings, { roster: roster.slice(0, 2), rounds });
    expect(players.map((player) => [player.playerId, player.place, player.tied]))
      .toEqual([['blake', 1, false], ['alex', 2, false]]);
  });

  it('leaves golfers without scores or with unavailable rounds unranked and last', () => {
    const rounds = [{ roundId: 'r1', name: 'One', players: [playerRound('alex', [birdie]),
      playerRound('blake', [birdie], null)] }];
    const settings = grossSettings({ scoreBasis: 'net' });
    const { players } = calculateTiltStandings(settings, event(rounds));
    expect(players.map((player) => [player.playerId, player.place, player.status])).toEqual([
      ['alex', 1, 'provisional'], ['casey', null, 'not-started'], ['blake', null, 'unavailable'],
    ]);
  });
});

describe('Tilt round leaderboard and lock', () => {
  it('ranks one round by its own points', () => {
    const rounds = [completeRound('r1', { alex: [], blake: [birdie], casey: [] })];
    const standings = calculateTiltStandings(grossSettings(), event(rounds));
    const rows = tiltRoundLeaderboard(standings, 'r1');
    expect(rows.map((row) => [row.playerId, row.place, row.round.points]))
      .toEqual([['blake', 1, 40], ['alex', 2, 36], ['casey', 2, 36]]);
  });

  it('locks scoring settings once any hole is saved', () => {
    expect(tiltScoringStarted(event([{ roundId: 'r1', name: 'One', players: [playerRound('alex', [])] }])))
      .toBe(false);
    expect(tiltScoringStarted(event([{ roundId: 'r1', name: 'One', players: [playerRound('alex', ['pickup'])] }])))
      .toBe(true);
  });
});
