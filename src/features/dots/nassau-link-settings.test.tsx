import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DotsPlayingGroupSelect, DotsSettings } from './DotsSettings';
import type { DotsSetupDraft } from './DotsSettings';
import { dotsFixture } from './dots.test-support';
import type { NassauGameDefinition, NassauVariant } from '../../domain/nassau';
import { strokeGameId } from '../../domain/stroke-games.test-support';
import { dotsModeRadio } from '../../test/dots-mode';

/** A fictional Nassau of the given format for the first golfers of a playing group. */
function nassauFor(variant: NassauVariant, ids: readonly string[]): NassauGameDefinition {
  const [a = '', b = '', c = '', d = ''] = ids;
  const sides: Record<NassauVariant, readonly (readonly string[])[]> = {
    'singles': [[a], [b]], 'three-way': [[a], [b], [c]], 'one-v-two': [[a], [b, c]],
    'two-v-two-best-ball': [[a, b], [c, d]], 'two-v-two-aggregate': [[a, b], [c, d]],
  };
  return { id: strokeGameId(995), name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'net', groupNumber: 1,
    variant, sides: sides[variant].map((playerIds, index) => ({ id: strokeGameId(996 + index),
      name: `Side ${String(index + 1)}`, playerIds })),
    stakes: { currency: 'USD', frontMinor: 500, backMinor: 500, overallMinor: 1000 }, automaticPresses: false };
}

/** Dots setup for a saved group, with a Nassau in it; keeps the draft as a real form would. */
function renderEditor(variant: NassauVariant, initial: DotsSetupDraft = {}, groupSize = 4) {
  const f = dotsFixture();
  const group = f.ids.slice(0, groupSize);
  const nassau = nassauFor(variant, group);
  const changes = vi.fn<(patch: DotsSetupDraft) => void>();
  function Editor() {
    const [draft, setDraft] = useState<DotsSetupDraft>({ groupNumber: 1, dotsPlayers: group, dotsPlayerIds: group,
      dotsMode: 'linked', ...initial });
    return <DotsSettings draft={draft} groups={[{ number: 1, playerIds: group }]} players={f.round.cards} wolves={[]}
      nassaus={[nassau]} nassauLinkSupported manualSweepSupported individualPlayerCounts={[1, 2, 3, 4]}
      onChange={(patch) => { setDraft((current) => ({ ...current, ...patch })); changes(patch); }} />;
  }
  render(<Editor />);
  return { changes, nassau, group };
}

const withAssassinAndSweep: DotsSetupDraft = {
  dotsSpecials: [{ kind: 'birdie', units: 1 }, { kind: 'assassin', units: 1 }, { kind: 'sweep', units: 1 }],
};

describe('Dots linked to a Nassau setup', () => {
  it('drops Assassin and makes Sweep manual when a singles Nassau is chosen', () => {
    const { changes, nassau, group } = renderEditor('singles', withAssassinAndSweep);
    fireEvent.change(screen.getByLabelText('Linked game'), { target: { value: nassau.id } });
    expect(changes.mock.lastCall?.[0]).toEqual({ linkedGameId: nassau.id, nassauDotPrice: { kind: 'half-front' },
      dotsPlayers: group.slice(0, 2), dotsPlayerIds: group.slice(0, 2),
      dotsSpecials: [{ kind: 'birdie', units: 1 }, { kind: 'sweep', units: 1 }],
      dotsSweepRule: 'manual-v1', dotsLegacySweep: false });
    expect(screen.getByRole('checkbox', { name: /^Assassin/u })).toBeDisabled();
  });

  it('clears the Nassau link when the mode changes, so linking again restores its price and golfers', () => {
    const { changes, nassau, group } = renderEditor('singles');
    const picker = () => screen.getByLabelText<HTMLSelectElement>('Linked game');
    fireEvent.change(picker(), { target: { value: nassau.id } });
    fireEvent.click(dotsModeRadio('individual'));
    expect(changes.mock.lastCall?.[0]).toMatchObject({ linkedGameId: '', nassauDotPrice: undefined,
      dotsPlayerIds: group });
    fireEvent.click(dotsModeRadio('linked'));
    expect(picker().value).toBe('');
    expect(screen.queryByRole('radiogroup', { name: 'Price per dot' })).toBeNull();
    fireEvent.change(picker(), { target: { value: nassau.id } });
    expect(changes.mock.lastCall?.[0]).toMatchObject({ nassauDotPrice: { kind: 'half-front' },
      dotsPlayerIds: group.slice(0, 2) });
    expect(screen.getByRole('radio', { name: '50% of the front stake' })).toBeChecked();
  });

  it('keeps Assassin for a 2v2 Nassau, where partners share dots', () => {
    const { changes, nassau } = renderEditor('two-v-two-best-ball', withAssassinAndSweep);
    fireEvent.change(screen.getByLabelText('Linked game'), { target: { value: nassau.id } });
    expect(changes.mock.lastCall?.[0]).toMatchObject({ dotsSpecials: withAssassinAndSweep.dotsSpecials });
    expect(screen.getByText(/Linked to a 2 vs 2 Nassau: the Nassau teams are the sides/u)).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /^Assassin/u })).toBeEnabled();
  });

  it('lets a group of three link to its 1v2 Nassau and says the pair never settle with each other', () => {
    const { nassau } = renderEditor('one-v-two', { dotsMode: 'individual' }, 3);
    expect(dotsModeRadio('linked')).toBeEnabled();
    fireEvent.click(dotsModeRadio('linked'));
    fireEvent.change(screen.getByLabelText('Linked game'), { target: { value: nassau.id } });
    expect(screen.getByText(/each golfer keeps their own dots and settles only with opponents/u)).toBeVisible();
  });

  it('keeps the price editable while the rest of the link is locked by scoring', () => {
    const f = dotsFixture();
    const group = f.ids.slice(0, 4);
    const nassau = nassauFor('singles', group);
    const onChange = vi.fn<(patch: DotsSetupDraft) => void>();
    render(<DotsSettings draft={{ groupNumber: 1, dotsMode: 'linked', linkedGameId: nassau.id,
      dotsPlayerIds: group.slice(0, 2), nassauDotPrice: { kind: 'half-front' } }}
    groups={[{ number: 1, playerIds: group }]} players={f.round.cards} wolves={[]} nassaus={[nassau]}
    nassauLinkSupported locked onChange={onChange} />);
    expect(screen.getByLabelText('Linked game')).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Set price' }));
    expect(onChange).toHaveBeenLastCalledWith({ nassauDotPrice: { kind: 'set', amount: '' } });
  });
});

describe('Dots playing group for a Nassau link', () => {
  it('offers a group of two in linked mode only when it has a Nassau to link', () => {
    const f = dotsFixture();
    const pair = f.ids.slice(0, 2);
    const groups = [{ number: 1, playerIds: pair }];
    const onChange = vi.fn<(patch: DotsSetupDraft) => void>();
    const draft: DotsSetupDraft = { dotsMode: 'linked' };
    const view = render(<DotsPlayingGroupSelect draft={draft} groups={groups} onChange={onChange} />);
    expect(screen.queryByRole('option', { name: /Group 1/u })).not.toBeInTheDocument();
    view.rerender(<DotsPlayingGroupSelect draft={draft} groups={groups} onChange={onChange} nassauLinkGroups={[1]} />);
    fireEvent.change(screen.getByLabelText('Dots playing group'), { target: { value: '1' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ groupNumber: 1, dotsPlayerIds: pair,
      linkedGameId: '', nassauDotPrice: undefined }));
  });
});
