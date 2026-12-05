import { describe, expect, it } from 'vitest';
import type { KpEntry } from '../../domain/kp';
import type { HoleScore, RoundScores } from '../../domain/scoring';
import { fictionalKpRound } from '../kp/kp.test-support';
import { kpRemovalDraft, replacedGroupKps, replacedKpMessage } from './kp-last-save';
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

function write(playerId: string, score: HoleScore): GroupWrite {
  return { playerId, score, draft: { text: '', baseEtag: 'fictional', status: 'draft' } };
}

describe('last KP save wins within a group', () => {
  it('finds another golfer whose measured KP the latest measured save replaces', () => {
    const round = roundWithHoleOne([{ kind: 'unplayed', kp: measured(100) }, { kind: 'strokes', strokes: 3, kp: measured(80) }]);
    const [first, second] = round.cards;
    if (!first || !second) throw new Error('Missing fictional golfers');
    const playerIds = round.groups[0]?.playerIds ?? [];
    const replaced = replacedGroupKps(round, playerIds, 1, [write(first.playerId, { kind: 'unplayed', kp: measured(100) })]);
    expect(replaced).toEqual([{ playerId: second.playerId, displayName: second.displayName, label: '6 ft 8 in' }]);
    expect(replacedKpMessage(replaced, 1)).toBe(
      `Another scorer also saved a KP for this group on hole 1: ${second.displayName} (6 ft 8 in). Your later save replaced it.`);
  });
  it('replaces nothing when this save removed a KP or saved only strokes', () => {
    const round = roundWithHoleOne([undefined, { kind: 'unplayed', kp: measured(80) }]);
    const first = round.cards[0];
    if (!first) throw new Error('Missing fictional golfer');
    const playerIds = round.groups[0]?.playerIds ?? [];
    expect(replacedGroupKps(round, playerIds, 1, [write(first.playerId, { kind: 'strokes', strokes: 4 })])).toEqual([]);
    expect(replacedGroupKps(round, playerIds, 1, [])).toEqual([]);
  });
  it('ignores an older No measurement, which is not a competing KP', () => {
    const round = roundWithHoleOne([{ kind: 'unplayed', kp: measured(100) }, { kind: 'unplayed', kp: { kind: 'no-measurement' } }]);
    const first = round.cards[0];
    if (!first) throw new Error('Missing fictional golfer');
    const playerIds = round.groups[0]?.playerIds ?? [];
    expect(replacedGroupKps(round, playerIds, 1, [write(first.playerId, { kind: 'unplayed', kp: measured(100) })])).toEqual([]);
  });
  it('removes the replaced KP while keeping that golfer\'s saved strokes', () => {
    const round = roundWithHoleOne([undefined, { kind: 'strokes', strokes: 3, kp: measured(80) }]);
    const second = round.cards[1];
    if (!second) throw new Error('Missing fictional golfer');
    expect(kpRemovalDraft(round, second.playerId, 1)).toMatchObject({ text: '3', baseEtag: second.etag, kp: null, status: 'draft' });
  });
});
