import { describe, expect, it } from 'vitest';
import { ballDropResultHint, gameDisplayName, gameScoringLabel, gameUnavailableMessage } from './game-presentation';
import { ballDropFormat, strokeGameFixture } from '../../domain/stroke-games.test-support';
import { churchieFixture } from '../../domain/churchie.test-support';
import type { RoundGameDefinition } from '../../domain/games';
import type { DotsGameDefinition } from '../../domain/dots';
import { stablefordPoints } from '../../domain/stableford';

describe('shared game availability copy', () => {
  it('shows custom Churchie names while normalizing only historical default spellings', () => {
    const game = churchieFixture().game;
    expect(gameDisplayName({ ...game, name: 'Churchie' })).toBe('Churchie');
    expect(gameDisplayName({ ...game, name: 'Churcie' })).toBe('Churchie');
    expect(gameDisplayName({ ...game, name: 'Churchy Game' })).toBe('Churchy Game');
    expect(gameDisplayName({ ...game, name: 'Fictional evening game' })).toBe('Fictional evening game');
  });

  it('distinguishes missing handicap inputs from pending or zero points', () => {
    expect(gameUnavailableMessage('missing-handicap-index')).toBe('No captured Handicap Index is available.');
    expect(gameUnavailableMessage('missing-tee-ratings')).toBe('Tee ratings are unavailable.');
    expect(gameUnavailableMessage('missing-stroke-index')).toBe('Hole stroke indexes are unavailable.');
    expect(gameUnavailableMessage('invalid-handicap-index')).toBe('The captured Handicap Index cannot be used.');
    expect(gameUnavailableMessage(undefined)).toBe('Score data is unavailable.');
  });
  it('uses the same preset/custom labels on game cards and leaderboards', () => {
    const game: RoundGameDefinition = {
      id: '00000000-0000-4000-8000-000000000001', name: 'Fictional game', preset: 'standard', basis: 'gross',
      handicapAllowancePercent: 95, points: stablefordPoints('standard'),
    };
    expect(gameScoringLabel(game)).toBe('Standard Stableford · Gross');
    expect(gameScoringLabel({ ...game, preset: 'modified', points: stablefordPoints('modified') })).toBe('Modified Stableford · Gross');
    expect(gameScoringLabel({ ...game, points: { ...game.points, betterScorePoints: 99 } })).toBe('Standard Stableford · Custom points · Gross');
    expect(gameScoringLabel({ ...game, basis: 'net', handicapAllowancePercent: 100 })).toBe('Standard Stableford · Net · 100% allowance');
    for (const [format, label] of [['two-net-better-ball', '2-man net Better Ball'], ['two-net-aggregate', '2-man net Aggregate'], ['four-two-net', '4-man 2-net Stableford']] as const) {
      expect(gameScoringLabel({ ...game, basis: 'net', format, teams: [] })).toBe(`${label} · Standard Stableford · Net · 95% allowance`);
    }
  });
});

describe('Ball Drop presentation', () => {
  it.each([
    ['ball-drop-net-gross', '1 Net + 1 Gross'], ['ball-drop-two-net', '2 Net'],
    ['ball-drop-three-net', '3 Net'], ['ball-drop-two-gross', '2 Gross'],
  ] as const)('names the %s format as %s', (format, label) => {
    const game = ballDropFormat(strokeGameFixture().ballDrop, format);
    expect(gameScoringLabel(game)).toContain(`Ball Drop · ${label} · 4-person teams`);
  });

  it('says how many balls count in the results hint', () => {
    expect(ballDropResultHint('ball-drop-two-net')).toMatch(/^Lowest two-ball score/);
    expect(ballDropResultHint('ball-drop-three-net')).toMatch(/^Lowest three-ball score/);
  });
});

describe('rotating Dots labels', () => {
  function rotating(rotationHoles: 3 | 6): DotsGameDefinition {
    const ids = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
    return { id: ids[0] ?? '', name: 'Fictional rotating Dots', kind: 'dots', version: 3, mode: 'rotating',
      rotationHoles, orderMode: 'tee-flip', playerIds: ids, groupNumber: 1, specials: [], stakeMinor: null,
      highLow: { version: 2, handicapRule: 'full-course-v1' } };
  }

  it('names net High/Low games after their saved rotation length', () => {
    expect(gameScoringLabel(rotating(3))).toBe('3s · Net High/Low + gross specials · Full handicap');
    expect(gameScoringLabel(rotating(6))).toBe('6s · Net High/Low + gross specials · Full handicap');
    const offLow: DotsGameDefinition = { ...rotating(3), highLow: { version: 2, handicapRule: 'group-low-v1' } } as DotsGameDefinition;
    expect(gameScoringLabel(offLow))
      .toBe('3s · Net High/Low + gross specials · Strokes off low');
  });

  it('names the rotation without High/Low, and leads every other mode with how it is played', () => {
    const { highLow, ...plain } = rotating(6);
    void highLow;
    expect(gameScoringLabel(plain)).toBe('6s · Partners change every 6 · Shared gross specials');
    const { rotationHoles, orderMode, ...rest } = plain;
    void rotationHoles; void orderMode;
    const individual = { ...rest, version: 1, mode: 'individual' } as DotsGameDefinition;
    expect(gameScoringLabel(individual)).toBe('Individual · Every golfer for themselves · Gross specials');
  });
});
