import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { RoundGamesPanel } from '../../src/features/games';
import { strokeGameCards, strokeGameFixture, strokeGameId, strokeGamesRound } from '../../src/domain/stroke-games.test-support';
import { calculateGameResults } from '../../src/domain/stableford';
import { calculateInternalSettlements } from '../../src/domain/internal-games';
import { roundGameKinds } from '../../src/domain/games';
import type { RoundGameDefinition } from '../../src/domain/games';
import type { ChurchieGameDefinitionV3 } from '../../src/domain/churchie';
import { defaultChurchieSpecialSelections } from '../../src/domain/churchie';
import type { RoundScores, Scorecard } from '../../src/domain/scoring';
import '../../src/app/styles.css';
import '../../src/features/scoring/scoring.css';

const root = document.getElementById('rotation-order-fixture');
if (!root) throw new Error('Missing fictional rotation order fixture root.');

// One scored foursome with an approach-order Churchie game. The group chose golfers 4-3-2-1 as P1-P4 on hole 1,
// and everyone shot 4 on the first three holes.
const fixture = strokeGameFixture(18, 4);
const golfers = fixture.cards.map((card) => card.playerId);
const chosen = [...golfers].reverse();
const churchie: ChurchieGameDefinitionV3 = { id: strokeGameId(990), name: 'Churchie', kind: 'churchy', version: 3, basis: 'net',
  groupNumber: 1, playerIds: golfers, currency: 'USD', amountPerDotMinor: 50, orderMode: 'approach',
  specials: defaultChurchieSpecialSelections };
let cards: readonly Scorecard[] = fixture.cards;
for (const number of [1, 2, 3]) cards = strokeGameCards(cards, number, golfers.map(() => ({ kind: 'strokes' as const, strokes: 4 })));
cards = cards.map((card) => card.playerId !== golfers[0] ? card : { ...card, holes: card.holes.map((hole) => hole.number !== 1 ? hole
  : { ...hole, score: { ...hole.score, churchy: { version: 3 as const, gameId: churchie.id, gameEtag: 'fictional-games-v1', number: 1,
    players: [], contests: [], rotation: { playerIds: chosen } } } }) });

function withGames(round: RoundScores, games: readonly RoundGameDefinition[], etag: string): RoundScores {
  const next: RoundScores = { ...round, games: {
    configuration: { eventId: round.eventId, roundId: round.roundId, etag, games },
    results: calculateGameResults(games, fixture.snapshot, round.cards),
  } };
  return { ...next, internalSettlements: calculateInternalSettlements(games, next.games?.results ?? [], next) };
}

const base = strokeGamesRound({ ...fixture, cards });
// Scoring has started, and this API lets the Churchie order change after scoring.
const initial = withGames({ ...base, setupLocked: true, supportedGameKinds: roundGameKinds, gameHandicapRules: 1,
  churchyEnabled: true, churchyRulesVersions: [1, 2, 3], internalGamesSupported: true, gameCalculationsVersion: 2,
  scoredGameSettings: true, scoredRotationOrder: true }, [churchie], 'fictional-games-v1');

/** The saved Churchie game's order history, so the test can see what the save sent. */
function earlierOrders(round: RoundScores): readonly (readonly string[])[] {
  const game = round.games?.configuration.games[0];
  return game?.kind === 'churchy' && game.version === 3 ? game.earlierOrders ?? [] : [];
}

export function Fixture() {
  const [round, setRound] = useState<RoundScores>(initial);
  return <div className="app"><main><section className="owner-scores">
    <RoundGamesPanel round={round} busy={false} onDirtyChange={() => undefined} onRefresh={() => Promise.resolve(round)}
      onSave={(games, expectedEtag, requestId) => {
        const next = withGames(round, games, 'fictional-games-v2');
        setRound(next);
        return Promise.resolve({ round: next, change: {
          id: requestId, eventId: round.eventId, roundId: round.roundId, expectedEtag,
          before: round.games?.configuration.games ?? [], after: games, recordedAt: '2026-01-01T00:00:00Z',
          recordedBy: { tenantId: strokeGameId(501), objectId: strokeGameId(502) },
        } });
      }} />
    <output data-testid="churchie-order">{JSON.stringify(round.games?.results[0]?.churchy?.order?.playerIds ?? [])}</output>
    <output data-testid="churchie-history">{JSON.stringify(earlierOrders(round))}</output>
  </section></main></div>;
}

createRoot(root).render(<Fixture />);
