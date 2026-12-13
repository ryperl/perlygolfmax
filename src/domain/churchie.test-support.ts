import type { ChurchieGameDefinition, ChurchieSpecials } from './churchie.js';
import { defaultChurchieSpecialSelections } from './churchie.js';
import type { RoundScores, Scorecard } from './scoring.js';
import { strokeGameFixture, strokeGameId, strokeGamesRound } from './stroke-games.test-support.js';
import { calculateGameResults } from './stableford.js';

export function churchieFixture(count: 9 | 18 = 18) {
  const base = strokeGameFixture(count, 8);
  const game: ChurchieGameDefinition = { id: strokeGameId(702), name: 'Churchie', kind: 'churchy',
    version: 3, basis: 'net', groupNumber: 1, playerIds: base.cards.slice(0, 4).map((card) => card.playerId),
    amountPerDotMinor: 100, currency: 'USD', orderMode: 'tee', specials: defaultChurchieSpecialSelections };
  const extras: ChurchieSpecials = { version: 3, gameId: game.id, gameEtag: 'fictional-games-v3', number: 1,
    players: [], contests: [] };
  function round(cards: readonly Scorecard[] = base.cards, enabled: boolean | undefined = true): RoundScores {
    const original = strokeGamesRound(base);
    const games = [game, base.skins];
    return { ...original, churchyEnabled: enabled, teeStrokeAllocation: true, cards,
      games: { configuration: { ...original.games?.configuration, eventId: original.eventId, roundId: original.roundId,
        etag: extras.gameEtag, games }, results: calculateGameResults(games, base.snapshot, cards) } };
  }
  return { ...base, game, extras, round };
}
