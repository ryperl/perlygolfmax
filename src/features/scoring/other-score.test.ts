import { describe, expect, it } from 'vitest';
import {
  initialOtherStrokes, initialPickedUp, otherScoreDescription, otherScoreText, parseOtherStrokes,
} from './other-score';
import { golferInitials } from './golfer-initials';

describe('Other score sheet values', () => {
  it('opens on the golfer’s number, a pickup’s reported number, or a triple bogey', () => {
    expect(initialOtherStrokes({ kind: 'strokes', strokes: 9 }, 4)).toBe(9);
    expect(initialOtherStrokes({ kind: 'picked-up', reportedStrokes: 6 }, 4)).toBe(6);
    expect(initialOtherStrokes({ kind: 'picked-up' }, 3)).toBe(6);
    expect(initialOtherStrokes({ kind: 'unplayed' }, 5)).toBe(8);
    expect(initialOtherStrokes({ kind: 'did-not-finish' }, 4)).toBe(7);
    expect(initialOtherStrokes(null, 4)).toBe(7);
  });

  it('turns the pickup switch on only for a golfer already marked as a pickup', () => {
    expect(initialPickedUp({ kind: 'picked-up', reportedStrokes: 7 })).toBe(true);
    expect(initialPickedUp({ kind: 'did-not-finish' })).toBe(false);
    expect(initialPickedUp({ kind: 'strokes', strokes: 7 })).toBe(false);
  });

  it('writes a pickup as X and its number, never DNF', () => {
    expect(otherScoreText(7, true)).toBe('X7');
    expect(otherScoreText(7, false)).toBe('7');
  });

  it('accepts only whole strokes of 1 or more', () => {
    expect(parseOtherStrokes(' 8 ')).toBe(8);
    expect(parseOtherStrokes('0')).toBeNull();
    expect(parseOtherStrokes('-2')).toBeNull();
    expect(parseOtherStrokes('7.5')).toBeNull();
    expect(parseOtherStrokes('X7')).toBeNull();
    expect(parseOtherStrokes('')).toBeNull();
    expect(parseOtherStrokes('9'.repeat(20))).toBeNull();
  });

  it('names the score against par', () => {
    expect(otherScoreDescription(7, 4)).toBe('Triple bogey · +3 on a par 4');
    expect(otherScoreDescription(3, 5)).toBe('Eagle · -2 on a par 5');
    expect(otherScoreDescription(4, 4)).toBe('Par · E on a par 4');
    expect(otherScoreDescription(10, 4)).toBe('6 over · +6 on a par 4');
  });
});

describe('golfer initials', () => {
  it('uses the first and last words of the name', () => {
    expect(golferInitials('Riley Park')).toBe('RP');
    expect(golferInitials('  jamie de la cruz ')).toBe('JC');
    expect(golferInitials('Sam')).toBe('S');
    expect(golferInitials('   ')).toBe('');
  });
});
