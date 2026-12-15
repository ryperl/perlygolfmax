import { describe, expect, it } from 'vitest';
import { calculateDots, dotsSpecialSavedName } from './dots.js';
import type { DotsContest, DotsGameDefinition, DotsSpecialKind } from './dots.js';
import type { DotAward, DotRoundInput } from './dot-context.js';
import { assassinLabelForContest, churchieSpecialLabel, dotsAwardLabel, dotsSpecialLabel, isLongDriveAssassin, longDriveAssassinLabel }
  from './dot-award-labels.js';

const ids = ['A', 'B', 'C', 'D'];

/** Fictional fixed-partner Dots (A+B vs C+D) on one hole where every golfer makes par. */
function oneHoleFixture(par: number, kinds: readonly DotsSpecialKind[]) {
  const layout = [{ number: 1, par, sourceId: 1, allocation: 1, length: 300 }];
  const game: DotsGameDefinition = { id: 'dots-A', name: 'Dots A', kind: 'dots', version: 1, groupNumber: 1,
    playerIds: ids, mode: 'fixed', partnerIds: ids, stakeMinor: null,
    specials: kinds.map((kind) => ({ kind, units: 1 })) };
  const round: DotRoundInput = { layout, groups: [{ number: 1, playerIds: ids }],
    cards: ids.map((playerId) => ({ playerId, displayName: playerId, etag: null, updatedAt: null,
      holes: [{ number: 1, score: { kind: 'strokes', strokes: par } }] })) };
  return { game, round };
}

/** The Assassin award calculated when partners A and B finish first and second in one category contest. */
function assassinFrom(kind: DotsContest['kind']): DotAward {
  const par = kind === 'kp' ? 3 : 5;
  const { game, round } = oneHoleFixture(par, [kind, 'assassin']);
  const contest: DotsContest = { kind, status: 'awarded', winnerId: 'A', secondId: 'B' };
  const records = [{ number: 1, gameId: game.id, gameEtag: 'revision-A', players: [], contests: [contest] }];
  const award = calculateDots(game, round, records).awards.find((entry) => entry.kind === 'assassin');
  if (!award) throw new Error(`Missing fictional ${kind} Assassin`);
  return award;
}

describe('Long Drive Assassin display name', () => {
  it('names a calculated Long Drive Assassin for its contest with its dots unchanged', () => {
    const award = assassinFrom('long-drive');
    expect(isLongDriveAssassin(award)).toBe(true);
    expect(dotsAwardLabel(award)).toBe(longDriveAssassinLabel);
    expect(longDriveAssassinLabel).toBe('Long Drive Assassin');
    expect(award).toMatchObject({ kind: 'assassin', dots: 1, recipientIds: ['A', 'B'] });
  });

  it.each(['kp', 'blue-plate'] as const)('keeps the Assassin name for one won on %s', (kind) => {
    const award = assassinFrom(kind);
    expect(isLongDriveAssassin(award)).toBe(false);
    expect(dotsAwardLabel(award)).toBe('Assassin');
  });

  it('never renames the Long Drive category award itself or unknown kinds', () => {
    const { game, round } = oneHoleFixture(5, ['long-drive', 'assassin']);
    const contest: DotsContest = { kind: 'long-drive', status: 'awarded', winnerId: 'A', secondId: 'B' };
    const records = [{ number: 1, gameId: game.id, gameEtag: 'revision-A', players: [], contests: [contest] }];
    const drive = calculateDots(game, round, records).awards.find((entry) => entry.kind === 'long-drive');
    if (!drive) throw new Error('Missing fictional Long Drive award');
    expect(dotsAwardLabel(drive)).toBe('Long Drive');
    expect(dotsAwardLabel({ kind: 'high-low-sweep', id: 'fictional:1:long-drive' })).toBe('high-low-sweep');
  });

  it('names the Assassin choice on the entry screen by its contest', () => {
    expect(assassinLabelForContest('long-drive')).toBe('Long Drive Assassin');
    expect(assassinLabelForContest('kp')).toBe('Assassin');
    expect(assassinLabelForContest('blue-plate')).toBe('Assassin');
  });

  it('shows renamed specials under their new names while saved results keep the original spelling', () => {
    expect(dotsSpecialLabel('pully')).toBe('Poley');
    expect(dotsSpecialLabel('pully-murphy')).toBe('Poley Murphy');
    expect(dotsSpecialSavedName('pully')).toBe('Pully');
    expect(dotsSpecialSavedName('pully-murphy')).toBe('Pully Murphy');
    expect(dotsSpecialSavedName('sandy')).toBe('Sandy');
    expect(dotsSpecialLabel('birdy-string')).toBe('Birdie String');
    expect(dotsSpecialSavedName('birdy-string')).toBe('BirdyString');
    expect(dotsSpecialLabel('super-dime')).toBe('Super Dime');
    expect(dotsSpecialSavedName('super-dime')).toBe('SuperDime');
  });

  it('renames only saved Churchie specials with a new on-screen name and leaves every other saved name alone', () => {
    expect(churchieSpecialLabel('Pully')).toBe('Poley');
    expect(churchieSpecialLabel('Pully Murphy')).toBe('Poley Murphy');
    expect(churchieSpecialLabel('SuperDime')).toBe('Super Dime');
    expect(churchieSpecialLabel('BirdyString')).toBe('Birdie String');
    expect(churchieSpecialLabel('Sandy')).toBe('Sandy');
    expect(churchieSpecialLabel('Sticky')).toBe('Sticky');
    expect(churchieSpecialLabel('Poley')).toBe('Poley');
  });

  it('keeps the saved call reason spelling so recounted results still match older saved ones', () => {
    const { game, round } = oneHoleFixture(4, ['pully-murphy']);
    const call = { id: 'call-A', kind: 'pully-murphy' as const, result: 'success' as const };
    const records = [{ number: 1, gameId: game.id, gameEtag: 'revision-A',
      players: [{ playerId: 'A', counts: {}, calls: [call] }], contests: [] }];
    const award = calculateDots(game, round, records).awards.find((entry) => entry.kind === 'pully-murphy');
    expect(award?.reason).toBe('Pully Murphy call: success.');
    if (!award) throw new Error('Missing fictional Pully Murphy award');
    expect(dotsAwardLabel(award)).toBe('Poley Murphy');
  });
});
