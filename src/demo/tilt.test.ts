import { describe, expect, it } from 'vitest';
import { defaultTiltSettings } from '../domain/tilt-settings';
import { calculateTiltStandings } from '../domain/tilt-standings';
import { demoTrip } from './trip';
import { demoTiltEvent } from './tilt';

describe('demo Tilt event', () => {
  it('uses only the fictional demo golfers', () => {
    const fictionalNames = new Set(demoTrip.golfers.map((golfer) => golfer.displayName));
    expect(demoTiltEvent.roster.every((golfer) => fictionalNames.has(golfer.displayName))).toBe(true);
  });

  it('has two complete rounds, one in progress and two to play', () => {
    const settings = defaultTiltSettings(demoTiltEvent.rounds.length);
    const standings = calculateTiltStandings(settings, demoTiltEvent);
    const statuses = demoTiltEvent.rounds.map((_, index) =>
      new Set(standings.players.map((player) => player.rounds[index]?.status)));
    expect(statuses.map((set) => [...set].sort())).toEqual([
      ['complete'], ['complete'], ['in-progress'], ['not-started'], ['not-started'],
    ]);
    expect(standings.projected).toBe(true);
  });
});
