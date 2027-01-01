import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DotsGameDefinition } from '../../domain/dots';
import { calculateInternalSettlements } from '../../domain/internal-games';
import { matchGamesFixture } from '../../domain/match-games.test-support';
import { ninesLinkedRound } from '../../domain/nines-linked.test-support';
import type { RoundScores } from '../../domain/scoring';
import { calculateGameResults } from '../../domain/stableford';
import { sixesLinkedRound } from '../../domain/sixes-linked.test-support';
import type { WolfGameDefinition } from '../../domain/wolf';
import { setupUser } from '../../test/user-event';
import { dotHoleBreakdown } from './dot-hole-breakdown';
import { combinedScorecardGames, scorecardGame } from './scorecard-presentation';
import { SavedScorecards } from './SavedScorecards';

/**
 * Golfer A is Wolf on hole 1 with B as partner. They win High and Low (1 dot each to both), and A's two Sandies
 * are shared with B. Hole 2 has scores and no Wolf declaration, so its base dots are still pending.
 */
function wolfAndDots() {
  const f = matchGamesFixture();
  const [a = '', b = ''] = f.ids;
  const wolf: WolfGameDefinition = { ...f.wolf, version: 2, stakeMinor: 100 };
  const dots: DotsGameDefinition = { id: f.nassau.id, name: 'Fictional Dots', kind: 'dots', version: 1, mode: 'linked',
    linkedGameId: wolf.id, groupNumber: 1, playerIds: f.ids, specials: [{ kind: 'sandy', units: 1 }] };
  const gameEtag = 'fictional-game-revision';
  const cards = f.cards.map((card, index) => ({ ...card, holes: card.holes.map((hole) => ({ ...hole,
    score: { kind: 'strokes' as const, strokes: index < 2 ? 3 : 4, ...(card.playerId === a && hole.number === 1 ? {
      wolf: [{ number: 1, choice: { gameId: wolf.id, gameEtag, mode: 'partner' as const, partnerId: b } }],
      dots: [{ number: 1, gameId: dots.id, gameEtag, contests: [],
        players: [{ playerId: a, counts: { sandy: 2 }, calls: [] }] }],
    } : {}) },
  })) }));
  const games = [wolf, dots];
  const base = f.round(cards, games);
  const round: RoundScores = { ...base,
    internalSettlements: calculateInternalSettlements(games, base.games?.results ?? [], base) };
  return { f, a, b, wolf, dots, round };
}

/** Nines has scored hole 1, a par 3, but its closest-to-the-pin decision is missing, so Dots has no total yet. */
function ninesWithUndecidedKp() {
  const { f, a, nines, dots } = ninesLinkedRound();
  const withKp: DotsGameDefinition = { ...dots, specials: [{ kind: 'kp', units: 1 }] };
  const games = [nines, withKp];
  const cards = f.cards.map((card) => ({ ...card, holes: card.holes.map((hole) =>
    hole.number === 1 ? hole : { ...hole, score: { kind: 'unplayed' as const } }) }));
  const layout = f.snapshot.teeProfile.holes.map((hole) => hole.number === 1 ? { ...hole, par: 3 } : hole);
  const snapshot = { ...f.snapshot, teeProfile: { ...f.snapshot.teeProfile, holes: layout } };
  const base = f.round(cards, games);
  if (!base.games) throw new Error('Missing fictional games');
  const results = calculateGameResults(games, snapshot, cards);
  const scored: RoundScores = { ...base, layout, ninesLinkedDots: true, games: { ...base.games, results } };
  const round: RoundScores = { ...scored, internalSettlements: calculateInternalSettlements(games, results, scored) };
  return { round, a, nines };
}

function combinedPlayer(round: RoundScores, playerId: string) {
  return scorecardGame(round)?.result?.players.find((player) => player.playerId === playerId);
}

function renderCards(round: RoundScores) {
  render(<SavedScorecards round={round} groupNumber={1} busy={false} onGroupChange={vi.fn()} onEnterScores={vi.fn()} />);
}

describe('a scorecard for a game with linked Dots', () => {
  it('opens on the combined Wolf and Dots total, and still offers each game alone', async () => {
    const { f, round, b, wolf, dots } = wolfAndDots();
    const user = setupUser();
    renderCards(round);
    const choice = screen.getByRole('combobox', { name: 'Game' });
    expect(choice).toHaveValue(`combined:${wolf.id}:${dots.id}`);
    expect(choice).toHaveDisplayValue('Combined · Fictional Wolf + Fictional Dots');
    const partner = f.cards.find((card) => card.playerId === b)?.displayName ?? '';
    const holeOne = () => screen.getByRole('button', { name: new RegExp(`^${partner}, hole 1 dots`) });
    expect(holeOne()).toHaveTextContent('4');
    await user.selectOptions(choice, wolf.id);
    expect(holeOne()).toHaveTextContent('2');
    await user.selectOptions(choice, dots.id);
    expect(holeOne()).toHaveTextContent('2');
  });

  it('explains a combined hole by its base dots and specials', () => {
    const { round, b } = wolfAndDots();
    const game = scorecardGame(round);
    if (!game) throw new Error('Missing fictional combined game');
    expect(dotHoleBreakdown(game, b, 1, round.cards)).toMatchObject({ status: 'complete', base: 2, specials: 2, total: 4,
      context: 'Fictional Wolf + Fictional Dots' });
  });

  it('keeps a hole pending, not partly counted, while one of the games still waits on it', () => {
    const { round, b } = wolfAndDots();
    const player = combinedPlayer(round, b);
    expect(player?.holes.find((hole) => hole.number === 2)?.points).toBeNull();
    expect(player?.status).toBe('in-progress');
  });

  it('leaves the total unknown, not partly counted, while Dots still waits for a decision', () => {
    const { round, a, nines } = ninesWithUndecidedKp();
    const ninesAlone = scorecardGame(round, nines.id)?.result?.players.find((player) => player.playerId === a);
    expect(ninesAlone?.totalPoints).not.toBeNull();
    expect(combinedPlayer(round, a)).toMatchObject({ frontPoints: null, backPoints: null, totalPoints: null });
  });

  it('shows the same totals as the combined Board and settlement', () => {
    for (const { round } of [ninesWithUndecidedKp(), wolfAndDots(), ninesLinkedRound(), sixesLinkedRound(), sixesLinkedRound({ rotationHoles: 3 })]) {
      const settled = round.internalSettlements?.[0]?.players ?? [];
      expect(settled.length).toBeGreaterThan(0);
      for (const player of settled) expect(combinedPlayer(round, player.playerId)?.totalPoints).toBe(player.totalDots);
    }
  });

  it.each([
    ['Nines', ninesLinkedRound()],
    ['3s', sixesLinkedRound({ rotationHoles: 3 })],
  ] as const)('counts %s points and Dots together, with a breakdown that matches every cell', (name, { round, a }) => {
    const game = scorecardGame(round);
    if (!game) throw new Error('Missing fictional combined game');
    expect(game.combined?.unit).toBe('points');
    for (const hole of combinedPlayer(round, a)?.holes ?? []) {
      expect(dotHoleBreakdown(game, a, hole.number, round.cards).total).toBe(hole.points);
    }
    expect(dotHoleBreakdown(game, a, 1, round.cards).entries.map((entry) => entry.label)).toContain(`${name} points`);
  });

  it('carries the combined choice to one golfer\'s card', async () => {
    const { f, round, b } = wolfAndDots();
    renderCards(round);
    await setupUser().selectOptions(screen.getByRole('combobox', { name: 'Scorecard' }), b);
    const partner = f.cards.find((card) => card.playerId === b)?.displayName ?? '';
    const card = screen.getByRole('region', { name: `${partner} full scorecard` });
    expect(within(card).getByText('Fictional Wolf + Fictional Dots · Combined')).toBeVisible();
    expect(within(card).getByRole('button', { name: new RegExp(`hole 1 dots: 4`) })).toBeVisible();
  });

  it('never combines legacy Wolf, whose balance is not earned dots', () => {
    const { round, wolf, dots } = wolfAndDots();
    if (!round.games) throw new Error('Missing fictional games');
    const { stakeMinor: _stake, ...rest } = wolf;
    void _stake;
    const legacy: WolfGameDefinition = { ...rest, version: 1 };
    const changed = { ...round, games: { ...round.games,
      configuration: { ...round.games.configuration, games: [legacy, dots] } } };
    expect(combinedScorecardGames(changed)).toEqual([]);
    expect(scorecardGame(changed)?.definition.id).toBe(wolf.id);
  });
});
