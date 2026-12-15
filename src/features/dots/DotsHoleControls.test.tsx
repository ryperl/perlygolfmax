import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DotsGameDefinition, DotsHoleRecord } from '../../domain/dots';
import { dotsSpecialCatalog } from '../../domain/dots';
import { DotsHoleControls } from './DotsHoleControls';
import { dotsFixture } from './dots.test-support';
import { contestChoice, contestOutcomeText, contestRow, hasSecondRow, noQualifierChoice } from './contest-picker.test-support';

/** A fixture golfer's display name. */
function golferName(f: ReturnType<typeof dotsFixture>, playerId: string): string {
  return f.round.cards.find((card) => card.playerId === playerId)?.displayName ?? '';
}

describe('separate Dots hole declarations', () => {
  it.each([['kp', 3, 'KP'], ['long-drive', 5, 'Long Drive']] as const)(
    'excludes a source Seve golfer from %s winner and second qualifier choices while allowing explicit saved repair', (kind, par, label) => {
      const f = dotsFixture();
      const a = f.ids[0], b = f.ids[1];
      if (!a || !b) throw new Error('Missing fictional golfer');
      const game: DotsGameDefinition = { ...f.game, mode: 'fixed', partnerIds: f.ids,
        specials: [{ kind, units: 1 }, { kind: 'assassin', units: 1 }, { kind: 'seve', units: 1 }] };
      const record: DotsHoleRecord = { number: 1, gameId: game.id, gameEtag: 'fictional',
        players: [{ playerId: a, counts: { seve: 1 }, calls: [] }], contests: [{ kind, status: 'awarded', winnerId: b }] };
      const props = { game, players: f.round.cards, holeNumber: 1, par, etag: 'fictional',
        saved: record, draft: undefined, groupOnly: true, disabled: false, coexistenceRules: true, onChange: vi.fn() };
      const view = render(<DotsHoleControls {...props} />);
      expect(contestChoice(label, '1st', golferName(f, a))).toBeDisabled();
      expect(contestChoice(label, '1st', golferName(f, a))).toHaveAccessibleName(`${golferName(f, a)} · Seve`);
      expect(contestChoice(label, '2nd', golferName(f, a))).toBeDisabled();
      view.rerender(<DotsHoleControls {...props} saved={{ ...record, contests: [{ kind, status: 'awarded', winnerId: a }] }} />);
      expect(contestChoice(label, '1st', golferName(f, a))).toBeEnabled();
      expect(contestChoice(label, '1st', golferName(f, a))).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('alert')).toHaveTextContent('Correct the conflicting claim or change this category selection');
      expect(props.onChange).not.toHaveBeenCalled();
    },
  );

  it('blocks a Sandy source golfer from a par-three KP while leaving other golfers eligible', () => {
    const f = dotsFixture(), a = f.ids[0], b = f.ids[1];
    if (!a || !b) throw new Error('Missing fictional golfer');
    const game: DotsGameDefinition = { ...f.game, specials: [{ kind: 'sandy', units: 1 }, { kind: 'kp', units: 1 }] };
    const saved: DotsHoleRecord = { number: 1, gameId: game.id, gameEtag: 'fictional', contests: [],
      players: [{ playerId: a, counts: { sandy: 1 }, calls: [] }] };
    render(<DotsHoleControls game={game} players={f.round.cards} holeNumber={1} par={3} etag="fictional" saved={saved}
      draft={undefined} groupOnly disabled={false} coexistenceRules onChange={vi.fn()} />);
    expect(contestChoice('KP', '1st', golferName(f, a))).toBeDisabled();
    expect(contestChoice('KP', '1st', golferName(f, a))).toHaveAccessibleName(`${golferName(f, a)} · Sandy`);
    expect(contestChoice('KP', '1st', golferName(f, b))).toBeEnabled();
  });

  it('retains Blue Plate/Gorilla availability for a Seve source and does not compare teammates', () => {
    const f = dotsFixture(), a = f.ids[0];
    if (!a) throw new Error('Missing fictional golfer');
    const game: DotsGameDefinition = { ...f.game, specials: [{ kind: 'seve', units: 1 }, { kind: 'gorilla', units: 1 }, { kind: 'blue-plate', units: 1 }] };
    const saved: DotsHoleRecord = { number: 1, gameId: game.id, gameEtag: 'fictional', contests: [],
      players: [{ playerId: a, counts: { seve: 1, gorilla: 1 }, calls: [] }] };
    render(<DotsHoleControls game={game} players={f.round.cards} holeNumber={1} par={5} etag="fictional" saved={saved}
      draft={undefined} groupOnly disabled={false} coexistenceRules onChange={vi.fn()} />);
    expect(contestChoice('Blue Plate', '1st', golferName(f, a))).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('identifies fixed versus saved linked partners and solo context in each golfer entry', () => {
    const f = dotsFixture(), playerId = f.ids[0];
    if (!playerId) throw new Error('Missing fictional player');
    const fixed: DotsGameDefinition = { ...f.game, mode: 'fixed', partnerIds: f.ids };
    const props = { players: f.round.cards, playerId, holeNumber: 1, par: 4, etag: 'fictional',
      saved: undefined, draft: undefined, disabled: false, onChange: vi.fn() };
    const view = render(<DotsHoleControls {...props} game={fixed} />);
    expect(screen.getByText('Fixed partner: Fictional golfer 2 · All round')).toBeVisible();
    const linked: DotsGameDefinition = { id: f.game.id, name: f.game.name, kind: 'dots', version: 1, mode: 'linked',
      linkedGameId: 'fictional-wolf', groupNumber: 1, playerIds: f.ids, specials: f.game.specials };
    view.rerender(<DotsHoleControls {...props} game={linked} />);
    expect(screen.getByText('Partners pending saved Wolf choice')).toBeVisible();
    view.rerender(<DotsHoleControls {...props} game={linked} context={{ number: 1, status: 'ready',
      sides: [f.ids.slice(0, 1), f.ids.slice(1)], multiplier: 3 }} />);
    expect(screen.getByText('Solo · ×3')).toBeVisible();
  });

  it.each([['kp', 'KP', 3], ['blue-plate', 'Blue Plate', 5], ['long-drive', 'Long Drive', 5]] as const)(
    'offers optional second %s qualifiers only in partnered Assassin contexts and preserves the first winner on clear', (kind, label, par) => {
      const f = dotsFixture();
      const game: DotsGameDefinition = { ...f.game, mode: 'fixed', partnerIds: f.ids,
        specials: [{ kind, units: 1 }, { kind: 'assassin', units: 1 }] };
      const saved: DotsHoleRecord = { number: 1, gameId: game.id, gameEtag: 'fictional',
        players: [], contests: [{ kind, status: 'awarded', winnerId: f.ids[0] ?? '' }] };
      const onChange = vi.fn<(record: DotsHoleRecord) => void>();
      const props = { players: f.round.cards, holeNumber: 1, par, etag: 'fictional', saved,
        draft: undefined, groupOnly: true, disabled: false, onChange };
      const view = render(<DotsHoleControls {...props} game={game} />);
      const [first, partner] = f.ids;
      if (!first || !partner) throw new Error('Missing fictional golfers');
      expect(within(contestRow(label, '2nd')).getByRole('button', { name: 'Skip' })).toHaveAttribute('aria-pressed', 'true');
      // The winner is never offered as their own second.
      expect(within(contestRow(label, '2nd')).queryByRole('button', { name: golferName(f, first) })).not.toBeInTheDocument();
      fireEvent.click(contestChoice(label, '2nd', golferName(f, partner)));
      expect(onChange.mock.lastCall?.[0].contests).toEqual([{ kind, status: 'awarded', winnerId: first, secondId: partner }]);
      view.rerender(<DotsHoleControls {...props} game={game} draft={onChange.mock.lastCall?.[0]} />);
      fireEvent.click(within(contestRow(label, '2nd')).getByRole('button', { name: 'Skip' }));
      expect(onChange.mock.lastCall?.[0].contests).toEqual(saved.contests);
      view.rerender(<DotsHoleControls {...props} game={f.game} />);
      expect(hasSecondRow(label)).toBe(false);
      const linked: DotsGameDefinition = { id: game.id, name: game.name, kind: 'dots', version: 1,
        mode: 'linked', linkedGameId: 'fictional-wolf', groupNumber: 1, playerIds: f.ids, specials: game.specials };
      view.rerender(<DotsHoleControls {...props} game={linked} context={{ number: 1, status: 'ready',
        sides: [f.ids.slice(0, 1), f.ids.slice(1)], multiplier: 2 }} />);
      expect(hasSecondRow(label)).toBe(false);
    },
  );

  it.each([['long-drive', 'Long Drive', 5, 'Long Drive Assassin'], ['kp', 'KP', 3, 'Assassin'],
    ['blue-plate', 'Blue Plate', 5, 'Assassin']] as const)(
    'names the optional second %s qualifier choice by its Assassin name', (kind, label, par, assassinName) => {
      const f = dotsFixture();
      const game: DotsGameDefinition = { ...f.game, mode: 'fixed', partnerIds: f.ids,
        specials: [{ kind, units: 1 }, { kind: 'assassin', units: 1 }] };
      const saved: DotsHoleRecord = { number: 1, gameId: game.id, gameEtag: 'fictional',
        players: [], contests: [{ kind, status: 'awarded', winnerId: f.ids[0] ?? '' }] };
      render(<DotsHoleControls game={game} players={f.round.cards} holeNumber={1} par={par} etag="fictional"
        saved={saved} draft={undefined} groupOnly disabled={false} onChange={vi.fn()} />);
      expect(contestRow(label, '2nd')).toHaveAccessibleName(new RegExp(`only for ${assassinName}$`));
    },
  );

  it.each(['individual', 'fixed'] as const)('omits empty %s group chrome on ordinary holes, including zero-only drafts', (mode) => {
    const f = dotsFixture();
    const game: DotsGameDefinition = mode === 'fixed' ? { ...f.game, mode, partnerIds: f.ids } : { ...f.game, mode };
    const onChange = vi.fn();
    const props = { game, players: f.round.cards, holeNumber: 1, par: 4, etag: 'fictional',
      saved: undefined, draft: undefined, groupOnly: true, disabled: false, onChange };
    const view = render(<DotsHoleControls {...props} />);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Clear/ })).not.toBeInTheDocument();
    view.rerender(<DotsHoleControls {...props} draft={{ number: 1, gameId: game.id, gameEtag: 'fictional',
      players: [{ playerId: f.ids[0] ?? '', counts: { sandy: 0 }, calls: [] }], contests: [] }} />);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps eligible contests visible but never stages a no-op Clear', () => {
    const f = dotsFixture(), onChange = vi.fn();
    render(<DotsHoleControls game={f.game} players={f.round.cards} holeNumber={1} par={3} etag="fictional"
      saved={undefined} draft={undefined} groupOnly disabled={false} onChange={onChange} />);
    expect(contestRow('KP', '1st')).toBeVisible();
    const clear = screen.getByRole('button', { name: `Clear ${f.game.name} hole specials` });
    expect(clear).toBeDisabled();
    fireEvent.click(clear);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('retains real selections on ordinary holes for explicit clearing and preserves rotation receipts on clear', () => {
    const f = dotsFixture(), onChange = vi.fn<(record: DotsHoleRecord) => void>();
    const saved: DotsHoleRecord = { number: 1, gameId: f.game.id, gameEtag: 'fictional',
      players: [{ playerId: f.ids[0] ?? '', counts: { sandy: 1 }, calls: [] }], contests: [] };
    const props = { players: f.round.cards, holeNumber: 1, par: 4, etag: 'fictional', draft: undefined,
      groupOnly: true, disabled: false, onChange };
    const view = render(<DotsHoleControls {...props} game={f.game} saved={saved} />);
    fireEvent.click(screen.getByRole('button', { name: `Clear ${f.game.name} hole specials` }));
    expect(onChange).toHaveBeenLastCalledWith({ ...saved, players: [], contests: [] });
    const game: DotsGameDefinition = { ...f.game, version: 2, mode: 'rotating', rotationHoles: 3 };
    const receipt = { ...saved, rotation: { playerIds: [...f.ids].reverse(), recordedLate: true as const } };
    view.rerender(<DotsHoleControls {...props} game={game} saved={receipt} />);
    fireEvent.click(screen.getByRole('button', { name: `Clear ${game.name} hole specials` }));
    expect(onChange.mock.lastCall?.[0].rotation).toEqual(receipt.rotation);
    view.rerender(<DotsHoleControls {...props} game={game} saved={{ ...receipt, players: [] }} />);
    expect(screen.getByRole('button', { name: `Clear ${game.name} hole specials` })).toBeDisabled();
  });

  function editor(game?: DotsGameDefinition) {
    const fixture = dotsFixture();
    const selected = game ?? fixture.game;
    const onChange = vi.fn<(record: DotsHoleRecord) => void>();
    function Editor() {
      const [draft, setDraft] = useState<DotsHoleRecord>();
      return <DotsHoleControls game={selected} players={fixture.f.cards} holeNumber={1} par={3} etag="fictional-revision"
        saved={undefined} draft={draft} disabled={false} onChange={(record) => { setDraft(record); onChange(record); }} />;
    }
    return { ...fixture, onChange, Editor };
  }

  it('offers keyboard-free Sandy counters and one-off toggles only for configured manual specials', () => {
    const f = dotsFixture();
    const game: DotsGameDefinition = { ...f.game, specials: [{ kind: 'sandy', units: 1 }, { kind: 'hogan', units: 1 }, { kind: 'birdie', units: 2 }] };
    const { Editor, onChange } = editor(game);
    render(<Editor />);
    const name = f.f.cards[0]?.displayName ?? '';
    fireEvent.click(screen.getByText(`${name} · Specials and calls`));
    fireEvent.click(screen.getByRole('button', { name: `Increase Sandy for ${name}` }));
    fireEvent.click(screen.getByRole('button', { name: `Increase Sandy for ${name}` }));
    expect(screen.getByLabelText(`Sandy count · ${name}`)).toHaveValue(2);
    fireEvent.click(screen.getByRole('button', { name: `Decrease Sandy for ${name}` }));
    fireEvent.click(screen.getByRole('checkbox', { name: `Hogan for ${name}` }));
    expect(onChange.mock.lastCall?.[0].players[0]?.counts).toMatchObject({ sandy: 1, hogan: 1 });
    expect(screen.queryByRole('checkbox', { name: /Birdie/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Seve/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText(`Sandy count · ${name}`)).not.toHaveFocus();
  });

  it('blocks new impossible combinations per source golfer, not teammates, and leaves Walk as a warning', () => {
    const f = dotsFixture();
    const game: DotsGameDefinition = { ...f.game, mode: 'fixed', partnerIds: f.ids,
      specials: ['hogan', 'seve', 'murphy', 'chippy', 'pully', 'dime', 'super-dime', 'walk'].map((kind) => {
        const special = dotsSpecialCatalog.find((entry) => entry.kind === kind);
        if (!special) throw new Error('Missing fictional special.');
        return { kind: special.kind, units: 1 };
      }) };
    const { Editor, onChange } = editor(game);
    render(<Editor />);
    const first = f.f.cards[0]?.displayName ?? '', second = f.f.cards[1]?.displayName ?? '';
    for (const name of [first, second]) fireEvent.click(screen.getByText(`${name} · Specials and calls`));
    fireEvent.click(screen.getByRole('checkbox', { name: `Hogan for ${first}` }));
    expect(screen.getByRole('checkbox', { name: `Seve for ${first}` })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: `Chippy for ${first}` })).toBeDisabled();
    expect(screen.getByRole('button', { name: `Call Murphy · ${first}` })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: `Seve for ${second}` })).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', { name: `Seve for ${second}` }));
    fireEvent.click(screen.getByRole('checkbox', { name: `Walk for ${first}` }));
    expect(screen.getByRole('note')).toHaveTextContent('This combination is allowed.');
    expect(onChange.mock.lastCall?.[0].players.find((player) => player.playerId === f.ids[0])?.counts).toMatchObject({ hogan: 1, walk: 1 });
    fireEvent.click(screen.getByRole('checkbox', { name: `Poley for ${first}` }));
    expect(screen.getByRole('checkbox', { name: `Dime for ${first}` })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: `Super Dime for ${first}` })).toBeDisabled();
  });

  it('requires an explicit clear before replacing an acknowledged Dime, staging both changes without a separate save', () => {
    const f = dotsFixture(), playerId = f.ids[0], name = f.f.cards[0]?.displayName ?? '';
    if (!playerId) throw new Error('Missing fictional player.');
    const saved: DotsHoleRecord = { number: 1, gameId: f.game.id, gameEtag: 'fictional',
      players: [{ playerId, counts: { dime: 1 }, calls: [] }], contests: [] };
    const onChange = vi.fn<(record: DotsHoleRecord) => void>();
    function Editor() {
      const [draft, setDraft] = useState<DotsHoleRecord>();
      return <DotsHoleControls game={f.game} players={f.round.cards} holeNumber={1} par={3} etag="fictional"
        saved={saved} draft={draft} playerId={playerId} disabled={false}
        onChange={(record) => { setDraft(record); onChange(record); }} />;
    }
    render(<Editor />);
    expect(screen.getByRole('checkbox', { name: `Super Dime for ${name}` })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: `Dime for ${name}` }));
    expect(screen.getByRole('checkbox', { name: `Super Dime for ${name}` })).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', { name: `Super Dime for ${name}` }));
    expect(onChange.mock.lastCall?.[0].players[0]?.counts).toEqual({ 'super-dime': 1 });
    expect(saved.players[0]?.counts.dime).toBe(1);
    expect(screen.queryByRole('button', { name: /Save/ })).not.toBeInTheDocument();
  });

  it('stages multiple bunkers and stable called outcomes without a second Save or automatic award toggles', () => {
    const { Editor, onChange, f, ids } = editor();
    render(<Editor />);
    const name = f.cards[0]?.displayName ?? '';
    fireEvent.click(screen.getByText(`${name} · Specials and calls`));
    fireEvent.change(screen.getByLabelText(`Sandy count · ${name}`), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: `Call Paree · ${name}` }));
    const called = onChange.mock.lastCall?.[0].players.find((player) => player.playerId === ids[0])?.calls[0];
    expect(called).toMatchObject({ kind: 'paree', result: 'pending' });
    expect(called?.id).toBeTruthy();
    fireEvent.change(screen.getByLabelText(`Paree call 1 · ${name}`), { target: { value: 'failure' } });
    const declaration = onChange.mock.lastCall?.[0].players.find((player) => player.playerId === ids[0]);
    expect(declaration).toMatchObject({ counts: { sandy: 2 }, calls: [{ ...called, result: 'failure' }] });
    expect(screen.queryByLabelText(/Birdie count/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Thief/)).not.toBeInTheDocument();
  });

  it('replaces Dime with Super Dime, preserves other golfers and explicitly distinguishes pending contests from no qualifier', () => {
    const { Editor, onChange, f, ids } = editor();
    render(<Editor />);
    for (const card of f.cards.slice(0, 2)) fireEvent.click(screen.getByText(`${card.displayName} · Specials and calls`));
    fireEvent.change(screen.getByLabelText(`Sandy count · ${f.cards[1]?.displayName ?? ''}`), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(`Dime count · ${f.cards[0]?.displayName ?? ''}`), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(`Super Dime count · ${f.cards[0]?.displayName ?? ''}`), { target: { value: '1' } });
    expect(onChange.mock.lastCall?.[0].players.find((player) => player.playerId === ids[0])?.counts).toEqual({ 'super-dime': 1 });
    expect(onChange.mock.lastCall?.[0].players.find((player) => player.playerId === ids[1])?.counts.sandy).toBe(1);
    expect(contestOutcomeText('KP')).toContain('KP · pending');
    fireEvent.click(noQualifierChoice('KP'));
    expect(onChange.mock.lastCall?.[0].contests).toEqual([{ kind: 'kp', status: 'no-qualifier' }]);
    expect(noQualifierChoice('KP')).toHaveAttribute('aria-pressed', 'true');
    expect(contestOutcomeText('KP')).toContain('No KP · carries');
  });

  it('captures both approaches for standalone Assassin, clears full hole records, and disables controls during save', () => {
    const f = dotsFixture();
    const game: DotsGameDefinition = { ...f.game, mode: 'fixed', partnerIds: f.ids, specials: [{ kind: 'assassin', units: 1 }] };
    const { Editor, onChange } = editor(game);
    const view = render(<Editor />);
    const [first, second] = f.ids;
    if (!first || !second) throw new Error('Missing fictional golfers');
    fireEvent.click(contestChoice('KP', '1st', golferName(f, first)));
    fireEvent.click(contestChoice('KP', '2nd', golferName(f, second)));
    expect(onChange.mock.lastCall?.[0].contests).toEqual([{ kind: 'kp', status: 'awarded', winnerId: first, secondId: second }]);
    fireEvent.click(screen.getByRole('button', { name: `Clear ${game.name} hole specials` }));
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ players: [], contests: [] });
    view.rerender(<DotsHoleControls game={game} players={f.f.cards} holeNumber={1} par={3} etag="fictional"
      saved={undefined} draft={undefined} disabled onChange={onChange} />);
    expect(contestChoice('KP', '1st', golferName(f, first))).toBeDisabled();
    expect(hasSecondRow('KP')).toBe(false);
  });

  describe('cleared specials leave no zero counts', () => {
    // One golfer edits a par-three hole; `saved` is what the server already holds for it.
    function golferEditor(saved: DotsHoleRecord | undefined) {
      const f = dotsFixture();
      const playerId = f.ids[0] ?? '';
      const name = f.f.cards[0]?.displayName ?? '';
      const onChange = vi.fn<(record: DotsHoleRecord) => void>();
      function Editor() {
        const [draft, setDraft] = useState<DotsHoleRecord>();
        return <DotsHoleControls game={f.game} players={f.f.cards} holeNumber={1} par={3} etag="fictional"
          saved={saved} draft={draft} playerId={playerId} disabled={false}
          onChange={(record) => { setDraft(record); onChange(record); }} />;
      }
      const lastRecord = () => onChange.mock.lastCall?.[0];
      return { f, playerId, name, Editor, lastRecord };
    }

    it('drops a golfer who ticks and unticks a special on a hole with nothing saved', () => {
      const { name, Editor, lastRecord } = golferEditor(undefined);
      render(<Editor />);
      fireEvent.click(screen.getByRole('checkbox', { name: `Dime for ${name}` }));
      fireEvent.click(screen.getByRole('checkbox', { name: `Dime for ${name}` }));
      expect(lastRecord()?.players).toEqual([]);
    });

    it('restores an older saved declaration exactly, zero counts and golfer order included', () => {
      const f = dotsFixture();
      const [first, second] = f.ids;
      if (!first || !second) throw new Error('Missing fictional golfers');
      const saved: DotsHoleRecord = { number: 1, gameId: f.game.id, gameEtag: 'fictional', contests: [], players: [
        { playerId: first, counts: { dime: 0, sandy: 1 }, calls: [] },
        { playerId: second, counts: { sandy: 1 }, calls: [] },
      ] };
      const { name, Editor, lastRecord } = golferEditor(saved);
      render(<Editor />);
      fireEvent.click(screen.getByRole('checkbox', { name: `Super Dime for ${name}` }));
      expect(lastRecord()?.players[0]).toEqual({ playerId: first, counts: { sandy: 1, 'super-dime': 1 }, calls: [] });
      fireEvent.click(screen.getByRole('checkbox', { name: `Super Dime for ${name}` }));
      expect(lastRecord()?.players).toEqual(saved.players);
    });

    it('restores the whole saved record, including an older game revision, after a tick and untick', () => {
      const f = dotsFixture();
      const playerId = f.ids[0] ?? '';
      // Saved before another game was edited, so its revision is older than the current one.
      const saved: DotsHoleRecord = { number: 1, gameId: f.game.id, gameEtag: 'fictional-older-revision', contests: [],
        players: [{ playerId, counts: { sandy: 1 }, calls: [] }] };
      const { name, Editor, lastRecord } = golferEditor(saved);
      render(<Editor />);
      fireEvent.click(screen.getByRole('checkbox', { name: `Dime for ${name}` }));
      expect(lastRecord()?.gameEtag).toBe('fictional');
      fireEvent.click(screen.getByRole('checkbox', { name: `Dime for ${name}` }));
      expect(lastRecord()).toEqual(saved);
    });

    it('keeps an emptied golfer whose saved claims are being cleared', () => {
      const f = dotsFixture();
      const playerId = f.ids[0] ?? '';
      const saved: DotsHoleRecord = { number: 1, gameId: f.game.id, gameEtag: 'fictional', contests: [],
        players: [{ playerId, counts: { dime: 1 }, calls: [] }] };
      const { name, Editor, lastRecord } = golferEditor(saved);
      render(<Editor />);
      fireEvent.click(screen.getByRole('checkbox', { name: `Dime for ${name}` }));
      expect(lastRecord()?.players).toEqual([{ playerId, counts: {}, calls: [] }]);
    });
  });
});
