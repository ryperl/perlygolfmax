import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { RoundGameHoleControls, RoundGamesPanel } from '../../src/features/games';
import { nassauLinkedRound } from '../../src/domain/nassau-dots.test-support';
import { calculateGameResults } from '../../src/domain/stableford';
import { calculateInternalSettlements } from '../../src/domain/internal-games';
import type { DotsHoleRecord } from '../../src/domain/dots';
import type { RoundGameDefinition } from '../../src/domain/games';
import type { HoleScore, RoundScores, Scorecard } from '../../src/domain/scoring';
import { strokeGameId } from '../../src/domain/stroke-games.test-support';
import '../../src/app/styles.css';
import '../../src/features/scoring/scoring.css';

const root = document.getElementById('nassau-linked-dots-fixture');
if (!root) throw new Error('Missing fictional Nassau + Dots fixture root.');

// A fictional foursome playing a 2 vs 2 best-ball Nassau with a $5 Front; everyone shoots par.
// Dots is not linked yet: the test sets it up through the form.
const { f, c, round: initial } = nassauLinkedRound({ variant: 'two-v-two-best-ball', linked: false });
const scoredHole = 2;

/** Puts the saved Dots records for a hole on the group's first card, as score entry does. */
function withDotsRecords(cards: readonly Scorecard[], holeNumber: number, records: readonly DotsHoleRecord[]) {
  const firstId = cards[0]?.playerId;
  return cards.map((card) => card.playerId !== firstId ? card : { ...card, holes: card.holes.map((hole) =>
    hole.number !== holeNumber ? hole : { ...hole, score: { ...hole.score, dots: records } as HoleScore }) });
}

function recalculated(round: RoundScores, cards: readonly Scorecard[], games: readonly RoundGameDefinition[],
  etag: string): RoundScores {
  const next: RoundScores = { ...round, cards, games: {
    configuration: { eventId: round.eventId, roundId: round.roundId, etag, games },
    results: calculateGameResults(games, f.snapshot, cards),
  } };
  return { ...next, internalSettlements: calculateInternalSettlements(games, next.games?.results ?? [], next) };
}

export function Fixture() {
  const [round, setRound] = useState<RoundScores>(initial);
  const [draft, setDraft] = useState<readonly DotsHoleRecord[]>([]);
  const saved = round.cards[0]?.holes.find((hole) => hole.number === scoredHole)?.score ?? { kind: 'unplayed' as const };
  const games = round.games?.configuration.games ?? [];
  const etag = round.games?.configuration.etag ?? '';
  return <div className="app"><main><section className="owner-scores">
    <RoundGamesPanel round={round} busy={false} onDirtyChange={() => undefined} onRefresh={() => Promise.resolve(round)}
      onSave={(next, expectedEtag, requestId) => {
        const saved = recalculated(round, round.cards, next, 'fictional-games-v2');
        setRound(saved);
        return Promise.resolve({ round: saved, change: {
          id: requestId, eventId: round.eventId, roundId: round.roundId, expectedEtag,
          before: games, after: next, recordedAt: '2026-01-01T00:00:00Z',
          recordedBy: { tenantId: strokeGameId(501), objectId: strokeGameId(502) },
        } });
      }} />
    <section aria-label={`Hole ${String(scoredHole)} score entry`}>
      <h2>Hole {scoredHole}</h2>
      <RoundGameHoleControls round={round} groupNumber={1} holeNumber={scoredHole} playerId={c} saved={saved}
        playerScore={{ kind: 'strokes', strokes: 4 }} draft={{ dots: draft }} disabled={false}
        onNassauChange={() => undefined} onWolfChange={() => undefined} onSpecialDotsChange={setDraft} />
      <button type="button" disabled={draft.length === 0} onClick={() => {
        const records = draft.map((record) => ({ ...record, gameEtag: etag }));
        setRound(recalculated(round, withDotsRecords(round.cards, scoredHole, records), games, etag));
        setDraft([]);
      }}>Save hole</button>
    </section>
  </section></main></div>;
}

createRoot(root).render(<Fixture />);
