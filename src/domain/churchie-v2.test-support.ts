import type { ChurchieGameDefinitionV2, ChurchieSpecialsV2 } from './churchie.js';
import { churchieFixture } from './churchie.test-support.js';

export function churchieV2Fixture(count: 9 | 18 = 9) {
  const fixture = churchieFixture(count);
  const game: ChurchieGameDefinitionV2 = { ...fixture.game, version: 2,
    enabledSpecials: ['paree', 'murphy', 'sandy', 'pully', 'birdie', 'eagle', 'sticky', 'sweep'] };
  const extras: ChurchieSpecialsV2 = { version: 2, gameId: game.id, gameEtag: fixture.extras.gameEtag,
    paree: false, murphy: false, murphyPresses: 0, sandyCount: 0, pully: false, sticky: false, otherDots: 0 };
  return { ...fixture, game, extras };
}
