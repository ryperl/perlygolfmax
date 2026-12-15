import { useCallback, useEffect, useRef, useState } from 'react';
import type { DotPresetStore } from '../../client/dot-presets';
import type { GameTemplateLibrary } from '../games';
import { SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import type { ScoresClient } from '../../client/scoring';
import type { RoundGameDefinition } from '../../domain/games';
import type { GameWriteResult, RoundScores } from '../../domain/scoring';
import { RoundGamesPanel } from '../games';
import { LoadingGolfer } from '../loading';

/** Why the Games step cannot show a round's games yet, or null when it can. */
export type SetupGamesBlock = 'unavailable' | 'not-saved' | null;

interface LoadedRound {
  readonly key: string;
  readonly attempt: number;
  readonly round?: RoundScores;
  readonly error?: string;
}

export interface SetupGamesStepProps {
  readonly eventId: string;
  readonly roundId: string;
  /** Changes whenever the round's saved golfers, groups or tees change, so the saved games are read again. */
  readonly savedKey: string;
  readonly block: SetupGamesBlock;
  /** The setup draft has changes that are not saved; games use the saved golfers and groups. */
  readonly setupChanged: boolean;
  /** Only the shown round reads its games, so hidden rounds cost no requests. */
  readonly active: boolean;
  readonly busy: boolean;
  readonly scores?: ScoresClient | undefined;
  readonly presetStore?: DotPresetStore | undefined;
  readonly templateLibrary?: GameTemplateLibrary | undefined;
  /** Runs after an acknowledged game save: the save also changes the event's revision. */
  readonly onGamesSaved: () => void;
  readonly onDenied: (failure: Error, expired: boolean) => void;
  /** An open game editor: a setup save or refresh would read the round again and drop it, so setup waits. */
  readonly onDirtyChange: (dirty: boolean) => void;
}

function failureMessage(failure: unknown): string {
  if (failure instanceof Error) return failure.message;
  return 'Games could not load. Your setup draft is kept.';
}

/** A signed-out or removed organizer leaves setup entirely, as other setup reads do. */
function deniedFailure(failure: unknown): { readonly failure: Error; readonly expired: boolean } | null {
  if (failure instanceof SessionExpiredError) return { failure, expired: true };
  if (failure instanceof PrivateRequestError && [401, 403, 404].includes(failure.status)) {
    return { failure, expired: failure.status === 401 };
  }
  return null;
}

/**
 * One round's games on the event setup Games step. It reuses the scoring page's game settings and game saves; the
 * games are saved per round, apart from the setup draft, and a round needs none.
 */
export function SetupGamesStep(props: SetupGamesStepProps) {
  const { eventId, roundId, savedKey, block, active, scores, onDenied, onDirtyChange } = props;
  const [loaded, setLoaded] = useState<LoadedRound>();
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const fresh = loaded?.key === savedKey && loaded.attempt === attempt ? loaded : undefined;
  // A reread would unmount an open game editor and its draft, so it waits until that game is saved or cancelled.
  const keptForEditor = editing && loaded?.round ? loaded : undefined;
  const current = fresh ?? keptForEditor;
  const reportDirty = useCallback((dirty: boolean) => {
    setEditing(dirty);
    onDirtyChange(dirty);
  }, [onDirtyChange]);
  const needsRead = active && block === null && scores !== undefined && current === undefined;

  useEffect(() => {
    if (!needsRead) return;
    const controller = new AbortController();
    void scores.load(eventId, roundId, controller.signal).then((round) => {
      if (controller.signal.aborted) return;
      setLoaded({ key: savedKey, attempt, round });
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      const denied = deniedFailure(failure);
      if (denied) onDenied(denied.failure, denied.expired);
      setLoaded({ key: savedKey, attempt, error: failureMessage(failure) });
    });
    return () => { controller.abort(); };
  }, [needsRead, scores, eventId, roundId, savedKey, attempt, onDenied]);

  if (block === 'unavailable') return <p>Games are unavailable in this connection.</p>;
  if (block === 'not-saved') return <p>Save the event setup to add games to this round.</p>;
  if (current?.error !== undefined) {
    return <div>
      <p role="alert">Games could not load: {current.error}</p>
      <button type="button" onClick={() => { setAttempt((value) => value + 1); }}>Retry loading games</button>
    </div>;
  }
  if (!current?.round) return <LoadingGolfer label="Loading games…" />;
  return <LoadedRoundGames {...props} round={current.round} onDirtyChange={reportDirty}
    onRound={(round) => { setLoaded({ key: savedKey, attempt, round }); }} />;
}

function LoadedRoundGames({ eventId, roundId, round, setupChanged, busy, scores, presetStore, templateLibrary, onGamesSaved,
  onDenied, onDirtyChange, onRound }: SetupGamesStepProps & {
  readonly round: RoundScores;
  readonly onRound: (round: RoundScores) => void;
}) {
  const operations = useRef(new Set<AbortController>());
  useEffect(() => {
    const active = operations.current;
    return () => { for (const controller of active) controller.abort(); };
  }, []);

  // Saves and refreshes leave setup on a lost session or access, like the first read; other failures stay in the panel.
  async function withSignal<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    operations.current.add(controller);
    try {
      return await work(controller.signal);
    } catch (failure) {
      const denied = controller.signal.aborted ? null : deniedFailure(failure);
      if (denied) onDenied(denied.failure, denied.expired);
      throw failure;
    } finally {
      operations.current.delete(controller);
    }
  }

  async function save(games: readonly RoundGameDefinition[], etag: string | null,
    requestId: string): Promise<GameWriteResult | null> {
    if (!scores) return null;
    const result = await withSignal((signal) => scores.saveGames(eventId, roundId, games, etag, requestId, signal));
    onRound(result.round);
    onGamesSaved();
    return result;
  }

  async function refresh(): Promise<RoundScores | null> {
    if (!scores) return null;
    const latest = await withSignal((signal) => scores.load(eventId, roundId, signal));
    onRound(latest);
    return latest;
  }

  return <>
    {setupChanged && <p className="setup-games-note">Save the event setup before changing games. Games use the
      saved golfers and groups.</p>}
    <RoundGamesPanel round={round} busy={busy || setupChanged} presetStore={presetStore}
      templateLibrary={templateLibrary} onDirtyChange={onDirtyChange} onSave={save} onRefresh={refresh} />
  </>;
}
