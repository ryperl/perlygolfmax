import { describe, expect, it } from 'vitest';
import type { RoundGameDefinition } from '../../domain/games';
import type { NassauGameDefinition } from '../../domain/nassau';
import type { GameDraft } from './game-draft';
import { buildGame, dotsDraftProblem, newGameDraft, setGameKind } from './game-draft';

const ids = ['00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022',
  '00000000-0000-4000-8000-000000000023', '00000000-0000-4000-8000-000000000024'];
const wolfId = '00000000-0000-4000-8000-000000000031';

function dots(patch: Partial<GameDraft> = {}): GameDraft {
  return { ...setGameKind(newGameDraft(), 'dots', 4), name: 'Fictional Dots', groupNumber: 1,
    dotsPlayers: ids, dotsPlayerIds: ids, dotsSpecials: [{ kind: 'birdie', units: 1 }], ...patch };
}

describe('dotsDraftProblem', () => {
  it('reports nothing for valid drafts in each mode', () => {
    const valid = [
      dots(),
      dots({ dotsMode: 'fixed', stake: '.50' }),
      dots({ dotsMode: 'linked', linkedGameId: wolfId }),
      dots({ dotsMode: 'rotating', dotsVersion: 3, dotsRotationHoles: 6, dotsOrderMode: 'approach', dotsHighLow: true, stake: '1' }),
      dots({ dotsPlayers: [ids[0] ?? ''], dotsPlayerIds: [ids[0] ?? ''], stake: '0' }),
    ];
    for (const draft of valid) {
      expect(dotsDraftProblem(draft, ids)).toBeNull();
      expect(buildGame(draft, ids)).not.toBeNull();
    }
  });

  it.each<[string, Partial<GameDraft>, string]>([
    ['blank name', { name: '  ' }, 'Enter a game name.'],
    ['long name', { name: 'x'.repeat(257) }, '256 characters or fewer'],
    ['no golfers', { dotsPlayers: [], dotsPlayerIds: [] }, 'Choose a saved playing group.'],
    ['golfer left the round', { dotsPlayerIds: [...ids.slice(0, 3), '00000000-0000-4000-8000-000000000099'] }, 'no longer matches the round'],
    ['partners in a small group', { dotsMode: 'fixed', dotsPlayerIds: ids.slice(0, 3), dotsPlayers: ids.slice(0, 3) }, 'need a saved foursome'],
    ['version 1 rotating', { dotsMode: 'rotating', dotsVersion: 1 }, 'cannot change mode'],
    ['version 3 individual', { dotsMode: 'individual', dotsVersion: 3 }, 'cannot change mode'],
    ['zero units', { dotsSpecials: [{ kind: 'birdie', units: 0 }] }, 'whole number of dots'],
    ['duplicate special', { dotsSpecials: [{ kind: 'birdie', units: 1 }, { kind: 'birdie', units: 2 }] }, 'only once'],
    ['individual Assassin', { dotsSpecials: [{ kind: 'assassin', units: 1 }] }, 'Assassin needs partners'],
    ['standalone legacy Sweep', { dotsMode: 'fixed', dotsSpecials: [{ kind: 'sweep', units: 1 }] }, 'needs a linked Wolf game'],
    ['v2 six-hole High/Low', { dotsMode: 'rotating', dotsVersion: 2, dotsRotationHoles: 6, dotsHighLow: true }, 'only for 3s'],
    ['unlinked', { dotsMode: 'linked' }, 'Choose the Wolf, Nines, Sixes, 3s or Nassau game to link.'],
    ['bad rate', { stake: '1.234' }, 'dollars and cents'],
    ['solo with rate', { dotsPlayers: [ids[0] ?? ''], dotsPlayerIds: [ids[0] ?? ''], stake: '1' }, 'Solo Dots is stats only'],
    ['incomplete fixed teams', { dotsMode: 'fixed', dotsPlayers: [ids[0] ?? '', ids[0] ?? '', ids[2] ?? '', ids[3] ?? ''] }, 'two fixed teams'],
  ])('explains %s, which buildGame rejects', (_label, patch, message) => {
    const draft = dots(patch);
    expect(buildGame(draft, ids)).toBeNull();
    expect(dotsDraftProblem(draft, ids)).toContain(message);
  });

  describe('linked to Nines', () => {
    const trio = ids.slice(0, 3);
    const ninesId = '00000000-0000-4000-8000-000000000041';
    const nines: RoundGameDefinition = { id: ninesId, name: 'Fictional Nines', kind: 'nines', version: 1, basis: 'gross',
      groupNumber: 1, playerIds: trio, stakeMinor: 100 };
    // A group of three linked to its Nines game: each golfer plays alone.
    const linkedTrio = (patch: Partial<GameDraft> = {}) => dots({ dotsMode: 'linked', linkedGameId: ninesId,
      dotsPlayers: trio, dotsPlayerIds: trio, ...patch });

    it('accepts the group of three and builds a linked game without a stake', () => {
      expect(dotsDraftProblem(linkedTrio(), ids, [nines])).toBeNull();
      expect(buildGame(linkedTrio(), ids)).toMatchObject({ mode: 'linked', linkedGameId: ninesId, playerIds: trio });
    });

    it('asks to remove Assassin, because nobody has a partner', () => {
      const draft = linkedTrio({ dotsSpecials: [{ kind: 'assassin', units: 1 }] });
      expect(dotsDraftProblem(draft, ids, [nines])).toContain('Remove Assassin');
    });

    it('asks to use manual Sweep instead of the automatic Wolf Sweep', () => {
      const draft = linkedTrio({ dotsSpecials: [{ kind: 'sweep', units: 1 }] });
      expect(dotsDraftProblem(draft, ids, [nines])).toContain('Use manual Sweep');
      expect(dotsDraftProblem({ ...draft, dotsSweepRule: 'manual-v1' }, ids, [nines])).toBeNull();
    });

    it('still needs a foursome for fixed partners', () => {
      const draft = linkedTrio({ dotsMode: 'fixed' });
      expect(dotsDraftProblem(draft, ids, [nines])).toContain('need a saved foursome');
    });
  });

  describe('linked to a Nassau', () => {
    const pair = ids.slice(0, 2);
    const nassauId = '00000000-0000-4000-8000-000000000051';
    const nassau: NassauGameDefinition = { id: nassauId, name: 'Fictional Nassau', kind: 'nassau', version: 1,
      basis: 'gross', groupNumber: 1, variant: 'singles', automaticPresses: false,
      stakes: { currency: 'USD', frontMinor: 500, backMinor: 500, overallMinor: 500 },
      sides: pair.map((id, index) => ({ id: `fictional-side-${String(index)}`, name: `Side ${String(index)}`,
        playerIds: [id] })) };
    // Singles in a foursome: Dots plays only the two Nassau golfers.
    const linkedPair = (patch: Partial<GameDraft> = {}) => dots({ dotsMode: 'linked', linkedGameId: nassauId,
      dotsPlayers: pair, dotsPlayerIds: pair, nassauDotPrice: { kind: 'half-front' }, ...patch });

    it('accepts the two Nassau golfers and builds the price into the game', () => {
      expect(dotsDraftProblem(linkedPair(), ids, [nassau])).toBeNull();
      expect(buildGame(linkedPair({ nassauDotPrice: { kind: 'set', amount: '.50' } }), ids)).toMatchObject({
        mode: 'linked', linkedGameId: nassauId, playerIds: pair, nassauDotPrice: { kind: 'set', amountMinor: 50 },
      });
    });

    it('asks for a valid price per dot', () => {
      expect(dotsDraftProblem(linkedPair({ nassauDotPrice: undefined }), ids, [nassau]))
        .toBe('Choose the price per dot.');
      const invalid = linkedPair({ nassauDotPrice: { kind: 'set', amount: '1.234' } });
      expect(dotsDraftProblem(invalid, ids, [nassau])).toContain('price per dot as dollars and cents');
      expect(buildGame(invalid, ids)).toBeNull();
    });

    it('asks to link again when the Nassau golfers no longer match', () => {
      const draft = linkedPair({ dotsPlayers: ids.slice(1, 3), dotsPlayerIds: ids.slice(1, 3) });
      expect(dotsDraftProblem(draft, ids, [nassau])).toContain('golfers have changed');
    });

    it('refuses Assassin and automatic Sweep when every golfer plays alone', () => {
      const assassin = linkedPair({ dotsSpecials: [{ kind: 'assassin', units: 1 }] });
      expect(dotsDraftProblem(assassin, ids, [nassau])).toContain('Remove Assassin');
      const sweep = linkedPair({ dotsSpecials: [{ kind: 'sweep', units: 1 }] });
      expect(dotsDraftProblem(sweep, ids, [nassau])).toContain('Sweep can only be manual');
      expect(dotsDraftProblem({ ...sweep, dotsSweepRule: 'manual-v1' }, ids, [nassau])).toBeNull();
    });

    it('says when the linked Nassau is no longer saved', () => {
      expect(dotsDraftProblem(linkedPair(), ids, [])).toContain('linked Nassau is no longer saved');
    });
  });

  it('asks for a playing group when none is chosen', () => {
    const { groupNumber, ...draft } = dots();
    void groupNumber;
    expect(buildGame(draft, ids)).toBeNull();
    expect(dotsDraftProblem(draft, ids)).toBe('Choose a saved playing group.');
  });

  it('ignores other game kinds', () => {
    expect(dotsDraftProblem({ ...newGameDraft(), name: '' }, ids)).toBeNull();
  });
});
