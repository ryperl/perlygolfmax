import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import userEvent from '@testing-library/user-event';
import { setupUser } from '../../test/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { maximumExactHoleStrokes } from '../../domain/scoring';
import { fictionalRoundScores } from '../../client/scoring.test-support';
import { GroupHoleEntry } from './GroupHoleEntry';
import type { GroupHoleEntryProps } from './GroupHoleEntry';

function props(): GroupHoleEntryProps {
  const hole = fictionalRoundScores.layout[0];
  if (!hole) throw new Error('Missing fictional source hole');
  return {
    groups: fictionalRoundScores.groups, groupNumber: 1, layout: fictionalRoundScores.layout, hole,
    rows: fictionalRoundScores.cards.map((card) => ({
      playerId: card.playerId, displayName: card.displayName, saved: { kind: 'unplayed' }, canReview: false,
    })),
    busy: false, readOnly: false, unsavedCount: 0,
    onGroupChange: vi.fn(), onHoleChange: vi.fn(), onEdit: vi.fn(), onReview: vi.fn(), onDiscard: vi.fn(), onDiscardAll: vi.fn(), onSave: vi.fn(), onRefresh: vi.fn(),
  };
}
function ControlledEntry(input: GroupHoleEntryProps) {
  const [edits, setEdits] = useState<Readonly<Record<string, string>>>({});
  return <GroupHoleEntry {...input} rows={input.rows.map((row) => {
    const text = edits[row.playerId];
    return text === undefined ? row : { ...row, draft: { ...row.draft, text, baseEtag: null, status: row.draft?.status ?? 'draft' } };
  })} onEdit={(playerId, text) => {
    input.onEdit(playerId, text);
    setEdits((previous) => ({ ...previous, [playerId]: text }));
  }} />;
}
function fields() { return screen.getAllByRole('textbox'); }
function typeScore(index: number, value: string) {
  const field = fields()[index];
  if (!field) throw new Error('Missing fictional field');
  field.focus();
  fireEvent.change(field, { target: { value } });
  return field;
}
function pause(ms = 900) { act(() => { vi.advanceTimersByTime(ms); }); }
afterEach(() => { vi.useRealTimers(); });
describe('pure mobile group hole entry', () => {
  it('shows hole-specific net preview without saving, then identifies acknowledged values and nonnumeric dispositions', () => {
    const input = props();
    const rows = input.rows.map((row, index) => ({ ...row, netGames: index === 0
      ? [{ name: 'Fictional High/Low', strokesReceived: 1 }] : [] }));
    const view = render(<ControlledEntry {...input} rows={rows} />);
    const field = fields()[0];
    if (!field) throw new Error('Missing fictional score field');
    fireEvent.change(field, { target: { value: '6' } });
    expect(screen.getByText('Preview · Net 5')).toBeVisible();
    expect(input.onSave).not.toHaveBeenCalled();
    view.rerender(<GroupHoleEntry {...input} rows={rows.map((row, index) => index !== 0 ? row : {
      ...row, saved: { kind: 'strokes', strokes: 6 },
    })} />);
    expect(screen.getByText('Net 5')).toBeVisible();
    expect(screen.queryByText(/Preview ·/)).not.toBeInTheDocument();
    view.rerender(<GroupHoleEntry {...input} rows={rows.map((row, index) => index !== 0 ? row : {
      ...row, saved: { kind: 'picked-up', reportedStrokes: 7 },
    })} />);
    // A pickup has no net score, so there is nothing to add under it.
    expect(screen.queryByText(/^Net /)).not.toBeInTheDocument();
  });
  it('keeps missing allocation distinct from zero and labels plus-handicap strokes as given', () => {
    const input = props();
    render(<GroupHoleEntry {...input} rows={input.rows.slice(0, 2).map((row, index) => ({
      ...row, saved: { kind: 'strokes', strokes: 5 }, netGames: [{
        name: 'Fictional High/Low', strokesReceived: index === 0 ? null : -1,
      }],
    }))} />);
    expect(screen.getByText('Stroke allocation unavailable · Net unavailable')).toBeVisible();
    expect(screen.getByText('Net 6')).toBeVisible();
  });
  it('adds no net line for a golfer with no strokes on the hole, where net equals gross', () => {
    const input = props();
    render(<GroupHoleEntry {...input} rows={input.rows.slice(0, 1).map((row) => ({
      ...row, saved: { kind: 'strokes', strokes: 5 }, netGames: [{ name: 'Fictional High/Low', strokesReceived: 0 }],
    }))} />);
    expect(screen.queryByText(/Net 5|Receives 0/)).not.toBeInTheDocument();
  });
  it('fills only pristine blanks with each personal par in one keyboard-free action without saving', async () => {
    const input = props();
    const rows = input.rows.map((row, index) => ({ ...row, hole: { ...input.hole, par: index % 2 ? 3 : 5 } }));
    render(<ControlledEntry {...input} rows={rows} />);
    const button = screen.getByRole('button', { name: 'Par for blanks' });
    const lastInput = screen.getAllByRole('textbox').at(-1);
    expect(lastInput && lastInput.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(button);
    for (const row of rows.slice(0, 4)) {
      expect(input.onEdit).toHaveBeenCalledWith(row.playerId, String(row.hole.par));
      expect(screen.getByRole('textbox', { name: `${row.displayName} score` })).toHaveValue(String(row.hole.par));
    }
    expect(input.onSave).not.toHaveBeenCalled();
    expect(screen.getAllByRole('textbox').every((field) => field !== document.activeElement)).toBe(true);
    expect(button).toBeDisabled();
  });

  it('preserves saved scores, explicit clears and typed pickup exceptions when filling blanks', async () => {
    const input = props();
    const first = input.rows[0];
    if (!first) throw new Error('Missing fictional player.');
    const rows = [first, { ...first, playerId: 'fictional-saved', displayName: 'Fictional saved', saved: { kind: 'strokes', strokes: 6 } as const },
      { ...first, playerId: 'fictional-clear', displayName: 'Fictional clear',
        draft: { text: '', rawEdited: true, baseEtag: null, status: 'draft' } as const },
      { ...first, playerId: 'fictional-pickup', displayName: 'Fictional pickup',
        draft: { text: 'X7', rawEdited: true, baseEtag: null, status: 'draft' } as const }];
    render(<GroupHoleEntry {...input} rows={rows} />);
    await userEvent.click(screen.getByRole('button', { name: 'Par for blanks' }));
    expect(input.onEdit).toHaveBeenCalledExactlyOnceWith(first.playerId, String(input.hole.par));
    expect(screen.getByRole('textbox', { name: 'Fictional saved score' })).toHaveValue('6');
    expect(screen.getByRole('textbox', { name: 'Fictional clear score' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Fictional pickup score' })).toHaveValue('X7');
  });

  it.each(['busy', 'readOnly', 'conflict'] as const)('blocks bulk par during %s without losing the static action', async (state) => {
    const input = props();
    render(<GroupHoleEntry {...input} busy={state === 'busy'} readOnly={state === 'readOnly'}
      rows={input.rows.map((row, index) => state === 'conflict' && index === 0
        ? { ...row, draft: { text: '', baseEtag: null, status: 'conflict' } } : row)} />);
    const action = screen.getByRole('button', { name: 'Par for blanks' });
    expect(action).toBeVisible();
    expect(action).toBeDisabled();
    await userEvent.click(action);
    expect(input.onEdit).not.toHaveBeenCalled();
  });

  it('places saved gross progress after Course Handicap without changing draft badges or input focus', () => {
    const input = props();
    const player = input.rows[0];
    if (!player) throw new Error('Missing fictional golfer.');
    render(<GroupHoleEntry {...input} rows={[{ ...player,
      courseHandicap: { playerId: player.playerId, courseHandicap: 12 },
      strokesOff: 1,
      grossProgress: { holesScored: 6, toPar: 2 },
      draft: { text: '8', baseEtag: null, status: 'draft' },
    }]} />);
    const heading = screen.getByRole('heading', { level: 3 });
    expect(heading).toHaveTextContent(`${player.displayName} CH 12, SO 1 Thru 6 +2`);
    const handicap = heading.querySelector('.entry-handicap');
    const progress = within(heading).getByText('Thru 6 +2');
    expect((handicap?.compareDocumentPosition(progress) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(progress).toHaveClass('entry-gross-progress');
    expect(screen.getByText('Unsaved')).toBeVisible();
    expect(screen.getByRole('textbox')).toHaveValue('8');
    expect(screen.getByRole('textbox')).not.toHaveFocus();
  });
  it.each([
    { courseHandicap: 4, strokesOff: 1, expected: 'CH 4, SO 1', accessible: 'Strokes off the low player: 1' },
    { courseHandicap: 11, strokesOff: 8, expected: 'CH 11, SO 8', accessible: 'Strokes off the low player: 8' },
    { courseHandicap: 3, strokesOff: 0, expected: 'CH 3, SO 0', accessible: 'Strokes off the low player: 0' },
    { courseHandicap: null, strokesOff: null, expected: 'NH, SO —', accessible: 'Strokes off the low player unavailable' },
  ])('shows $expected in the generic name header without the old per-hole explanation', (sample) => {
    const input = props(), player = input.rows[0];
    if (!player) throw new Error('Missing fictional golfer.');
    render(<GroupHoleEntry {...input} rows={[{ ...player, strokesOff: sample.strokesOff,
      courseHandicap: sample.courseHandicap === null
        ? { playerId: player.playerId, courseHandicap: null, unavailableReason: 'missing-handicap-index' }
        : { playerId: player.playerId, courseHandicap: sample.courseHandicap },
    }]} />);
    const heading = screen.getByRole('heading', { level: 3 });
    expect(heading).toHaveTextContent(`${player.displayName} ${sample.expected}`);
    expect(within(heading).getByLabelText(sample.accessible)).toBeVisible();
    expect(screen.queryByText(/Churchie relative handicap|Relative strokes this hole/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveAccessibleName(`${player.displayName} score`);
    expect(input.onEdit).not.toHaveBeenCalled();
    expect(input.onSave).not.toHaveBeenCalled();
  });
  it.each([
    { courseHandicap: 0, expected: 'CH 0' },
    { courseHandicap: -2, expected: 'CH +2' },
    { courseHandicap: null, unavailableReason: 'missing-handicap-index', expected: 'NH' },
    { courseHandicap: null, unavailableReason: 'missing-tee-ratings', expected: 'CH —' },
    { courseHandicap: null, unavailableReason: 'uncaptured-handicap-index', expected: 'CH —' },
  ] as const)('labels $expected beside names without changing score-field accessibility', (sample) => {
    const { expected, ...handicap } = sample;
    const input = props();
    render(<GroupHoleEntry {...input} rows={input.rows.map((row) => ({
      ...row, courseHandicap: { playerId: row.playerId, ...handicap },
    }))} />);
    const player = input.rows[0];
    if (!player) throw new Error('Missing fictional golfer.');
    const entry = screen.getByRole('article', { name: `${player.displayName} scorecard` });
    expect(within(entry).getByRole('heading', { level: 3 })).toHaveTextContent(`${player.displayName} ${expected}`);
    expect(within(entry).getByRole('textbox')).toHaveAccessibleName(`${player.displayName} score`);
    expect(input.onEdit).not.toHaveBeenCalled();
  });
  it('places Refresh after the only save action without submitting, including readonly and busy states', async () => {
    const input = props();
    const view = render(<GroupHoleEntry {...input} />);
    const save = screen.getByRole('button', { name: 'Save & Next Hole' });
    const refresh = screen.getByRole('button', { name: 'Refresh saved round' });
    expect(refresh.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(save.closest('.group-save-actions')).toContainElement(refresh);
    expect(save.compareDocumentPosition(refresh) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    await userEvent.click(refresh);
    expect(input.onRefresh).toHaveBeenCalledOnce();
    expect(input.onSave).not.toHaveBeenCalled();
    view.rerender(<GroupHoleEntry {...input} readOnly />);
    expect(save).toBeDisabled();
    expect(refresh).toBeEnabled();
    view.rerender(<GroupHoleEntry {...input} busy />);
    expect(refresh).toBeDisabled();
    await userEvent.click(refresh);
    expect(input.onRefresh).toHaveBeenCalledOnce();
  });
  it('uses accessible compact feedback for idle, draft, working and saved states', () => {
    const input = props();
    const view = render(<GroupHoleEntry {...input} />);
    const feedback = screen.getByRole('status', { name: 'No unsaved scores' });
    expect(feedback).toHaveAttribute('aria-live', 'polite');
    expect(feedback).toHaveAttribute('data-state', 'idle');
    view.rerender(<GroupHoleEntry {...input} unsavedCount={1} />);
    expect(feedback).toHaveAttribute('data-state', 'unsaved');
    expect(feedback).toHaveAttribute('aria-label', '1 unsaved score');
    view.rerender(<GroupHoleEntry {...input} busy />);
    expect(feedback).toHaveAttribute('data-state', 'working');
    view.rerender(<GroupHoleEntry {...input} feedbackState="saved" />);
    expect(feedback).toHaveAttribute('aria-label', 'Scores saved');
    expect(screen.queryByText('Ready for scores')).not.toBeInTheDocument();
  });
  it('reserves the count and discard action, keeps readonly drafts discardable, and blocks discard while saving', async () => {
    const input = props();
    const view = render(<GroupHoleEntry {...input} />);
    const discard = screen.getByRole('button', { name: 'Discard unsaved scores' });
    expect(screen.getByRole('status', { name: 'No unsaved scores' })).toBeVisible();
    expect(discard).toBeDisabled();
    expect(discard.closest('.group-save-actions')).toContainElement(screen.getByRole('button', { name: 'Save & Next Hole' }));
    view.rerender(<GroupHoleEntry {...input} unsavedCount={1} readOnly />);
    expect(screen.getByRole('status', { name: '1 unsaved score' })).toBeVisible();
    expect(discard).toBeEnabled();
    await userEvent.click(discard);
    expect(input.onDiscardAll).toHaveBeenCalledOnce();
    expect(input.onSave).not.toHaveBeenCalled();
    view.rerender(<GroupHoleEntry {...input} unsavedCount={1} busy />);
    expect(discard).toBeDisabled();
  });
  it('wraps both hole arrows without saving or treating the end as a pending request', async () => {
    const input = props();
    const last = input.layout.at(-1);
    if (!last) throw new Error('Missing fictional last hole.');
    const view = render(<GroupHoleEntry {...input} />);
    await userEvent.click(screen.getByRole('button', { name: 'Previous hole' }));
    expect(input.onHoleChange).toHaveBeenLastCalledWith(last.number);
    view.rerender(<GroupHoleEntry {...input} hole={last} />);
    expect(screen.getByRole('button', { name: 'Next hole' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next hole' }));
    expect(input.onHoleChange).toHaveBeenLastCalledWith(input.hole.number);
    expect(input.onSave).not.toHaveBeenCalled();
  });
  it('uses each golfer’s own hole par for blank nudges and quick scores without autosaving', async () => {
    const input = props();
    const rows = input.rows.map((row, index) => ({ ...row,
      hole: { ...input.hole, par: index === 0 ? 5 : 3, length: 210, allocation: 9 },
      teeLabel: index === 0 ? 'Fictional Gold / Personal category' : 'Fictional Teal / Default category',
    }));
    const first = rows[0];
    if (!first) throw new Error('Missing fictional golfer.');
    const { rerender } = render(<GroupHoleEntry {...input} rows={rows} />);
    const user = setupUser();
    expect(screen.queryByText('Par 4 · 100 yards · Stroke index 1')).not.toBeInTheDocument();
    expect(screen.getByText('Fictional Gold / Personal category · Par 5 · 210 yards · Stroke index 9')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Increase score for Fictional Player 1' }));
    expect(input.onEdit).toHaveBeenLastCalledWith(first.playerId, '5');
    await user.click(screen.getByRole('button', { name: 'Decrease score for Fictional Player 2' }));
    expect(input.onEdit).toHaveBeenLastCalledWith(rows[1]?.playerId, '3');
    rerender(<GroupHoleEntry {...input} rows={[first]} />);
    expect(screen.getByRole('button', { name: 'Par: 5 strokes for Fictional Player 1' })).toHaveTextContent('Par');
    expect(screen.queryByRole('button', { name: /: 3 strokes for Fictional Player 1$/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Bogey: 6 strokes for Fictional Player 1' }));
    expect(input.onEdit).toHaveBeenLastCalledWith(first.playerId, '6');
    expect(input.onSave).not.toHaveBeenCalled();
  });
  it('supports SSR with blank boxes, one form and no more than four player rows, without auto-par', () => {
    const input = props();
    const markup = renderToStaticMarkup(<GroupHoleEntry {...input} />);
    expect(markup).toContain('Save &amp; Next Hole');
    render(<GroupHoleEntry {...input} rows={[...input.rows, ...input.rows]} />);
    expect(screen.getAllByRole('textbox')).toHaveLength(4);
    expect(screen.getAllByRole('form')).toHaveLength(1);
    expect(input.onEdit).not.toHaveBeenCalled();
    for (const field of screen.getAllByRole('textbox')) expect(field).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Previous hole' })).toBeEnabled();
    expect(screen.getByText('Par 4 · 100 yards · Stroke index 1')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Decrease score for Fictional Player 1' })).toBeEnabled();
    expect(screen.queryByText(/Other options|Number = strokes|Clear to unplayed|DNF for|Request ID|Base revision/)).not.toBeInTheDocument();
    // Every golfer gets Birdie, Par, Bogey and Double, and none is chosen for them.
    expect(screen.getAllByRole('button', { name: /^Par: 4 strokes for/ })).toHaveLength(4);
    for (const quick of screen.getAllByRole('button', { name: / strokes for / })) {
      expect(quick).toHaveAttribute('aria-pressed', 'false');
    }
    expect(screen.queryByText(/Saved:/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Save & Next Hole' })).toHaveLength(1);
  });
  it('keeps quick scores and the X button explicit, with +/- retaining the X7 disposition', async () => {
    const input = props();
    const first = input.rows[0];
    if (!first) throw new Error('Missing fictional row');
    const { rerender } = render(<GroupHoleEntry {...input} rows={[first]} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Par: 4 strokes for Fictional Player 1' }));
    expect(input.onEdit).toHaveBeenLastCalledWith(first.playerId, '4');
    rerender(<GroupHoleEntry {...input} rows={[{ ...first, draft: { text: 'X7', baseEtag: null, status: 'draft' } }]} />);
    expect(screen.getByRole('textbox', { name: 'Fictional Player 1 score' })).toHaveValue('X7');
    expect(screen.getByRole('button', { name: 'Pickup X for Fictional Player 1' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Decrease score for Fictional Player 1' }));
    expect(input.onEdit).toHaveBeenLastCalledWith(first.playerId, 'X6');
    await user.click(screen.getByRole('button', { name: 'Increase score for Fictional Player 1' }));
    expect(input.onEdit).toHaveBeenLastCalledWith(first.playerId, 'X8');
    await user.click(screen.getByRole('button', { name: 'Pickup X for Fictional Player 1' }));
    expect(input.onEdit).toHaveBeenLastCalledWith(first.playerId, '7');
  });
  it('moves Enter between score boxes without submitting, then focuses the explicit group action; buttons retain Enter/Space activation', async () => {
    const input = props();
    render(<ControlledEntry {...input} />);
    const user = setupUser();
    const field = screen.getByRole('textbox', { name: 'Fictional Player 1 score' });
    await user.click(field);
    expect(field).toHaveFocus();
    await user.keyboard('4{Enter}');
    expect(screen.getByRole('textbox', { name: 'Fictional Player 2 score' })).toHaveFocus();
    expect(input.onSave).not.toHaveBeenCalled();
    await user.keyboard('4{Enter}4{Enter}4{Enter}');
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).toHaveFocus();
    expect(input.onSave).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(input.onSave).toHaveBeenCalledWith();
    await user.click(screen.getByRole('button', { name: 'Next hole' }));
    expect(input.onHoleChange).toHaveBeenCalledWith(2);
    expect(input.onSave).toHaveBeenCalledOnce();
    screen.getByRole('button', { name: 'Refresh saved round' }).focus();
    await user.keyboard(' ');
    expect(input.onRefresh).toHaveBeenCalledOnce();
    expect(input.onSave).toHaveBeenCalledOnce();
  });
  it.each([3, 4, 5])('seeds blank +/- at par %i only on the first explicit tap, then adjusts normally', (par) => {
    const input = props();
    render(<ControlledEntry {...input} hole={{ ...input.hole, par }} />);
    expect(fields()[0]).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Increase score for Fictional Player 1' }));
    expect(fields()[0]).toHaveValue(String(par));
    fireEvent.click(screen.getByRole('button', { name: 'Increase score for Fictional Player 1' }));
    expect(fields()[0]).toHaveValue(String(par + 1));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease score for Fictional Player 2' }));
    expect(fields()[1]).toHaveValue(String(par));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease score for Fictional Player 2' }));
    expect(fields()[1]).toHaveValue(String(par - 1));
    expect(input.onSave).not.toHaveBeenCalled();
  });
  it.each(['X', 'DNF', 'oops', '0', String(maximumExactHoleStrokes + 1)])('does not seed nonblank %s', (text) => {
    const input = props();
    render(<GroupHoleEntry {...input} rows={input.rows.map((row) => ({ ...row, draft: { text, baseEtag: null, status: 'draft' } }))} />);
    expect(screen.getByRole('button', { name: 'Increase score for Fictional Player 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decrease score for Fictional Player 1' })).toBeDisabled();
    expect(input.onEdit).not.toHaveBeenCalled();
  });
  it.each(['', 'X'])('preserves exact numeric bounds for %s strokes', (prefix) => {
    const input = props();
    const first = input.rows[0];
    if (!first) throw new Error('Missing fictional row');
    const { rerender } = render(<GroupHoleEntry {...input} rows={[{ ...first, draft: { text: `${prefix}1`, baseEtag: null, status: 'draft' } }]} />);
    expect(screen.getByRole('button', { name: /Decrease score/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Increase score/ }));
    expect(input.onEdit).toHaveBeenLastCalledWith(first.playerId, `${prefix}2`);
    rerender(<GroupHoleEntry {...input} rows={[{ ...first, draft: { text: `${prefix}${String(maximumExactHoleStrokes)}`, baseEtag: null, status: 'draft' } }]} />);
    expect(screen.getByRole('button', { name: /Increase score/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Decrease score/ }));
    expect(input.onEdit).toHaveBeenLastCalledWith(first.playerId, `${prefix}${String(maximumExactHoleStrokes - 1)}`);
  });
  it.each(['10', '12'])('waits after the last digit of %s, then focuses the next blank without saving', (text) => {
    vi.useFakeTimers();
    const input = props();
    render(<ControlledEntry {...input} />);
    const first = typeScore(0, text.slice(0, 1));
    pause(600);
    expect(first).toHaveFocus();
    fireEvent.change(first, { target: { value: text } });
    pause(600);
    expect(first).toHaveFocus();
    expect(first).toHaveValue(text);
    pause(300);
    expect(fields()[1]).toHaveFocus();
    expect(input.onSave).not.toHaveBeenCalled();
    expect(input.onHoleChange).not.toHaveBeenCalled();
    expect(input.onEdit).toHaveBeenCalledTimes(2);
  });
  it('skips saved and draft entries including pickup/DNF, wrapping to earlier blanks', () => {
    vi.useFakeTimers();
    const input = props();
    const { rerender } = render(<ControlledEntry {...input} rows={input.rows.map((row, index) => index === 1
      ? { ...row, saved: { kind: 'strokes', strokes: 5 } } : index === 2
        ? { ...row, draft: { text: 'X', baseEtag: null, status: 'draft' } } : row)} />);
    typeScore(0, '4');
    pause();
    expect(fields()[3]).toHaveFocus();
    rerender(<ControlledEntry {...input} rows={input.rows.map((row, index) => index === 0
      ? { ...row, saved: { kind: 'strokes', strokes: 5 } } : index === 2
        ? { ...row, draft: { text: 'DNF', baseEtag: null, status: 'draft' } } : row)} />);
    typeScore(3, '6');
    pause();
    expect(fields()[1]).toHaveFocus();
  });
  it('focuses Save without activating when no blank remains, also for immediate Enter', () => {
    vi.useFakeTimers();
    const input = props();
    render(<ControlledEntry {...input} rows={input.rows.map((row, index) => index === 0 ? row
      : { ...row, saved: { kind: 'strokes', strokes: 5 } })} />);
    const first = typeScore(0, '4');
    pause();
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).toHaveFocus();
    first.focus();
    fireEvent.keyDown(first, { key: 'Enter' });
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).toHaveFocus();
    expect(input.onSave).not.toHaveBeenCalled();
  });
  it.each(['blur', 'navigation', 'invalid', 'clear', 'composition', 'unmount', 'busy', 'readOnly', 'hole', 'group', 'conflict', 'external-value'])(
    'cancels pending focus on %s and does not steal focus after the context returns', (reason) => {
      vi.useFakeTimers();
      const input = props();
      const { rerender, unmount } = render(reason === 'external-value' ? <GroupHoleEntry {...input} /> : <ControlledEntry {...input} />);
      const first = typeScore(0, '4');
      if (reason === 'blur') { fields()[2]?.focus(); first.focus(); }
      if (reason === 'navigation') fireEvent.keyDown(first, { key: 'ArrowLeft' });
      if (reason === 'invalid' || reason === 'clear') fireEvent.change(first, { target: { value: reason === 'clear' ? '' : '0' } });
      if (reason === 'composition') {
        fireEvent.compositionStart(first);
        fireEvent.change(first, { target: { value: '12' } });
        fireEvent.keyDown(first, { key: 'Enter', isComposing: true });
        fireEvent.compositionEnd(first);
      }
      if (reason === 'unmount') unmount();
      if (reason === 'busy' || reason === 'readOnly') {
        rerender(<ControlledEntry {...input} busy={reason === 'busy'} readOnly={reason === 'readOnly'} />);
        rerender(<ControlledEntry {...input} />);
      }
      if (reason === 'hole' || reason === 'group') {
        rerender(<ControlledEntry {...input} groupNumber={reason === 'group' ? 2 : 1}
          hole={{ ...input.hole, number: reason === 'hole' ? 2 : 1 }} />);
        rerender(<ControlledEntry {...input} />);
      }
      if (reason === 'conflict' || reason === 'external-value') {
        const updated: GroupHoleEntryProps = { ...input, rows: input.rows.map((row, index) => index === 0
          ? { ...row, draft: { text: reason === 'conflict' ? '4' : '5', baseEtag: null, status: reason === 'conflict' ? 'conflict' : 'draft' } } : row) };
        rerender(reason === 'external-value' ? <GroupHoleEntry {...updated} /> : <ControlledEntry {...updated} />);
      }
      pause();
      if (reason !== 'unmount') expect(first).toHaveFocus();
      if (reason === 'conflict') {
        fireEvent.keyDown(first, { key: 'Enter' });
        expect(first).toHaveFocus();
      }
      expect(input.onSave).not.toHaveBeenCalled();
    },
  );
  it('does not move for invalid/conflicting Enter or button edits, and preserves focus/caret on unchanged renders', () => {
    vi.useFakeTimers();
    const input = props();
    const { rerender } = render(<ControlledEntry {...input} />);
    const first = typeScore(0, '0');
    fireEvent.keyDown(first, { key: 'Enter' });
    pause();
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(first, { target: { value: '12' } });
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    if (!(first instanceof HTMLInputElement)) throw new Error('Missing input');
    first.setSelectionRange(1, 1);
    rerender(<ControlledEntry {...input} rows={[...input.rows]} />);
    pause();
    expect(first).toHaveFocus();
    expect(first.selectionStart).toBe(1);
    for (const name of ['Increase score', 'Decrease score', 'Pickup X']) {
      const button = screen.getByRole('button', { name: `${name} for Fictional Player 1` });
      button.focus();
      fireEvent.click(button);
      pause();
      expect(button).toHaveFocus();
    }
    expect(input.onSave).not.toHaveBeenCalled();
  });
  it('uses current draft/saved values when selecting a blank and keeps unchanged polls from resetting the typing pause', () => {
    vi.useFakeTimers();
    const input = props();
    const { rerender } = render(<ControlledEntry {...input} />);
    typeScore(1, '8');
    typeScore(0, '4');
    pause(500);
    rerender(<ControlledEntry {...input} rows={input.rows.map((row, index) => index === 2
      ? { ...row, saved: { kind: 'picked-up', reportedStrokes: 7 } } : { ...row })} />);
    pause(400);
    expect(fields()[3]).toHaveFocus();
    expect(fields()[1]).toHaveValue('8');
    expect(fields()[2]).toHaveValue('X7');
    expect(input.onEdit).toHaveBeenCalledTimes(2);
  });
  it('keeps quick scores and repeated blank-seeded button adjustments focused without scheduling movement', () => {
    vi.useFakeTimers();
    const input = props();
    render(<ControlledEntry {...input} rows={input.rows.slice(0, 1)} />);
    const increase = screen.getByRole('button', { name: /Increase score/ });
    increase.focus();
    fireEvent.click(increase);
    pause();
    expect(increase).toHaveFocus();
    fireEvent.click(increase);
    pause();
    expect(increase).toHaveFocus();
    expect(fields()[0]).toHaveValue('5');
    const quick = screen.getByRole('button', { name: 'Par: 4 strokes for Fictional Player 1' });
    quick.focus();
    fireEvent.click(quick);
    pause();
    expect(quick).toHaveFocus();
    expect(fields()[0]).toHaveValue('4');
    expect(input.onSave).not.toHaveBeenCalled();
  });
  it('makes archived data read-only while allowing view navigation and displays explicit review states', () => {
    const input = props();
    const first = input.rows[0];
    if (!first) throw new Error('Missing fictional row');
    render(<GroupHoleEntry {...input} readOnly rows={[{
      ...first, saved: { kind: 'strokes', strokes: 8 },
      draft: { text: 'X7', baseEtag: null, status: 'conflict', conflictAt: 0 }, canReview: false,
    }, ...input.rows.slice(1)]} />);
    expect(screen.getByRole('textbox', { name: 'Fictional Player 1 score' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save & Next Hole' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next hole' })).toBeEnabled();
    const row = within(screen.getByRole('article', { name: 'Fictional Player 1 scorecard' }));
    expect(row.getByText('Conflict — review')).toBeVisible();
    expect(row.getByRole('button', { name: 'Review my value for Fictional Player 1' })).toBeDisabled();
    expect(row.getByText(/Saved: 8 strokes · Intended: X7/)).toBeVisible();
  });
});

describe('per-hole stroke indicator in group entry', () => {
  it('marks each golfer getting strokes on the hole beside their name, and lists games that disagree', () => {
    const input = props();
    const [first, second, ...rest] = input.rows;
    if (!first || !second) throw new Error('Missing fictional rows');
    render(<GroupHoleEntry {...input} rows={[
      { ...first, holeStrokes: { kind: 'same', strokes: 1 } },
      { ...second, holeStrokes: { kind: 'per-game', games: [{ name: 'Fictional Skins', strokes: 1 }, { name: 'Fictional Nines', strokes: 0 }] } },
      ...rest,
    ]} />);
    const firstCard = screen.getByRole('article', { name: `${first.displayName} scorecard` });
    expect(within(within(firstCard).getByRole('heading')).getByRole('img', { name: 'Receives 1 stroke on this hole' })).toHaveTextContent('●');
    const secondCard = screen.getByRole('article', { name: `${second.displayName} scorecard` });
    expect(within(secondCard).getByText('Strokes this hole: Fictional Skins 1 · Fictional Nines 0')).toBeVisible();
    expect(within(secondCard).queryByRole('img', { name: /on this hole/ })).toBeNull();
  });
});

describe('closed KP in score entry', () => {
  /** A par 3 with KP enabled for the round; only the closed flag and reopen right vary. */
  function kpHole(kpClosed: boolean, kpReopenable?: boolean) {
    const optional = kpReopenable === undefined ? {} : { kpReopenable };
    return render(<GroupHoleEntry {...props()} kpEligible kpClosed={kpClosed} onKpEdit={vi.fn()} {...optional} />);
  }
  it('says KP is closed and where to reopen it, for someone who may', () => {
    kpHole(true, true);
    expect(screen.getByRole('button', { name: /^KP · / })).toBeDisabled();
    expect(screen.getByText('KP entries are closed. Reopen them on the KP screen.')).toBeVisible();
  });
  it('points other scorers to the organizer', () => {
    kpHole(true);
    expect(screen.getByText('KP entries are closed. Ask the organizer to reopen them.')).toBeVisible();
  });
  it('shows no closed notice while KP is open', () => {
    kpHole(false, true);
    expect(screen.getByRole('button', { name: /^KP · / })).toBeEnabled();
    expect(screen.queryByText(/KP entries are closed/)).toBeNull();
  });
});

