import { describe, expect, it } from 'vitest';
import type { KpEntry } from '../../domain/kp';
import type { KpGroupDraft, KpSheetGolfer } from './kp-sheet-state';
import { extraMeasuredGolfers, groupKpChanges, groupKpHolder, initialGroupDraft, readKpFields } from './kp-sheet-state';

const fixedId = () => '30000000-0000-4000-8000-000000000001';

function measured(inches: number): KpEntry {
  return { kind: 'measured', inches, onGreen: true, measurementId: fixedId() };
}

function golfer(playerId: string, value: KpEntry | null | undefined = undefined, editable = true): KpSheetGolfer {
  return { playerId, name: `Fictional ${playerId}`, value, unsaved: false, saved: value, editable };
}

function draft(holderId: string | null, feet: string, inches = ''): KpGroupDraft {
  return { holderId, feet, inches, dirty: true };
}

describe('typed KP distance', () => {
  it('treats a blank part as zero once the other part is typed', () => {
    expect(readKpFields('12', '')).toEqual({ kind: 'distance', inches: 144 });
    expect(readKpFields('', '8')).toEqual({ kind: 'distance', inches: 8 });
    expect(readKpFields('0', '0')).toEqual({ kind: 'distance', inches: 0 });
  });
  it('keeps both blank as no distance and rejects inches over 11 or non-whole numbers', () => {
    expect(readKpFields(' ', '')).toEqual({ kind: 'blank' });
    expect(readKpFields('3', '12')).toEqual({ kind: 'invalid' });
    expect(readKpFields('3.5', '')).toEqual({ kind: 'invalid' });
  });
});

describe('the group KP holder', () => {
  it('is the closest measured golfer, ignoring an older No measurement', () => {
    const golfers = [golfer('a', { kind: 'no-measurement' }), golfer('b', measured(200)), golfer('c', measured(90))];
    expect(groupKpHolder(golfers)?.playerId).toBe('c');
    expect(extraMeasuredGolfers(golfers).map((entry) => entry.playerId)).toEqual(['b']);
    expect(initialGroupDraft(golfers)).toEqual({ holderId: 'c', feet: '7', inches: '6', dirty: false });
  });
  it('is nobody when the group has no measured entry', () => {
    expect(groupKpHolder([golfer('a'), golfer('b', { kind: 'no-measurement' })])).toBeNull();
    expect(initialGroupDraft([golfer('a')])).toEqual({ holderId: null, feet: '', inches: '', dirty: false });
  });
});

describe('what saving the group KP stages', () => {
  it('stages the chosen golfer as an on-green measurement', () => {
    expect(groupKpChanges([golfer('a'), golfer('b')], draft('b', '12', '4'), fixedId)).toEqual({ kind: 'changes',
      changes: [{ playerId: 'b', entry: measured(148) }] });
  });
  it('moves the KP to a new golfer by removing the previous holder', () => {
    const golfers = [golfer('a', measured(200)), golfer('b')];
    expect(groupKpChanges(golfers, draft('b', '9'), fixedId)).toEqual({ kind: 'changes',
      changes: [{ playerId: 'b', entry: measured(108) }, { playerId: 'a', entry: null }] });
  });
  it('removes every entry when nobody is chosen and the distance is blank', () => {
    const golfers = [golfer('a', measured(200)), golfer('b', { kind: 'no-measurement' }), golfer('c')];
    expect(groupKpChanges(golfers, draft(null, ''), fixedId)).toEqual({ kind: 'changes',
      changes: [{ playerId: 'a', entry: null }, { playerId: 'b', entry: null }] });
  });
  it('stages nothing when the sheet was not changed or the distance is the same', () => {
    const golfers = [golfer('a', measured(30)), golfer('b', { kind: 'no-measurement' })];
    expect(groupKpChanges(golfers, initialGroupDraft(golfers), fixedId)).toEqual({ kind: 'changes', changes: [] });
    expect(groupKpChanges([golfer('a', measured(30))], draft('a', '2', '6'), fixedId)).toEqual({ kind: 'changes', changes: [] });
  });
  it('never removes an entry the user cannot edit', () => {
    const golfers = [golfer('a', measured(200), false), golfer('b')];
    expect(groupKpChanges(golfers, draft('b', '9'), fixedId)).toEqual({ kind: 'changes',
      changes: [{ playerId: 'b', entry: measured(108) }] });
  });
  it('asks for a golfer, a distance or a valid distance instead of guessing', () => {
    const golfers = [golfer('a'), golfer('b', undefined, false)];
    expect(groupKpChanges(golfers, draft(null, '9'), fixedId)).toEqual({ kind: 'problem', problem: 'choose-golfer' });
    expect(groupKpChanges(golfers, draft('b', '9'), fixedId)).toEqual({ kind: 'problem', problem: 'choose-golfer' });
    expect(groupKpChanges(golfers, draft('a', ''), fixedId)).toEqual({ kind: 'problem', problem: 'enter-distance' });
    expect(groupKpChanges(golfers, draft('a', '4', '15'), fixedId)).toEqual({ kind: 'problem', problem: 'invalid-distance' });
  });
});
