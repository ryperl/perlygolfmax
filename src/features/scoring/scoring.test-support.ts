import { screen } from '@testing-library/react';
import { vi } from 'vitest';
import type { TestUser } from '../../test/user-event';
import type { ScoresClient } from '../../client/scoring';
import { EventChangedError } from '../../client/events';
import { fictionalChange, fictionalRoundScores, gameResult, scoreResult } from '../../client/scoring.test-support';
import type { GameChange, RoundGameDefinition } from '../../domain/games';
import { sameGameDefinitions } from '../../domain/games';
import type { HoleScore, RoundScores, ScoreChange } from '../../domain/scoring';
import { sameHoleScore, preserveScoreExtras } from '../../domain/scoring';
import { cardFor, savedHole } from './entry-state';

export function memoryScores(initial: RoundScores = fictionalRoundScores) {
  let stored = initial;
  let revision = 0;
  const receipts = new Map<string, ScoreChange>();
  const gameReceipts = new Map<string, GameChange>();
  let gameRevision = 0;
  const client: ScoresClient = {
    load: vi.fn().mockImplementation(() => Promise.resolve(stored)),
    save: vi.fn().mockImplementation((_eventId: string, _roundId: string, playerId: string, holeNumber: number,
      score: HoleScore, etag: string | null, id: string) => {
      const replay = receipts.get(id);
      if (replay) {
        return sameHoleScore(replay.after, preserveScoreExtras(score, replay.after)) && replay.expectedEtag === etag
          ? Promise.resolve({ round: stored, change: replay }) : Promise.reject(new EventChangedError('Request identity changed.'));
      }
      const card = cardFor(stored, playerId);
      if (card.etag !== etag) return Promise.reject(new EventChangedError('Card changed. Refresh and review.'));
      const result = scoreResult({
        ...fictionalChange, eventId: stored.eventId, roundId: stored.roundId,
        playerId, holeNumber, after: preserveScoreExtras(score, savedHole(card, holeNumber)), expectedEtag: etag, id, before: savedHole(card, holeNumber),
      }, stored);
      revision++;
      stored = { ...result.round, cards: result.round.cards.map((item) => item.playerId === playerId
        ? { ...item, etag: `fictional-card-${String(revision)}` } : item) };
      receipts.set(id, result.change);
      return Promise.resolve({ round: stored, change: result.change });
    }),
    history: vi.fn().mockResolvedValue({ changes: [fictionalChange] }),
    saveGames: vi.fn().mockImplementation((_eventId: string, _roundId: string, games: readonly RoundGameDefinition[], etag: string | null, requestId: string) => {
      const replay = gameReceipts.get(requestId);
      if (replay) return replay.expectedEtag === etag && sameGameDefinitions(replay.after, games)
        ? Promise.resolve({ round: stored, change: replay }) : Promise.reject(new EventChangedError('Game request identity changed.'));
      if ((stored.games?.configuration.etag ?? null) !== etag) return Promise.reject(new EventChangedError('Games changed. Refresh and review.'));
      const result = gameResult(games, etag, requestId, stored, `fictional-games-${String(++gameRevision)}`);
      stored = result.round;
      gameReceipts.set(requestId, result.change);
      return Promise.resolve(result);
    }),
  };
  return { client, read: () => stored, replace: (value: RoundScores) => { stored = value; } };
}

export function deferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve(value: T) { if (!resolve) throw new Error('Uninitialized fictional promise'); resolve(value); } };
}

/** Escapes a golfer's name for use inside a regular expression. */
function literal(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ·`);
}

/**
 * Moves hole entry to its specials step (when it is not there yet) and picks the golfer's tab. The golfer's
 * Dots controls then show in place, as they did inside the old per-golfer dialog.
 */
export async function openGolferSpecials(user: TestUser, golferName: string, step = 'specials'): Promise<void> {
  const next = screen.queryByRole('button', { name: `Next: ${step}` });
  if (next) await user.click(next);
  await user.click(screen.getByRole('tab', { name: literal(golferName) }));
}

/** Moves hole entry from the specials step back to everyone's scores. */
export async function backToScores(user: TestUser): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Back to scores' }));
}

/** Moves hole entry to its second step (when it is not there yet), for group choices such as KP. */
export async function openSpecialsStep(user: TestUser, step = 'specials'): Promise<void> {
  const next = screen.queryByRole('button', { name: `Next: ${step}` });
  if (next) await user.click(next);
}
