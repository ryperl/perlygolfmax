import { describe, expect, it } from 'vitest';
import { GameDeclarationConflictError, mergeSixesRecords, scoreDeclarationIntent, scoreMatchesIntent } from './game-declarations.js';
import type { HoleScore } from './scoring.js';
import { preserveScoreExtras, sameHoleScore } from './scoring.js';
import type { SixesHoleRecord } from './sixes.js';
import { strokeGameId } from './stroke-games.test-support.js';

const ids = [1, 2, 3, 4].map((index) => strokeGameId(index));
const receipt: SixesHoleRecord = { number: 1, gameId: strokeGameId(1600), gameEtag: 'fictional-game-revision',
  order: { playerIds: ids } };
const lateReceipt: SixesHoleRecord = { ...receipt, order: { ...receipt.order, recordedLate: true } };
const savedWithOrder: HoleScore = { kind: 'strokes', strokes: 4, sixes: [lateReceipt] };

describe('Sixes order receipts are immutable once saved', () => {
  it('keeps the saved receipt when an edit resends the same order without the server’s late marker', () => {
    expect(mergeSixesRecords([receipt], [lateReceipt])).toEqual([lateReceipt]);
  });

  it('refuses a different order or a different hole for the same game', () => {
    const reordered = { ...receipt, order: { playerIds: [...ids].reverse() } };
    expect(() => mergeSixesRecords([reordered], [lateReceipt])).toThrow(GameDeclarationConflictError);
    expect(() => mergeSixesRecords([{ ...receipt, number: 2 }], [lateReceipt])).toThrow(GameDeclarationConflictError);
  });

  it('a raw-only score edit or clear keeps the saved order', () => {
    expect(preserveScoreExtras({ kind: 'strokes', strokes: 5 }, savedWithOrder).sixes).toEqual([lateReceipt]);
    expect(preserveScoreExtras({ kind: 'unplayed' }, savedWithOrder).sixes).toEqual([lateReceipt]);
  });

  it('an intent that resends the order matches the saved, server-marked receipt', () => {
    const intent: HoleScore = { kind: 'strokes', strokes: 4, sixes: [receipt] };
    expect(scoreMatchesIntent(savedWithOrder, intent)).toBe(true);
    expect(sameHoleScore(savedWithOrder, preserveScoreExtras(intent, savedWithOrder))).toBe(true);
    expect(scoreMatchesIntent(savedWithOrder, { ...intent, sixes: [{ ...receipt, order: { playerIds: [...ids].reverse() } }] }))
      .toBe(false);
  });

  it('does not resend an unchanged saved order in a raw score write', () => {
    const intent = scoreDeclarationIntent({ kind: 'strokes', strokes: 5, sixes: [receipt] }, savedWithOrder);
    expect(intent).toEqual({ kind: 'strokes', strokes: 5 });
  });

  it('sends a newly staged order', () => {
    const intent = scoreDeclarationIntent({ kind: 'strokes', strokes: 4, sixes: [receipt] }, { kind: 'unplayed' });
    expect(intent.sixes).toEqual([receipt]);
  });
});
