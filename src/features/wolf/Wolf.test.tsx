import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { WolfGameDefinition, WolfHoleRecord } from '../../domain/wolf';
import { calculateWolf } from '../../domain/wolf';
import { strokeGameFixture, strokeGameId } from '../../domain/stroke-games.test-support';
import { WolfHoleControls } from './WolfHoleControls';
import { WolfResults } from './WolfResults';
import { WolfSoloProgress } from './WolfSoloProgress';
import { golferButton, queryOrderPicker } from '../../test/tap-order';
import { declarationChip, pickedDeclarationChip } from '../../test/wolf-declaration';

function fixture() {
  const f = strokeGameFixture();
  const game: WolfGameDefinition = { id: strokeGameId(950), name: 'Fictional Wolf', kind: 'wolf', version: 1,
    basis: 'gross', groupNumber: 1, playerIds: f.cards.map((card) => card.playerId), allowPig: true };
  const wolfId = game.playerIds[0] ?? '';
  return { f, game, wolfId };
}

describe('Wolf declarations and ledger', () => {
  it('chooses a first-tee order before declaring, retains partial drafts and renders acknowledged order read-only', () => {
    const { f, game: legacy } = fixture();
    const game: WolfGameDefinition = { ...legacy, version: 2, stakeMinor: null, orderMode: 'first-tee-v1' };
    const onChange = vi.fn<(record: WolfHoleRecord) => void>();
    const props = { game, wolfId: null, holeNumber: 5, firstHole: 5, etag: 'current',
      saved: undefined, draft: undefined, players: f.cards, disabled: false, orderSupported: true, onChange };
    const view = render(<WolfHoleControls {...props} />);
    expect(declarationChip('Blind ×2')).toBeDisabled();
    let draft: WolfHoleRecord | undefined;
    const labels = ['First Wolf', 'Second Wolf', 'Third Wolf', 'Fourth Wolf'];
    const reversed = [...f.cards].reverse();
    // Three taps; the golfer left over becomes Fourth Wolf by itself.
    for (const [index, card] of reversed.slice(0, 3).entries()) {
      fireEvent.click(golferButton(card.displayName));
      draft = onChange.mock.lastCall?.[0];
      view.rerender(<WolfHoleControls {...props} draft={draft} />);
      expect(golferButton(card.displayName)).toHaveAccessibleName(`${card.displayName}, ${labels[index] ?? ''}`);
    }
    expect(draft?.order?.playerIds).toEqual([...game.playerIds].reverse());
    expect(draft?.choice.mode).toBe('order');
    view.rerender(<WolfHoleControls {...props} draft={draft} wolfId={game.playerIds[3] ?? null} />);
    fireEvent.click(declarationChip('PIG ×3'));
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ choice: { mode: 'pig' }, order: draft?.order });
    view.rerender(<WolfHoleControls {...props} saved={draft} savedOrder={draft?.order}
      wolfId={game.playerIds[3] ?? null} />);
    expect(queryOrderPicker()).not.toBeInTheDocument();
    // A saved order lives on the Games view, not on every hole.
    expect(screen.queryByText(/Wolf order|Wolf rotation/)).not.toBeInTheDocument();
    expect(declarationChip('Blind ×2')).toBeEnabled();
    view.rerender(<WolfHoleControls {...props} holeNumber={6} />);
    expect(queryOrderPicker()).not.toBeInTheDocument();
    expect(screen.getByText('Wolf order: choose it on hole 5. Raw scores can still be saved.')).toBeVisible();
    view.rerender(<WolfHoleControls {...props} orderSupported={false} />);
    expect(golferButton(f.cards[0]?.displayName ?? '')).toBeDisabled();
  });
  it('drops the unsaved Wolf record when the first-tee order is cleared, instead of keeping an empty order', () => {
    const { f, game: legacy } = fixture();
    const game: WolfGameDefinition = { ...legacy, version: 2, stakeMinor: null, orderMode: 'first-tee-v1' };
    const onChange = vi.fn<(record: WolfHoleRecord) => void>();
    const onClearOrder = vi.fn();
    const first = game.playerIds[0] ?? '';
    const draft: WolfHoleRecord = { number: 5, choice: { gameId: game.id, gameEtag: 'current', mode: 'order' },
      order: { playerIds: [first, '', '', ''] } };
    render(<WolfHoleControls game={game} wolfId={null} holeNumber={5} firstHole={5} etag="current" saved={undefined}
      draft={draft} players={f.cards} disabled={false} orderSupported onChange={onChange} onClearOrder={onClearOrder} />);
    const firstName = f.cards.find((card) => card.playerId === first)?.displayName ?? '';
    // Undoing the only chosen golfer and pressing Clear order both drop the record.
    fireEvent.click(golferButton(firstName));
    fireEvent.click(screen.getByRole('button', { name: 'Clear order' }));
    expect(onClearOrder).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses names only for partners and tracks acknowledged solo turns without counting a draft or blocking choices', () => {
    const { f, game: legacy, wolfId } = fixture();
    const game: WolfGameDefinition = { ...legacy, version: 2, stakeMinor: null };
    const records: WolfHoleRecord[] = [{ number: 1, choice: { gameId: game.id, gameEtag: 'current', mode: 'pig' } }];
    const result = calculateWolf(game, { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups,
      players: f.cards.map((card) => ({ playerId: card.playerId, displayName: card.displayName,
        layout: f.snapshot.teeProfile.holes, strokeAllocation: true, handicap: 0 })) }, f.cards, records);
    const props = { game, wolfId, holeNumber: 1, etag: 'current', saved: undefined, draft: records[0], players: f.cards,
      disabled: false, onChange: vi.fn() };
    const view = render(<WolfHoleControls {...props} holes={[]} />);
    expect(screen.getByLabelText('Saved solo Wolf turns')).toHaveTextContent(f.cards[0]?.displayName ?? '');
    expect(declarationChip(f.cards[1]?.displayName ?? '')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Partner:|immediately after/ })).not.toBeInTheDocument();
    view.rerender(<WolfHoleControls {...props} holes={result.holes} />);
    expect(screen.getByLabelText('Saved solo Wolf turns')).not.toHaveTextContent(f.cards[0]?.displayName ?? '');
    expect(screen.getByLabelText('Saved solo Wolf turns')).toHaveTextContent('Reminder only; play is not blocked.');
    expect(declarationChip('Blind ×2')).toBeEnabled();
    const first = result.holes[0];
    if (!first) throw new Error('Missing fictional Wolf hole');
    view.rerender(<WolfSoloProgress game={game} players={f.cards} holes={game.playerIds.map((id, index) => ({
      ...first, number: index + 1, wolfId: id, mode: index % 2 ? 'blind' : 'pig',
    }))} />);
    expect(screen.getByLabelText('Saved solo Wolf turns')).toHaveTextContent('Everyone has a saved solo Wolf or PIG turn.');
  });

  it('stages an authoritative available comeback receipt for earned Wolf without exposing proof or legacy conceded outcomes', () => {
    const { f, game: legacy, wolfId } = fixture();
    const game: WolfGameDefinition = { ...legacy, version: 2, stakeMinor: null };
    const onChange = vi.fn<(record: WolfHoleRecord) => void>();
    const receipt = { wolfId, afterHoles: [1, 2, 3, 4, 5, 6, 7],
      totals: game.playerIds.map((playerId) => ({ playerId, dots: 1 })), proof: 'private-proof-not-player-copy' };
    const props = { game, wolfId, holeNumber: 8, etag: 'current', saved: undefined, draft: undefined,
      players: f.cards, disabled: false, onChange,
      comeback: { status: 'available' as const, receipt, changed: false } };
    const view = render(<WolfHoleControls {...props} />);
    expect(screen.queryByLabelText('Wolf match outcome')).not.toBeInTheDocument();
    fireEvent.click(declarationChip('Blind ×2'));
    expect(onChange.mock.lastCall?.[0]).toEqual({ number: 8, choice: { gameId: game.id, gameEtag: 'current', mode: 'blind' }, comeback: receipt });
    expect(view.container).not.toHaveTextContent(receipt.proof);
    view.rerender(<WolfHoleControls {...props} holeNumber={9} comeback={{ status: 'saved', receipt, changed: true }} />);
    fireEvent.click(declarationChip('PIG ×3'));
    expect(onChange.mock.lastCall?.[0].comeback).toBeUndefined();
    expect(screen.getByRole('status')).toHaveTextContent('chosen Wolf remains unchanged');
    view.rerender(<WolfHoleControls {...props} wolfId={null} comeback={{ status: 'pending', receipt: null, changed: false }} />);
    expect(declarationChip('Blind ×2')).toBeDisabled();
    expect(screen.getByText(/Wolf selection is pending authoritative/)).toBeVisible();
  });

  it('shows V2 nonnegative earned totals without mounting hole-by-hole award evidence', () => {
    const { f, game: legacy } = fixture();
    const game: WolfGameDefinition = { ...legacy, version: 2, stakeMinor: 50 };
    const result = calculateWolf(game, { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups,
      players: f.cards.map((card) => ({ playerId: card.playerId, displayName: card.displayName,
        layout: f.snapshot.teeProfile.holes, strokeAllocation: true, handicap: 0 })) }, f.cards,
    [{ number: 1, choice: { gameId: game.id, gameEtag: 'fictional-game-revision', mode: 'partner', partnerId: game.playerIds[1] ?? '' } }]);
    const view = render(<WolfResults game={game} result={result} />);
    expect(screen.getByRole('columnheader', { name: 'Earned dots' })).toBeVisible();
    expect(screen.queryByRole('columnheader', { name: 'Lost' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Dot balance' })).not.toBeInTheDocument();
    expect(view.container).not.toHaveTextContent('No dollar settlement');
    expect(screen.queryByText('Saved hole choices and winners')).not.toBeInTheDocument();
    expect(view.container).not.toHaveTextContent('wolf-high');
    expect(view.container).not.toHaveTextContent('fictional-game-revision');
  });
  it('records honor-system PIG/partner choices and explicit outcomes without independent saves', () => {
    const { f, game, wolfId } = fixture();
    const onChange = vi.fn<(record: WolfHoleRecord) => void>();
    const props = { game, wolfId, holeNumber: 1, etag: 'current', saved: undefined, draft: undefined,
      players: f.cards, disabled: false, onChange };
    const view = render(<WolfHoleControls {...props} />);
    expect(screen.getByLabelText('Wolf match outcome')).toBeDisabled();
    // The timing hint lives on the chips; there is no rules disclosure on the hole any more.
    expect(screen.queryByText('Timing & rules')).not.toBeInTheDocument();
    expect(declarationChip('PIG ×3')).toHaveAccessibleName('PIG ×3, before drives');
    fireEvent.click(declarationChip('PIG ×3'));
    const staged = onChange.mock.calls[0]?.[0];
    expect(staged).toEqual({ number: 1, choice: { gameId: game.id, gameEtag: 'current', mode: 'pig' } });
    view.rerender(<WolfHoleControls {...props} draft={staged} />);
    fireEvent.change(screen.getByLabelText('Wolf match outcome'), { target: { value: 'halved' } });
    expect(onChange.mock.calls[1]?.[0]).toEqual({ ...staged, outcome: 'halved' });
    expect(screen.queryByRole('button', { name: /Save/ })).not.toBeInTheDocument();
  });

  it('locks saved choices while allowing outcome correction, disables PIG when absent, and disables all edits while saving', () => {
    const { f, game, wolfId } = fixture();
    const saved: WolfHoleRecord = { number: 1, choice: { gameId: game.id, gameEtag: 'saved-etag', mode: 'partner',
      partnerId: game.playerIds[1] ?? '' }, outcome: 'wolf' };
    const onChange = vi.fn();
    const props = { game: { ...game, allowPig: false }, wolfId, holeNumber: 1, etag: 'current',
      saved, draft: undefined, players: f.cards, disabled: false, onChange };
    const view = render(<WolfHoleControls {...props} />);
    expect(declarationChip('Blind ×2')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /PIG/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Wolf match outcome')).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Wolf match outcome'), { target: { value: 'scores' } });
    expect(onChange).toHaveBeenCalledWith({ ...saved, choice: { ...saved.choice, gameEtag: 'current' }, outcome: 'scores' });
    view.rerender(<WolfHoleControls {...props} disabled />);
    expect(screen.getByLabelText('Wolf match outcome')).toBeDisabled();
  });

  it('uses the current shared revision for late saved-decision outcomes without claiming tee-shot timing or erasing server metadata', () => {
    const { f, game, wolfId } = fixture();
    const saved: WolfHoleRecord = { number: 1, choice: { gameId: game.id, gameEtag: 'before-peer-game-change', mode: 'blind' },
      recordedLate: true };
    const onChange = vi.fn<(record: WolfHoleRecord) => void>();
    const props = { game, wolfId, holeNumber: 1, etag: 'after-peer-game-change', saved, draft: undefined,
      players: f.cards, disabled: false, onChange };
    const view = render(<WolfHoleControls {...props} />);
    expect(declarationChip('Blind ×2')).toBeDisabled();
    expect(screen.getByText('Choice recorded after scores were saved. Tee-shot timing was not verified.')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Wolf match outcome'), { target: { value: 'halved' } });
    expect(onChange.mock.calls[0]?.[0]).toEqual({ number: 1, choice: { ...saved.choice, gameEtag: 'after-peer-game-change' }, outcome: 'halved' });
    view.rerender(<WolfHoleControls {...props} draft={onChange.mock.calls[0]?.[0]} />);
    expect(screen.getByText('Choice recorded after scores were saved. Tee-shot timing was not verified.')).toBeVisible();
    expect(pickedDeclarationChip()).toHaveAccessibleName('Blind ×2, after drives');
    expect(saved.recordedLate).toBe(true);
  });

  it('shows the Wolf order on the results card, its late recovery, and where to choose a pending first-tee order', () => {
    const { f, game } = fixture();
    const names = f.cards.map((card) => card.displayName);
    const result = calculateWolf(game, { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups,
      players: f.cards.map((card) => ({ playerId: card.playerId, displayName: card.displayName,
        layout: f.snapshot.teeProfile.holes, strokeAllocation: true, handicap: 0 })) }, f.cards, []);
    const view = render(<WolfResults game={game} result={result} order={{ playerIds: game.playerIds, recordedLate: true }} />);
    expect(screen.getByText(`Wolf order: ${names.join(' → ')}`, { exact: false })).toBeVisible();
    expect(screen.getByText('· Order recovered after scoring', { exact: false })).toBeVisible();

    view.rerender(<WolfResults game={game} result={result} order={null} />);
    expect(screen.getByText("Wolf order: Chosen on the group's first tee in score entry")).toBeVisible();

    view.rerender(<WolfResults game={game} result={result} />);
    expect(screen.queryByText(/Wolf order/)).not.toBeInTheDocument();
  });

  it('keeps legacy authoritative won/lost/balance, zeros and negatives without detailed winner receipts or dollars', () => {
    const { f, game } = fixture();
    const records: readonly WolfHoleRecord[] = [{ number: 1, choice: { gameId: game.id, gameEtag: 'private-etag', mode: 'pig' }, outcome: 'wolf' }];
    const result = calculateWolf(game, { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups,
      players: f.cards.map((card) => ({ playerId: card.playerId, displayName: card.displayName,
        layout: f.snapshot.teeProfile.holes, strokeAllocation: true, handicap: 0 })) }, f.cards, records);
    const view = render(<WolfResults game={game} result={result} />);
    expect(screen.getByRole('columnheader', { name: 'Won' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Lost' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Dot balance' })).toBeVisible();
    expect(screen.getAllByRole('cell', { name: '-3' })).toHaveLength(3);
    expect(screen.getAllByRole('cell', { name: '0' }).length).toBeGreaterThan(0);
    expect(screen.queryByText('Saved hole choices and winners')).not.toBeInTheDocument();
    expect(view.container).not.toHaveTextContent('Fictional golfer 1 won');
    expect(view.container).not.toHaveTextContent('private-etag');
    expect(screen.queryByText('Earned dots')).not.toBeInTheDocument();
    expect(view.container).toHaveTextContent('No dollar settlement');
  });

  it('lets a hole whose saved declaration was for a different Wolf be declared again, and lists it for review', () => {
    const { f, game: legacy } = fixture();
    const golfers = legacy.playerIds;
    const game: WolfGameDefinition = { ...legacy, version: 2, stakeMinor: null,
      playerIds: [golfers[1] ?? '', golfers[0] ?? '', ...golfers.slice(2)], earlierOrders: [golfers] };
    const saved: WolfHoleRecord = { number: 1, choice: { gameId: game.id, gameEtag: 'earlier', mode: 'blind' } };
    const round = { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups, players: f.snapshot.players.map((player) => ({
      playerId: player.playerId, displayName: player.displayName, layout: f.snapshot.teeProfile.holes, strokeAllocation: true, handicap: 0 })) };
    const result = calculateWolf(game, round, f.cards, [saved]);
    const onChange = vi.fn<(record: WolfHoleRecord) => void>();
    render(<WolfHoleControls game={game} wolfId={result.holes[0]?.wolfId ?? null} holeNumber={1} etag="current" saved={saved}
      draft={undefined} players={f.cards} disabled={false} holes={result.holes} onChange={onChange} />);
    expect(screen.getByText(/made for a different Wolf before the order\s+changed/)).toBeVisible();
    expect(declarationChip('Blind ×2')).toBeEnabled();
    expect(pickedDeclarationChip()).toBeNull();
    fireEvent.click(declarationChip('Blind ×2'));
    expect(onChange.mock.lastCall?.[0]).toEqual({ number: 1,
      choice: { gameId: game.id, gameEtag: 'current', orderVersion: 1, mode: 'blind' } });
    render(<WolfResults game={game} result={result} />);
    expect(screen.getByText(/Needs review: Hole 1 kept a declaration made for a different Wolf/)).toBeVisible();
  });

  it('stages a declined partner and credits the solo turn to the decliner', () => {
    const { f, game: legacy, wolfId } = fixture();
    const game: WolfGameDefinition = { ...legacy, version: 2, stakeMinor: null };
    const decliner = f.cards[1];
    if (!decliner) throw new Error('Missing fictional golfer');
    const onChange = vi.fn<(record: WolfHoleRecord) => void>();
    const choice = { gameId: game.id, gameEtag: 'current', mode: 'partner' as const, partnerId: decliner.playerId };
    const props = { game, wolfId, holeNumber: 1, etag: 'current', saved: undefined, draft: { number: 1, choice },
      players: f.cards, disabled: false, onChange };
    const view = render(<WolfHoleControls {...props} />);
    // An API that does not advertise the decline is never offered it.
    expect(screen.queryByRole('button', { name: /^Solo/ })).not.toBeInTheDocument();
    view.rerender(<WolfHoleControls {...props} declineSupported />);
    fireEvent.click(declarationChip('Solo ×2'));
    expect(onChange).toHaveBeenLastCalledWith({ number: 1, choice: { ...choice, mode: 'declined' } });
    view.unmount();

    const round = { layout: f.snapshot.teeProfile.holes, groups: f.snapshot.groups,
      players: f.snapshot.players.map((player) => ({ playerId: player.playerId, displayName: player.displayName,
        layout: f.snapshot.teeProfile.holes, strokeAllocation: true, handicap: 0 })) };
    const result = calculateWolf(game, round, f.cards, [{ number: 1, choice: { ...choice, mode: 'declined' } }]);
    render(<WolfSoloProgress game={game} holes={result.holes} players={f.cards} />);
    const stillNeeded = screen.getByText(/still needed/);
    expect(stillNeeded).not.toHaveTextContent(decliner.displayName);
    expect(stillNeeded).toHaveTextContent(f.cards[0]?.displayName ?? '');
  });
});
