import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NassauGameDefinition } from '../../domain/nassau';
import { strokeGameFixture, strokeGameId } from '../../domain/stroke-games.test-support';
import { setupUser } from '../../test/user-event';
import type { GameDraft } from './game-draft';
import { buildGame, draftFromGame, newGameDraft, setGameKind } from './game-draft';
import { GameSettings } from './GameSettings';

const f = strokeGameFixture(18, 2);
const playerIds = f.cards.map((card) => card.playerId);
const roster = f.cards.map((card) => ({ playerId: card.playerId, displayName: card.displayName }));

/** A saved fictional singles Nassau between the round's two golfers. */
function savedNassau(extra: Partial<NassauGameDefinition> = {}): NassauGameDefinition {
  return { id: strokeGameId(940), name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'gross', groupNumber: 1,
    variant: 'singles', automaticPresses: false, playOrder: 'shared-group-v1',
    sides: playerIds.map((id, index) => ({ id: strokeGameId(941 + index), name: `Side ${index === 0 ? 'A' : 'B'}`,
      playerIds: [id] })),
    stakes: { currency: 'USD', frontMinor: 500, backMinor: 500, overallMinor: 1000 }, ...extra };
}

/** The game form holding its own draft, as the games panel does, reporting each change. */
function Form({ initial, supported = true, setupLocked = false, onDraft }: {
  readonly initial: GameDraft;
  readonly supported?: boolean;
  readonly setupLocked?: boolean;
  readonly onDraft: (draft: GameDraft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  return <GameSettings draft={draft} disabled={false} saveDisabled={false} cancelDisabled={false} retry={false}
    roster={roster} groups={f.snapshot.groups} supportedGameKinds={['nassau', 'match-play']} existing
    nassauTurnPressSupported={supported} setupLocked={setupLocked}
    onChange={(next) => { setDraft(next); onDraft(next); }} onSave={vi.fn()} onCancel={vi.fn()} />;
}

const switchName = /Press the back at the turn/;

describe('Nassau turn press setting', () => {
  it('starts off, and turning it on saves the turn-press rule with starting-hole nines', async () => {
    const user = setupUser();
    const onDraft = vi.fn<(draft: GameDraft) => void>();
    render(<Form initial={draftFromGame(savedNassau())} onDraft={onDraft} />);
    const toggle = screen.getByRole('switch', { name: switchName });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/Front 1–9, back 10–18/)).toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toBeChecked();
    expect(screen.getByText(/Front and Back from hole 1, First nine and Second nine from any other start/))
      .toBeInTheDocument();
    const draft = onDraft.mock.calls.at(-1)?.[0];
    if (!draft) throw new Error('Missing fictional draft');
    expect(buildGame(draft, playerIds)).toMatchObject({ kind: 'nassau', turnPress: 'one-down-v1' });
    await user.click(toggle);
    const off = onDraft.mock.calls.at(-1)?.[0];
    if (!off) throw new Error('Missing fictional draft');
    expect(buildGame(off, playerIds)).not.toHaveProperty('turnPress');
  });

  it('is a keyboard switch with its explanation linked', async () => {
    const user = setupUser();
    const onDraft = vi.fn<(draft: GameDraft) => void>();
    render(<Form initial={draftFromGame(savedNassau())} onDraft={onDraft} />);
    const toggle = screen.getByRole('switch', { name: switchName });
    expect(toggle).toHaveAccessibleDescription(/side 1 down after the first nine may double the second nine/);
    toggle.focus();
    await user.keyboard(' ');
    expect(toggle).toBeChecked();
  });

  it('stays off and disabled when the API does not advertise the turn press', () => {
    render(<Form initial={draftFromGame(savedNassau())} supported={false} onDraft={vi.fn()} />);
    const toggle = screen.getByRole('switch', { name: switchName });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAccessibleDescription('Temporarily unavailable in this app version.');
  });

  it('locks with the rest of setup once scoring starts', () => {
    render(<Form initial={draftFromGame(savedNassau({ turnPress: 'one-down-v1' }))} setupLocked onDraft={vi.fn()} />);
    const toggle = screen.getByRole('switch', { name: switchName });
    expect(toggle).toBeChecked();
    expect(toggle).toBeDisabled();
  });

  it('is never offered on Match Play', () => {
    const matchPlay = setGameKind(newGameDraft(true), 'match-play', 2);
    render(<Form initial={matchPlay} onDraft={vi.fn()} />);
    expect(screen.queryByRole('switch', { name: switchName })).not.toBeInTheDocument();
  });
});

describe('turn press in game drafts', () => {
  it('keeps a saved turn press through the draft and back', () => {
    const game = savedNassau({ turnPress: 'one-down-v1' });
    expect(draftFromGame(game).turnPress).toBe('one-down-v1');
    expect(buildGame(draftFromGame(game), playerIds)).toEqual(game);
  });

  it('starts a new Nassau with it off and never carries it to Match Play', () => {
    const nassau = setGameKind(newGameDraft(true), 'nassau', 2);
    expect(nassau).not.toHaveProperty('turnPress');
    const pressed: GameDraft = { ...nassau, turnPress: 'one-down-v1' };
    expect(setGameKind(pressed, 'match-play', 2)).not.toHaveProperty('turnPress');
  });
});
