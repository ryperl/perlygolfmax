import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fictionalId, fictionalPlayers, fictionalProfile, fictionalSetup } from '../../client/catalog.test-support';
import { QuickSetupFields } from './QuickSetupFields';
import type { EventSetupInput } from '../../domain/setup';

function Fixture() {
  const [draft, setDraft] = useState({ ...fictionalSetup, allowPerGolferTees: true });
  return <QuickSetupFields draft={draft} courses={[]} players={[
    ...fictionalPlayers.map((player, index) => ({ id: player.id, displayName: player.displayName,
      ...(index === 2 ? {} : { handicapIndexValue: index === 0 ? '+4.0' : index === 3 ? 'invalid' : '0' }) })),
    { id: fictionalId(5), displayName: 'Fictional fifth golfer', handicapIndexValue: null },
  ]} profiles={[fictionalProfile, { ...fictionalProfile, id: 905, name: 'Fictional incompatible', holes: [], holeCount: 18 }]}
    full locked={false} disabled={false} onChange={(value) => { setDraft({ ...value, allowPerGolferTees: value.allowPerGolferTees ?? false }); }} />;
}

describe('Quick round saved course', () => {
  it('keeps a saved course the list no longer offers, and restores its saved version when picked again', () => {
    const round = fictionalSetup.rounds[0];
    if (!round) throw new Error('Missing fictional round.');
    const saved = { id: round.courseId, name: 'Fictional Retired Course', versionId: round.courseVersionId };
    const active = { id: 'ghin:902:905', name: 'Fictional Active Course', latestVersionId: 'b'.repeat(64) };
    const changed = vi.fn<(value: EventSetupInput) => void>();
    function Retained() {
      const [draft, setDraft] = useState<EventSetupInput>(fictionalSetup);
      return <QuickSetupFields draft={draft} courses={[active]} savedCourse={saved} players={fictionalPlayers}
        profiles={[fictionalProfile]} full locked={false} disabled={false} part="course"
        onChange={(value) => { setDraft(value); changed(value); }} />;
    }
    render(<Retained />);
    const course = screen.getByRole('combobox', { name: 'Course' });
    expect(course).toHaveValue(saved.id);
    expect(within(course).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['Choose a saved course', 'Fictional Retired Course (saved course)', active.name]);
    fireEvent.change(course, { target: { value: active.id } });
    fireEvent.change(course, { target: { value: saved.id } });
    expect(changed.mock.lastCall?.[0].rounds[0]).toMatchObject({ courseId: saved.id, courseVersionId: saved.versionId });
  });
});

describe('Quick round setup selections', () => {
  it('fills one compact group up to four and automatically handles fifteen golfers without reshuffling saved peers on an explicit split', () => {
    const changed = vi.fn<(value: EventSetupInput) => void>();
    const players = Array.from({ length: 15 }, (_, index) => ({
      id: fictionalId(index + 1), displayName: `Fictional golfer ${String(index + 1)}`, handicapIndexValue: '0',
    }));
    function Fifteen() {
      const [draft, setDraft] = useState<EventSetupInput>({ ...fictionalSetup, playerIds: [],
        rounds: fictionalSetup.rounds.map((round) => ({ ...round, groups: [] })) });
      return <QuickSetupFields draft={draft} courses={[]} players={players} profiles={[fictionalProfile]}
        full={false} locked={false} disabled={false} onChange={(value) => { setDraft(value); changed(value); }} />;
    }
    render(<Fifteen />);
    fireEvent.click(screen.getByRole('button', { name: 'Add golfers' }));
    for (const player of players) fireEvent.click(screen.getByLabelText(player.displayName, { exact: true }));
    const groups = changed.mock.lastCall?.[0].rounds[0]?.groups;
    expect(groups?.map((group) => group.playerIds.length)).toEqual([4, 4, 4, 3]);
    expect(groups?.[0]?.playerIds).toEqual(players.slice(0, 4).map((player) => player.id));
    expect(screen.queryByLabelText('Fictional golfer 1 group')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done choosing golfers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Group 1' }));
    fireEvent.change(screen.getByLabelText('Fictional golfer 1 group'), { target: { value: '5' } });
    const split = changed.mock.lastCall?.[0].rounds[0]?.groups;
    expect(split?.[0]?.playerIds).toEqual(players.slice(1, 4).map((player) => player.id));
    expect(split?.slice(1, 4)).toEqual(groups?.slice(1, 4));
    expect(split?.[4]).toMatchObject({ number: 5, playerIds: [fictionalId(1)], startingHole: 1 });
    expect(changed.mock.lastCall?.[0].playerIds).toEqual(players.map((player) => player.id));
  });
  it('supports back/front nine in compact setup and restores the complete layout', () => {
    const profile = { ...fictionalProfile, holeCount: 18, holes: [...fictionalProfile.holes,
      ...fictionalProfile.holes.map((hole) => ({ ...hole, number: hole.number + 9, sourceId: hole.sourceId + 9, allocation: hole.allocation + 9 }))] };
    const changed = vi.fn<(value: EventSetupInput) => void>();
    function NineFixture() {
      const [draft, setDraft] = useState<EventSetupInput>(fictionalSetup);
      return <QuickSetupFields draft={draft} courses={[]} players={fictionalPlayers} profiles={[profile]}
        full={false} locked={false} disabled={false} onChange={(value) => { setDraft(value); changed(value); }} />;
    }
    render(<NineFixture />);
    expect(screen.getByLabelText('Group 1 starting hole')).toBeVisible();
    expect(screen.queryByLabelText('Fictional Player 1 group')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Round holes'), { target: { value: 'back' } });
    expect(changed.mock.lastCall?.[0].rounds[0]).toMatchObject({ roundSide: 'back', groups: [{ startingHole: 10 }] });
    expect(within(screen.getByLabelText('Group 1 starting hole')).getAllByRole('option')).toHaveLength(9);
    fireEvent.change(screen.getByLabelText('Round holes'), { target: { value: 'front' } });
    expect(screen.getByLabelText('Group 1 starting hole')).toHaveValue('1');
    fireEvent.change(screen.getByLabelText('Round holes'), { target: { value: 'full' } });
    expect(within(screen.getByLabelText('Group 1 starting hole')).getAllByRole('option')).toHaveLength(18);
  });
  it('edits a shotgun start without opening the roster editor, retains invalid drafts and respects score locks', () => {
    const changed = vi.fn<(value: EventSetupInput) => void>();
    const props = { draft: fictionalSetup, courses: [], players: fictionalPlayers, profiles: [fictionalProfile],
      full: false, locked: false, disabled: false, onChange: changed };
    const view = render(<QuickSetupFields {...props} />);
    const start = screen.getByLabelText('Group 1 starting hole');
    expect(start).toBeVisible();
    fireEvent.change(start, { target: { value: '7' } });
    expect(changed.mock.lastCall?.[0].rounds[0]?.groups[0]?.startingHole).toBe(7);
    const invalid = { ...fictionalSetup, rounds: fictionalSetup.rounds.map((round) => ({
      ...round, groups: round.groups.map((group) => ({ ...group, startingHole: 18 })),
    })) };
    view.rerender(<QuickSetupFields {...props} draft={invalid} />);
    expect(start).toHaveValue('18');
    expect(within(start).getByRole('option', { name: /18.*unavailable/i })).toBeInTheDocument();
    view.rerender(<QuickSetupFields {...props} locked />);
    expect(start).toBeDisabled();
    view.rerender(<QuickSetupFields {...props} disabled />);
    expect(start).toBeDisabled();
  });
  it('sorts golfer choices by surname before paging without changing assignment identities', () => {
    const players = Array.from({ length: 25 }, (_, index) => ({
      id: fictionalId(index + 1), displayName: index === 24 ? 'Zoe Adams' : `Fictional Zulu${String(index).padStart(2, '0')}`,
      handicapIndexValue: null,
    }));
    const changed = vi.fn();
    render(<QuickSetupFields draft={{ ...fictionalSetup, playerIds: [], rounds: fictionalSetup.rounds.map((round) => ({ ...round, groups: [] })) }}
      courses={[]} players={players} profiles={[fictionalProfile]} full={false} locked={false} disabled={false} onChange={changed} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add golfers' }));
    expect(screen.getAllByRole('checkbox')[0]).toHaveAccessibleName('Zoe Adams');
    fireEvent.click(screen.getByLabelText('Zoe Adams'));
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ playerIds: [fictionalId(25)] }));
    fireEvent.click(screen.getByRole('button', { name: 'Next golfers' }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByRole('checkbox')).toHaveAccessibleName('Fictional Zulu23');
  });
  it('retains selected golfers through search and refuses overfull groups without losing assignments', () => {
    render(<Fixture />);
    fireEvent.click(screen.getByRole('button', { name: 'Add golfers' }));
    fireEvent.click(screen.getByLabelText('Fictional fifth golfer', { exact: true }));
    expect(screen.queryByLabelText('Fictional fifth golfer group')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Group 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Group 2' }));
    fireEvent.change(screen.getByLabelText('Fictional fifth golfer group'), { target: { value: '1' } });
    expect(screen.getByRole('alert')).toHaveTextContent('at most four');
    expect(screen.getByLabelText('Fictional fifth golfer group')).toHaveValue('2');
    const first = screen.getByRole('region', { name: 'Group 1' });
    expect(within(first).getAllByRole('button', { name: /Remove/ })).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('Find saved golfers'), { target: { value: 'fifth' } });
    expect(screen.queryByLabelText('Fictional Player 1', { exact: true })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Fictional Player 1 group')).toHaveValue('1');
    fireEvent.change(screen.getByLabelText('Find saved golfers'), { target: { value: '' } });
    expect(screen.getByLabelText('Fictional Player 1', { exact: true })).toBeChecked();
    expect(screen.getByLabelText('Course handicap: +2')).toHaveTextContent('CH +2');
    expect(screen.getByLabelText('Course handicap: 0')).toHaveTextContent('CH 0');
    expect(screen.getByLabelText('No captured Handicap Index')).toHaveTextContent('NH');
    expect(screen.getAllByLabelText('Course handicap unavailable')).toHaveLength(2);
    expect(within(screen.getByLabelText('Fictional Player 1 tee')).queryByRole('option', { name: /incompatible/ })).not.toBeInTheDocument();
  });

  it('uses one required name in compact setup and writes it to both identities without resetting other fields', () => {
    const changed = vi.fn();
    render(<QuickSetupFields draft={fictionalSetup} courses={[]} players={fictionalPlayers} profiles={[fictionalProfile]}
      full={false} locked={false} disabled={false} onChange={changed} />);
    const name = screen.getByLabelText('Round / event name');
    expect(name).toBeRequired();
    expect(screen.queryByLabelText('Round name')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Event name')).not.toBeInTheDocument();
    fireEvent.change(name, { target: { value: 'Fictional Friday golf' } });
    expect(changed).toHaveBeenLastCalledWith({ ...fictionalSetup, name: 'Fictional Friday golf',
      rounds: fictionalSetup.rounds.map((round) => ({ ...round, name: 'Fictional Friday golf' })) });
  });

  it('preserves a scored round name when its separate event scheduling name is changed', () => {
    const changed = vi.fn();
    render(<QuickSetupFields draft={fictionalSetup} courses={[]} players={fictionalPlayers} profiles={[fictionalProfile]}
      full locked disabled={false} onChange={changed} />);
    fireEvent.change(screen.getByLabelText('Event name'), { target: { value: 'Fictional renamed event' } });
    expect(changed.mock.lastCall?.[0]).toMatchObject({ name: 'Fictional renamed event', rounds: [{ name: fictionalSetup.rounds[0]?.name }] });
    expect(screen.getByRole('button', { name: 'Add golfers' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit Group 1' })).toBeDisabled();
  });
});
