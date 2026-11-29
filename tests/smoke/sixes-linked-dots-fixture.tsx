import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { RoundGamesPanel } from '../../src/features/games';
import { RoundLeaderboard } from '../../src/features/leaderboard';
import { strokeGameCards, strokeGameFixture, strokeGameId, strokeGamesRound } from '../../src/domain/stroke-games.test-support';
import { calculateGameResults } from '../../src/domain/stableford';
import { calculateInternalSettlements } from '../../src/domain/internal-games';
import { roundGameKinds } from '../../src/domain/games';
import type { RoundGameDefinition } from '../../src/domain/games';
import type { SixesGameDefinition } from '../../src/domain/sixes';
import type { HoleScore, RoundScores, Scorecard } from '../../src/domain/scoring';
import '../../src/app/styles.css';
import '../../src/features/scoring/scoring.css';

const root = document.getElementById('sixes-linked-dots-fixture');
if (!root) throw new Error('Missing fictional 3s + Dots fixture root.');

// One foursome on every hole: golfer 1 shoots 3s, golfers 2 and 3 shoot 4s, golfer 4 shoots 5s.
const fixture = strokeGameFixture(18, 4);
let scoredCards: readonly Scorecard[] = fixture.cards;
for (const hole of fixture.snapshot.teeProfile.holes) {
  scoredCards = strokeGameCards(scoredCards, hole.number, [3, 4, 4, 5].map((strokes) => ({ kind: 'strokes' as const, strokes })));
}
const [golfer1 = '', golfer2 = '', golfer3 = '', golfer4 = ''] = fixture.cards.map((card) => card.playerId);

// The 3s game is already saved at $0.50 a point (no Sweep); the test links a new Dots game to it.
const threes: SixesGameDefinition = { id: strokeGameId(1700), name: '3s', kind: 'sixes', version: 1, basis: 'gross',
  groupNumber: 1, playerIds: [golfer1, golfer2, golfer3, golfer4], rotationHoles: 3, orderMode: 'tee-flip',
  highLowSweep: false, stakeMinor: 50 };

/**
 * The tee flip order 1, 2, 3, 4 is saved on hole 1, and golfer 2 made one Sandy there (partnered with
 * golfer 1), both recorded on the group's first card as score entry does. The Dots game gets its ID
 * when the form saves it, so the declaration is attached to whichever linked Dots game exists.
 */
function withOrderAndSandy(cards: readonly Scorecard[], games: readonly RoundGameDefinition[]): readonly Scorecard[] {
  const dots = games.find((game) => game.kind === 'dots');
  const order = { number: 1, gameId: threes.id, gameEtag: 'fictional-games-v1',
    order: { playerIds: [golfer1, golfer2, golfer3, golfer4] } };
  const sandy = dots ? [{ number: 1, gameId: dots.id, gameEtag: 'fictional-games-v2',
    players: [{ playerId: golfer2, counts: { sandy: 1 }, calls: [] }], contests: [] }] : undefined;
  return cards.map((card) => card.playerId !== golfer1 ? card : { ...card, holes: card.holes.map((hole) =>
    hole.number !== 1 ? hole : { ...hole, score: { ...hole.score, sixes: [order], ...(sandy ? { dots: sandy } : {}) } as HoleScore }) });
}

function withGames(round: RoundScores, games: readonly RoundGameDefinition[], etag: string): RoundScores {
  const cards = withOrderAndSandy(scoredCards, games);
  const next: RoundScores = { ...round, cards, games: {
    configuration: { eventId: round.eventId, roundId: round.roundId, etag, games },
    results: calculateGameResults(games, fixture.snapshot, cards),
  } };
  return { ...next, internalSettlements: calculateInternalSettlements(games, next.games?.results ?? [], next) };
}

const base = strokeGamesRound({ ...fixture, cards: scoredCards });
// Setup is still open, and this app version can link Dots to Sixes and 3s.
const initial = withGames({ ...base, setupLocked: false, supportedGameKinds: roundGameKinds, gameHandicapRules: 1,
  sixesLinkedDots: true, dotsManualSweep: true }, [threes], 'fictional-games-v1');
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
