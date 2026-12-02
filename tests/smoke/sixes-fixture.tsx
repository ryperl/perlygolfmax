import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { RoundGamesPanel } from '../../src/features/games';
import { RoundLeaderboard } from '../../src/features/leaderboard';
import { strokeGameCards, strokeGameFixture, strokeGameId, strokeGamesRound } from '../../src/domain/stroke-games.test-support';
import { calculateGameResults } from '../../src/domain/stableford';
import { calculateInternalSettlements } from '../../src/domain/internal-games';
import { roundGameKinds } from '../../src/domain/games';
import type { RoundGameDefinition } from '../../src/domain/games';
import type { RoundScores, Scorecard } from '../../src/domain/scoring';
import '../../src/app/styles.css';
import '../../src/features/scoring/scoring.css';

const root = document.getElementById('sixes-fixture');
if (!root) throw new Error('Missing fictional Sixes fixture root.');

// Seven golfers: group 1 is the foursome playing 3s, group 2 a threesome that cannot. In group 1,
// golfers 1-4 shoot 3, 5, 4 and 6 on every hole.
const fixture = strokeGameFixture(18, 7);
const foursome = [3, 5, 4, 6].map((strokes) => ({ kind: 'strokes' as const, strokes }));
const threesome = Array.from({ length: 3 }, () => ({ kind: 'strokes' as const, strokes: 4 }));
let cards: readonly Scorecard[] = fixture.cards;
for (const hole of fixture.snapshot.teeProfile.holes) cards = strokeGameCards(cards, hole.number, [...foursome, ...threesome]);

/**
 * Stands in for score entry: the group already chose golfers 1-4 as P1-P4 on hole 1, so each newly saved
 * Sixes game gets that order receipt on the group-first golfer's card. A saved receipt is never replaced.
 */
function withOrders(round: RoundScores, games: readonly RoundGameDefinition[]): readonly Scorecard[] {
  const group = round.groups.find((entry) => entry.number === 1);
  const anchor = group?.playerIds[0];
  const saved = round.cards.find((card) => card.playerId === anchor)?.holes.find((hole) => hole.number === 1)?.score.sixes ?? [];
  const receipts = games.flatMap((game) => {
    if (game.kind !== 'sixes') return [];
    const existing = saved.find((record) => record.gameId === game.id);
    return [existing ?? { number: 1, gameId: game.id, gameEtag: 'fictional-games-v2', order: { playerIds: game.playerIds } }];
  });
  return round.cards.map((card) => card.playerId !== anchor ? card : { ...card, holes: card.holes.map((hole) =>
    hole.number === 1 ? { ...hole, score: { ...hole.score, sixes: receipts } } : hole) });
}

function withGames(round: RoundScores, games: readonly RoundGameDefinition[], etag: string): RoundScores {
  // Saving a game here stands in for a round whose holes are already scored, so setup locks.
  const scored = { ...round, cards: withOrders(round, games), setupLocked: games.length > 0 };
  const next: RoundScores = { ...scored, games: {
    configuration: { eventId: round.eventId, roundId: round.roundId, etag, games },
    results: calculateGameResults(games, fixture.snapshot, scored.cards),
  } };
  return { ...next, internalSettlements: calculateInternalSettlements(games, next.games?.results ?? [], next) };
}

const base = strokeGamesRound({ ...fixture, cards });
// Setup is still open (no lock), and this app version understands every game kind, including Sixes.
const initial = withGames({ ...base, setupLocked: false, supportedGameKinds: roundGameKinds, gameHandicapRules: 1,
  scoredGameSettings: true, scoredSixesOrder: true }, [], 'fictional-games-v1');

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
    <RoundLeaderboard round={round} busy={false} onManageGames={() => undefined} />
  </section></main></div>;
}

createRoot(root).render(<Fixture />);
