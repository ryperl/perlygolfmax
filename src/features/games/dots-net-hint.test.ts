import { describe, expect, it } from 'vitest';
import type { NinesGameDefinition } from '../../domain/nines';
import type { SixesGameDefinition } from '../../domain/sixes';
import { strokeGameFixture, strokeGameId } from '../../domain/stroke-games.test-support';
import { matchGamesFixture } from '../../domain/match-games.test-support';
import { dotsNetHint } from './dots-net-hint';
import { newGameDraft, setGameKind } from './game-draft';

const playerIds = strokeGameFixture(18, 4).snapshot.players.map((player) => player.playerId);

const nines: NinesGameDefinition = { id: strokeGameId(2100), name: 'Fictional Nines', kind: 'nines', version: 1,
  basis: 'gross', groupNumber: 1, playerIds: playerIds.slice(0, 3), stakeMinor: null };

function sixes(rotationHoles: 3 | 6): SixesGameDefinition {
  return { id: strokeGameId(2200 + rotationHoles), name: 'Fictional rotation', kind: 'sixes', version: 1,
    basis: 'gross', groupNumber: 1, playerIds, rotationHoles, orderMode: 'tee-flip', highLowSweep: true, stakeMinor: null };
}

/** A fresh standalone Dots draft for a foursome. */
function dotsDraft() {
  return setGameKind(newGameDraft(), 'dots', playerIds.length);
}

/** A Dots draft in linked mode pointing at the given game ID. */
function linkedDots(linkedGameId: string) {
  return { ...dotsDraft(), dotsMode: 'linked' as const, linkedGameId };
}

describe('dotsNetHint', () => {
  it('says standalone Dots has no net comparison', () => {
    expect(dotsNetHint(dotsDraft(), [])).toBe('No net ball comparison in standalone Dots.');
  });

  it('names the linked game rather than always saying Wolf', () => {
    const threes = sixes(3);
    const six = sixes(6);
    const games = [nines, threes, six];
    expect(dotsNetHint(linkedDots(threes.id), games)).toContain('explicitly linked 3s game’s saved handicap rule');
    expect(dotsNetHint(linkedDots(six.id), games)).toContain('explicitly linked Sixes game’s saved handicap rule');
    expect(dotsNetHint(linkedDots(nines.id), games)).toContain('explicitly linked Nines game’s saved handicap rule');
  });

  it('says Dots on a Nassau compares nothing net', () => {
    const { nassau } = matchGamesFixture();
    expect(dotsNetHint(linkedDots(nassau.id), [nassau])).toContain('No net ball comparison in Dots on a Nassau');
  });

  it('stays generic until a linked game is chosen', () => {
    const hint = dotsNetHint(linkedDots(''), [nines]);
    expect(hint).toContain('explicitly linked game’s saved handicap rule');
    expect(hint).not.toContain('Wolf');
  });
});
