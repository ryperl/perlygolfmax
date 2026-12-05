import { describe, expect, it } from 'vitest';
import type { KpEntry } from '../../domain/kp';
import type { HoleScore, RoundScores } from '../../domain/scoring';
import { fictionalKpRound } from '../kp/kp.test-support';
import type { KpCleanup } from './kp-last-save';
import { kpRemovalDraft, nextKpCleanup, replacedGroupKps, replacedKpMessage, stagedKpWinner, withReplaced } from './kp-last-save';
import type { GroupWrite } from './save-group';

const measured = (inches: number): KpEntry => ({ kind: 'measured', inches, onGreen: true, measurementId: '40000000-0000-4000-8000-000000000001' });

/** The fictional KP round with hole 1 scores set per golfer, in card order. */
function roundWithHoleOne(scores: readonly (HoleScore | undefined)[]): RoundScores {
  const round = fictionalKpRound();
  const cards = round.cards.map((card, index) => {
    const score = scores[index];
    if (!score) return card;
    return { ...card, holes: card.holes.map((hole) => hole.number === 1 ? { ...hole, score } : hole) };
  });
  return { ...round, cards };
}

/** A planned write; `stagedKp` is the KP the scorer explicitly staged, separate from the score payload. */
function write(playerId: string, score: HoleScore, stagedKp?: KpEntry | null): GroupWrite {
  return { playerId, score, draft: { text: '', baseEtag: 'fictional', status: 'draft', ...(stagedKp !== undefined ? { kp: stagedKp } : {}) } };
}

function ids(round: RoundScores): readonly [string, string, readonly string[]] {
  const [first, second] = round.cards;
  if (!first || !second) throw new Error('Missing fictional golfers');
  return [first.playerId, second.playerId, round.groups[0]?.playerIds ?? []];
}

const measurementId = '40000000-0000-4000-8000-000000000001';

function cleanup(winnerId: string, replaced: KpCleanup['replaced'] = []): KpCleanup {
  return { holeNumber: 1, winnerId, measurementId, replaced };
}

describe('choosing the KP winner', () => {
  it('uses only an explicitly staged measured KP, never a saved KP carried by a stroke-only write', () => {
    const carried = write('p1', { kind: 'strokes', strokes: 4, kp: measured(100) });
    expect(stagedKpWinner([carried])).toBeNull();
    expect(stagedKpWinner([carried, write('p2', { kind: 'unplayed', kp: measured(90) }, measured(90))]))
      .toEqual({ playerId: 'p2', measurementId });
    expect(stagedKpWinner([write('p3', { kind: 'unplayed' }, null)])).toBeNull();
  });
  it('starts cleanup for a staged KP and keeps unfinished cleanup when nothing new is staged', () => {
    const pending = cleanup('p1', [{ playerId: 'p2', displayName: 'Fictional 2', label: '8 ft 0 in' }]);
    expect(nextKpCleanup(undefined, 1, [write('p1', { kind: 'unplayed', kp: measured(60) }, measured(60))])).toEqual(cleanup('p1'));
    expect(nextKpCleanup(pending, 1, [write('p2', { kind: 'unplayed' }, null)])).toBe(pending);
    expect(nextKpCleanup(undefined, 2, [write('p2', { kind: 'strokes', strokes: 3 })])).toBeNull();
  });
  it('keeps remembered replacements for the same winner but resets them when the winner changes', () => {
    const pending = cleanup('p1', [{ playerId: 'p2', displayName: 'Fictional 2', label: '8 ft 0 in' }]);
    expect(nextKpCleanup(pending, 1, [write('p1', { kind: 'unplayed', kp: measured(50) }, measured(50))])?.replaced)
      .toEqual(pending.replaced);
    expect(nextKpCleanup(pending, 1, [write('p2', { kind: 'unplayed', kp: measured(40) }, measured(40))])?.replaced).toEqual([]);
  });
});

describe('last KP save wins within a group', () => {
  it('finds another golfer whose measured KP the saved winner replaces', () => {
    const round = roundWithHoleOne([{ kind: 'unplayed', kp: measured(100) }, { kind: 'strokes', strokes: 3, kp: measured(80) }]);
    const [first, second, playerIds] = ids(round);
    const secondName = round.cards[1]?.displayName ?? '';
    const replaced = replacedGroupKps(round, playerIds, cleanup(first));
    expect(replaced).toEqual([{ playerId: second, displayName: secondName, label: '6 ft 8 in' }]);
    expect(replacedKpMessage(replaced, 1)).toBe(
      `Another scorer also saved a KP for this group on hole 1: ${secondName} (6 ft 8 in). Your later save replaced it.`);
  });
  it('replaces nothing until the winner\'s own measured KP is saved', () => {
    const round = roundWithHoleOne([undefined, { kind: 'unplayed', kp: measured(80) }]);
    const [first, , playerIds] = ids(round);
    expect(replacedGroupKps(round, playerIds, cleanup(first))).toEqual([]);
  });
  it('replaces nothing when the winner\'s saved KP is not the measurement this scorer staged', () => {
    const older = { ...measured(100), measurementId: '40000000-0000-4000-8000-000000000099' };
    const round = roundWithHoleOne([{ kind: 'unplayed', kp: older }, { kind: 'unplayed', kp: measured(80) }]);
    const [first, , playerIds] = ids(round);
    expect(replacedGroupKps(round, playerIds, cleanup(first))).toEqual([]);
  });
  it('ignores an older No measurement, which is not a competing KP', () => {
    const round = roundWithHoleOne([{ kind: 'unplayed', kp: measured(100) }, { kind: 'unplayed', kp: { kind: 'no-measurement' } }]);
    const [first, , playerIds] = ids(round);
    expect(replacedGroupKps(round, playerIds, cleanup(first))).toEqual([]);
  });
  it('remembers each replaced golfer once across retries', () => {
    const entry = { playerId: 'p2', displayName: 'Fictional 2', label: '8 ft 0 in' };
    expect(withReplaced(cleanup('p1', [entry]), [entry]).replaced).toEqual([entry]);
  });
  it('removes the replaced KP while keeping that golfer\'s saved strokes', () => {
    const round = roundWithHoleOne([undefined, { kind: 'strokes', strokes: 3, kp: measured(80) }]);
    const second = round.cards[1];
    if (!second) throw new Error('Missing fictional golfer');
    expect(kpRemovalDraft(round, second.playerId, 1)).toMatchObject({ text: '3', baseEtag: second.etag, kp: null, status: 'draft' });
  });
});
