import { describe, expect, it } from 'vitest';
import type { DotsContest } from '../../domain/dots';
import {
  assassinHint, blockedReason, contestOutcome, contestWords, withNoQualifier, withSecond, withWinner,
} from './contest-picker';

const names: Readonly<Record<string, string>> = { riley: 'Riley', jamie: 'Jamie', sam: 'Sam', avery: 'Avery' };
const name = (playerId: string) => names[playerId] ?? 'Golfer unavailable';
// Riley and Jamie play Sam and Avery, as in the design mockups.
const sides = [['riley', 'jamie'], ['sam', 'avery']] as const;
const partnered = { name, counted: true, assassinSides: sides };

describe('contest picker words', () => {
  it('calls the Long Drive Assassin Big Dick and the others Assassin', () => {
    expect(contestWords('long-drive')).toMatchObject({ first: 'Longest', assassin: 'Big Dick',
      none: 'No one in the fairway · Long Drive carries', second: '2nd longest · only for Big Dick', par: 5 });
    expect(contestWords('kp')).toMatchObject({ first: 'Closest', assassin: 'Assassin',
      none: 'No one on the green · KP carries', qualifier: 'par 3 · green in regulation', par: 3 });
    expect(contestWords('blue-plate')).toMatchObject({ none: 'No one on the green · Blue Plate carries', par: 5 });
  });
});

describe('contest decisions', () => {
  it('awards a tapped winner, and takes a second tap back to pending', () => {
    const awarded = withWinner(undefined, 'kp', 'sam');
    expect(awarded).toEqual({ kind: 'kp', status: 'awarded', winnerId: 'sam' });
    expect(withWinner(awarded, 'kp', 'sam')).toBeUndefined();
  });

  it('keeps a second place across a new winner, unless the second becomes the winner', () => {
    const withRiley: DotsContest = { kind: 'kp', status: 'awarded', winnerId: 'jamie', secondId: 'riley' };
    expect(withWinner(withRiley, 'kp', 'sam')).toEqual({ kind: 'kp', status: 'awarded', winnerId: 'sam', secondId: 'riley' });
    expect(withWinner(withRiley, 'kp', 'riley')).toEqual({ kind: 'kp', status: 'awarded', winnerId: 'riley' });
  });

  it('replaces a no-qualifier decision with a winner, and toggles no qualifier back to pending', () => {
    const none = withNoQualifier(undefined, 'long-drive');
    expect(none).toEqual({ kind: 'long-drive', status: 'no-qualifier' });
    expect(withNoQualifier(none, 'long-drive')).toBeUndefined();
    expect(withWinner(none, 'long-drive', 'avery')).toEqual({ kind: 'long-drive', status: 'awarded', winnerId: 'avery' });
  });

  it('sets and clears a second place without leaving an empty key', () => {
    const awarded: DotsContest = { kind: 'blue-plate', status: 'awarded', winnerId: 'jamie' };
    const withSecondPlace = withSecond(awarded, 'riley');
    expect(withSecondPlace).toEqual({ ...awarded, secondId: 'riley' });
    expect(withSecond(withSecondPlace, undefined)).toEqual(awarded);
    expect(Object.keys(withSecond(withSecondPlace, undefined))).not.toContain('secondId');
  });
});

describe('blocked reasons', () => {
  it('names the special that blocks the pick', () => {
    expect(blockedReason([{ code: 'SANDY_KP', kinds: ['sandy', 'kp'] }], 'kp')).toBe('Sandy');
    expect(blockedReason([{ code: 'SEVE_CATEGORY', kinds: ['seve', 'long-drive'] }], 'long-drive')).toBe('Seve');
  });

  it('ignores conflicts about other specials, and says Unavailable when no other special is named', () => {
    expect(blockedReason([{ code: 'HOGAN_SEVE', kinds: ['hogan', 'seve'] }], 'kp')).toBeUndefined();
    expect(blockedReason([{ code: 'SCORE_QUALIFICATION', kinds: ['kp'] }], 'kp')).toBe('Unavailable');
  });
});

describe('contest outcome line', () => {
  it('keeps a missing decision pending, never no qualifier', () => {
    expect(contestOutcome('kp', undefined, partnered)).toEqual({ title: 'KP · pending', detail: 'Pick the closest, or no one.' });
  });

  it('says a contest with no qualifier carries, or only that there is no Assassin when the contest is off', () => {
    const none: DotsContest = { kind: 'kp', status: 'no-qualifier' };
    expect(contestOutcome('kp', none, partnered)).toEqual({ title: 'No KP · carries', detail: 'It carries to the next par 3.' });
    expect(contestOutcome('kp', none, { ...partnered, counted: false }))
      .toEqual({ title: 'No KP', detail: 'No one qualified, so no Assassin.' });
  });

  it('names an Assassin when partners hold 1st and 2nd', () => {
    const contest: DotsContest = { kind: 'kp', status: 'awarded', winnerId: 'jamie', secondId: 'riley' };
    expect(contestOutcome('kp', contest, partnered)).toEqual({ title: 'Assassin · Jamie + Riley',
      detail: 'Partners hold 1st and 2nd. Jamie also takes KP.' });
    const drive: DotsContest = { ...contest, kind: 'long-drive' };
    expect(contestOutcome('long-drive', drive, partnered).title).toBe('Big Dick · Jamie + Riley');
  });

  it('explains no Assassin when the second plays on the other side', () => {
    const contest: DotsContest = { kind: 'kp', status: 'awarded', winnerId: 'sam', secondId: 'riley' };
    expect(contestOutcome('kp', contest, partnered)).toEqual({ title: 'KP · Sam',
      detail: 'No Assassin: Riley plays on the other side.' });
  });

  it('ignores a saved second where Assassin does not apply', () => {
    const contest: DotsContest = { kind: 'kp', status: 'awarded', winnerId: 'sam', secondId: 'riley' };
    expect(contestOutcome('kp', contest, { ...partnered, assassinSides: undefined })).toEqual({ title: 'KP · Sam' });
  });

  it('never says a switched-off contest is won; it only decides Assassin', () => {
    const contest: DotsContest = { kind: 'kp', status: 'awarded', winnerId: 'sam' };
    expect(contestOutcome('kp', contest, { ...partnered, counted: false })).toEqual({ title: 'Closest · Sam',
      detail: 'KP is off here; it only decides Assassin.' });
    const pair: DotsContest = { ...contest, winnerId: 'jamie', secondId: 'riley' };
    expect(contestOutcome('kp', pair, { ...partnered, counted: false }).detail).toBe('Partners hold 1st and 2nd.');
  });
});

describe('Assassin hint', () => {
  it('points par-3 players to the par-5 contests and names Big Dick only when Long Drive is played', () => {
    expect(assassinHint(3, true)).toBe('Long Drive and Blue Plate on par 5s work the same way. '
      + 'On Long Drive, Assassin is called Big Dick.');
    expect(assassinHint(3, false)).toBe('Blue Plate on par 5s works the same way.');
    expect(assassinHint(5, true)).toBe('On Long Drive, Assassin is called Big Dick.');
    expect(assassinHint(5, false)).toBeUndefined();
    expect(assassinHint(4, true)).toBeUndefined();
  });
});
