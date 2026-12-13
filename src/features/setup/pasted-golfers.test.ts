import { describe, expect, it } from 'vitest';
import { fictionalId } from '../../client/catalog.test-support';
import type { PlayerProfile } from '../../domain/catalog';
import { lineKey, maximumPastedLines, pasteAdditions, previewPastedGolfers, readPastedLine,
  type SimilarChoice } from './pasted-golfers';

function golfer(number: number, displayName: string, index?: string): PlayerProfile {
  const currentIndex = index === undefined ? null : {
    id: fictionalId(500 + number), value: index, effectiveDate: '2026-01-01', source: 'GHIN',
    recordedAt: '2026-01-01T00:00:00Z', recordedBy: { kind: 'public-player-creation' as const, verified: false as const },
    previousObservationId: null,
  };
  return { id: fictionalId(number), displayName, currentIndex, etag: 'player-v1', createdAt: '2026-01-01T00:00:00Z' };
}

const samOrtiz = golfer(1, 'Sam Ortiz', '8.4');
const jamieChen = golfer(2, 'Jamie Chen', '14.2');
const robertFictional = golfer(3, 'Robert Fictional');
const saved = [samOrtiz, jamieChen, robertFictional];

describe('reading one pasted line', () => {
  it.each([
    ['Sam Ortiz, 8.4', 'Sam Ortiz', { kind: 'index', value: '8.4' }],
    ['Sam Ortiz 8.4', 'Sam Ortiz', { kind: 'index', value: '8.4' }],
    ['Sam Ortiz\t+1.2', 'Sam Ortiz', { kind: 'index', value: '+1.2' }],
    ['Riley Park NH', 'Riley Park', { kind: 'no-handicap' }],
    ['Riley Park, n/h', 'Riley Park', { kind: 'no-handicap' }],
    ['  3.  Jamie   Chen ', 'Jamie Chen', { kind: 'not-given' }],
    ['- Jamie Chen, 0', 'Jamie Chen', { kind: 'index', value: '0' }],
    ['Ortiz, Sam', 'Ortiz, Sam', { kind: 'not-given' }],
    ['Ortiz, Sam, 8.4', 'Ortiz, Sam', { kind: 'index', value: '8.4' }],
    ['Sam Ortiz,', 'Sam Ortiz', { kind: 'not-given' }],
  ])('reads "%s"', (line, name, index) => {
    expect(readPastedLine(line)).toEqual({ kind: 'read', name, index });
  });

  it('never reads a bad or missing number as scratch', () => {
    expect(readPastedLine('Sam Ortiz, 12.45')).toEqual({ kind: 'unreadable',
      reason: '“12.45” is not a Handicap Index. Use an HI such as 12.4 or +1.2, or NH for no handicap.' });
    expect(readPastedLine('Sam Ortiz 123')).toMatchObject({ kind: 'unreadable' });
    expect(readPastedLine('Sam Ortiz -1.2')).toEqual({ kind: 'unreadable',
      reason: '“-1.2” is not a Handicap Index. Write a plus index as +1.2.' });
  });

  it('needs a name of up to 100 characters', () => {
    expect(readPastedLine('12.4')).toEqual({ kind: 'unreadable', reason: 'No name on this line.' });
    expect(readPastedLine(`${'A'.repeat(101)}, 9`)).toEqual({ kind: 'unreadable',
      reason: 'Use a name of up to 100 characters.' });
  });
});

describe('previewing a pasted list', () => {
  it('matches saved golfers by name in any word order and keeps line numbers', () => {
    const preview = previewPastedGolfers('Sam Ortiz\n\nchen, jamie, 14.2', saved, [jamieChen.id]);
    expect(preview.lines).toEqual([
      { line: 1, text: 'Sam Ortiz', kind: 'matched', player: samOrtiz, alreadyInEvent: false },
      { line: 3, text: 'chen, jamie, 14.2', kind: 'matched', player: jamieChen, alreadyInEvent: true },
    ]);
  });

  it('reads a line that is a saved golfer\'s whole name as that golfer, even when it ends in a number', () => {
    const numbered = golfer(7, 'Fictional Player 2');
    const preview = previewPastedGolfers('Fictional Player 2\nFictional Player 3', [numbered], []);
    expect(preview.lines).toEqual([
      { line: 1, text: 'Fictional Player 2', kind: 'matched', player: numbered, alreadyInEvent: false },
      { line: 2, text: 'Fictional Player 3', kind: 'similar', name: 'Fictional Player', candidates: [numbered],
        golfer: { name: 'Fictional Player', index: '3' } },
    ]);
  });

  it('reads a comma or tab field as the HI before matching a whole saved name', () => {
    const player = golfer(7, 'Fictional Player', '5.0');
    const numbered = golfer(8, 'Fictional Player 2');
    const preview = previewPastedGolfers('Fictional Player, 2\nFictional Player\t2\nFictional Player 2',
      [player, numbered], []);
    expect(preview.lines.map((line) => line.kind === 'matched' ? line.player.displayName : line.kind)).toEqual([
      'Fictional Player', 'problem', 'Fictional Player 2',
    ]);
    expect(preview.lines[1]).toMatchObject({ reason: 'Listed twice: also on line 1.' });
  });

  it('flags a whole name shared by several saved golfers instead of reading its last number as an HI', () => {
    const twins = [golfer(7, 'Fictional Player 2'), golfer(8, 'Fictional Player 2'), golfer(9, 'Fictional Player')];
    const [line] = previewPastedGolfers('Fictional Player 2', twins, []).lines;
    expect(line).toEqual({ line: 1, text: 'Fictional Player 2', kind: 'problem',
      reason: '2 saved golfers are named Fictional Player 2. Add the right one from your golfers.' });
  });

  it('notes a pasted HI that differs from the saved one, without changing it', () => {
    const [line] = previewPastedGolfers('Sam Ortiz, 9.1', saved, []).lines;
    expect(line).toMatchObject({ kind: 'matched', differentIndex: { kind: 'index', value: '9.1' } });
    const [noHandicap] = previewPastedGolfers('Robert Fictional NH', saved, []).lines;
    expect(noHandicap).not.toHaveProperty('differentIndex');
  });

  it('adds new golfers only with an HI or NH', () => {
    const preview = previewPastedGolfers('Casey Brooks, 11.7\nDrew Patel NH\nMorgan Lee', saved, []);
    expect(preview.lines).toEqual([
      { line: 1, text: 'Casey Brooks, 11.7', kind: 'new', golfer: { name: 'Casey Brooks', index: '11.7' } },
      { line: 2, text: 'Drew Patel NH', kind: 'new', golfer: { name: 'Drew Patel', index: null } },
      { line: 3, text: 'Morgan Lee', kind: 'problem',
        reason: 'No saved golfer is named Morgan Lee. Use an HI such as 12.4 or +1.2, or NH for no handicap.' },
    ]);
  });

  it('asks about names close to saved golfers instead of merging them', () => {
    const preview = previewPastedGolfers('Rob Fictional, 20.1\nSam O', saved, []);
    expect(preview.lines).toEqual([
      { line: 1, text: 'Rob Fictional, 20.1', kind: 'similar', name: 'Rob Fictional', candidates: [robertFictional],
        golfer: { name: 'Rob Fictional', index: '20.1' } },
      { line: 2, text: 'Sam O', kind: 'similar', name: 'Sam O', candidates: [samOrtiz] },
    ]);
  });

  it('flags a name listed twice and a name shared by several saved golfers', () => {
    const twins = [...saved, golfer(9, 'Ortiz Sam', '30.0')];
    const preview = previewPastedGolfers('Casey Brooks 5\nBrooks, Casey, 6\nSam Ortiz', twins, []);
    expect(preview.lines.map((line) => line.kind === 'problem' ? line.reason : line.kind)).toEqual([
      'new',
      'Listed twice: also on line 1.',
      '2 saved golfers are named Sam Ortiz. Add the right one from your golfers.',
    ]);
  });

  it(`reads at most ${String(maximumPastedLines)} golfers and counts the rest`, () => {
    const names = Array.from({ length: maximumPastedLines + 3 }, (_, index) => `Golfer Number${String(index)} NH`);
    const preview = previewPastedGolfers(names.join('\n'), [], []);
    expect(preview.lines).toHaveLength(maximumPastedLines);
    expect(preview.linesNotRead).toBe(3);
  });
});

describe('what a confirmed paste adds', () => {
  it('selects matched golfers not yet in the event and creates new ones', () => {
    const preview = previewPastedGolfers('Sam Ortiz\nJamie Chen\nCasey Brooks, 11.7', saved, [jamieChen.id]);
    expect(pasteAdditions(preview, new Map(), [jamieChen.id])).toEqual({
      savedIds: [samOrtiz.id], newGolfers: [{ name: 'Casey Brooks', index: '11.7' }],
    });
  });

  it('does not add a chosen saved golfer who joined the event since', () => {
    const preview = previewPastedGolfers('Sam O', saved, []);
    const [sam] = preview.lines;
    if (!sam) throw new Error('Expected a line');
    const choices = new Map<string, SimilarChoice>([[lineKey(sam), { playerId: samOrtiz.id }]]);
    expect(pasteAdditions(preview, choices, [samOrtiz.id])).toEqual({ savedIds: [], newGolfers: [] });
  });

  it('adds a similar line only by the organizer\'s explicit choice', () => {
    const preview = previewPastedGolfers('Rob Fictional, 20.1\nSam O', saved, []);
    const [rob, sam] = preview.lines;
    if (!rob || !sam) throw new Error('Expected two lines');
    expect(pasteAdditions(preview, new Map(), [])).toEqual({ savedIds: [], newGolfers: [] });
    const choices = new Map<string, SimilarChoice>([
      [lineKey(rob), 'new'],
      [lineKey(sam), { playerId: samOrtiz.id }],
    ]);
    expect(pasteAdditions(preview, choices, [])).toEqual({
      savedIds: [samOrtiz.id], newGolfers: [{ name: 'Rob Fictional', index: '20.1' }],
    });
  });

  it('never creates a similar line that has no HI or NH, and ignores a choice for another golfer', () => {
    const preview = previewPastedGolfers('Sam O', saved, []);
    const [sam] = preview.lines;
    if (!sam) throw new Error('Expected a line');
    expect(pasteAdditions(preview, new Map([[lineKey(sam), 'new']]), [])).toEqual({ savedIds: [], newGolfers: [] });
    const elsewhere = new Map<string, SimilarChoice>([[lineKey(sam), { playerId: jamieChen.id }]]);
    expect(pasteAdditions(preview, elsewhere, [])).toEqual({ savedIds: [], newGolfers: [] });
  });
});
