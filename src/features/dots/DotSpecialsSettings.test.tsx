import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createLocalDotPresetStore } from '../../client/dot-presets';
import type { DotPresetStore } from '../../client/dot-presets';
import { defaultChurchieSpecialSelections } from '../../domain/churchie';
import { dotsSpecialCatalog } from '../../domain/dots';
import type { DotsSpecialSelection } from '../../domain/dots';
import { DotSpecialsSettings } from './DotSpecialsSettings';
import type { DotSpecialsSettingsProps } from './DotSpecialsSettings';
import { setupUser } from '../../test/user-event';
import { setSpecialUnits, specialUnits, specialUnitsButton, stubModalDialogs } from './specials.test-support';

stubModalDialogs();

const allKinds = dotsSpecialCatalog.map((special) => special.kind);
function Editor({ onChange, ...props }: Omit<DotSpecialsSettingsProps, 'specials'>) {
  const [specials, setSpecials] = useState<readonly DotsSpecialSelection[]>([{ kind: 'sandy', units: 7 }]);
  return <DotSpecialsSettings {...props} specials={specials} onChange={(next) => {
    setSpecials(next); onChange(next);
  }} />;
}

function presetList() {
  return screen.getByLabelText('Specials preset');
}

describe('shared specials setup and presets', () => {
  it('puts every available dot in the game when Dots common is picked, at its starting units', () => {
    const onChange = vi.fn();
    render(<Editor mode="individual" supportedKinds={allKinds} manualSweep onChange={onChange} />);
    fireEvent.change(presetList(), { target: { value: 'built-in:dots-common' } });
    const checkboxes = screen.getAllByRole('checkbox');
    for (const checkbox of checkboxes.filter((input) => !input.hasAttribute('disabled'))) expect(checkbox).toBeChecked();
    expect(screen.getByLabelText('Assassin · Automatic')).not.toBeChecked();
    expect(screen.getByLabelText('Manual Sweep')).toBeChecked();
    expect(screen.queryByLabelText('Sweep · Automatic')).not.toBeInTheDocument();
    expect(specialUnits('Sandy')).toBe(1);
    expect(screen.getByLabelText('Other')).toBeChecked();
    expect(onChange.mock.lastCall?.[0]).toHaveLength(allKinds.length - 1);
  });

  it('applies all supported common choices on an older API without trying to select unavailable Sweep or Other', () => {
    const onChange = vi.fn();
    render(<Editor mode="fixed" onChange={onChange} />);
    fireEvent.change(presetList(), { target: { value: 'built-in:dots-common' } });
    expect(screen.getByLabelText('Sweep · Automatic')).toBeDisabled();
    expect(screen.getByLabelText('Sweep · Automatic')).not.toBeChecked();
    expect(screen.getByLabelText('Other')).not.toBeChecked();
    expect(screen.getByLabelText('Assassin · Automatic')).toBeChecked();
    expect(screen.getByLabelText('Blue Plate')).toBeChecked();
    expect(specialUnits('Sandy')).toBe(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Left out: Sweep (not available in this mode), Other (not supported by this API).');
  });
  it('explains automatic same-golfer category sweeps only for ordinary Dots, without a new setting or changed High/Low selection', () => {
    const onChange = vi.fn();
    const specials: readonly DotsSpecialSelection[] = [{ kind: 'long-drive', units: 4 }, { kind: 'blue-plate', units: 2 }];
    const view = render(<DotSpecialsSettings mode="individual" specials={specials} onChange={onChange} />);
    expect(screen.getByText(/Category sweep: the same golfer/)).toHaveTextContent('Carries do not increase this bonus');
    expect(screen.queryByLabelText('Category Sweep')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Sweep · Automatic')).not.toBeChecked();
    expect(onChange).not.toHaveBeenCalled();
    view.rerender(<DotSpecialsSettings mode="linked" specials={specials} context="churchie" onChange={onChange} />);
    expect(screen.queryByText(/Category sweep: the same golfer/)).not.toBeInTheDocument();
    view.rerender(<DotSpecialsSettings mode="individual" specials={specials.slice(0, 1)} onChange={onChange} />);
    expect(screen.queryByText(/Category sweep: the same golfer/)).not.toBeInTheDocument();
  });
  it('aliases only canonical Dime as Sticky in Churchie and retains custom units while selecting all compatible specials', () => {
    const onChange = vi.fn<DotSpecialsSettingsProps['onChange']>();
    render(<Editor mode="linked" context="churchie" supportedKinds={allKinds} onChange={onChange} />);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Dime')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Sticky'));
    expect(onChange.mock.lastCall?.[0]).toContainEqual({ kind: 'dime', units: 1 });
    setSpecialUnits('Sticky', '4');
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(onChange.mock.lastCall?.[0]).toHaveLength(allKinds.length);
    expect(specialUnits('Sticky')).toBe(4);
    expect(specialUnits('Sandy')).toBe(7);
    expect(specialUnits('Eagle')).toBe(4);
    expect(screen.getByLabelText('Assassin · Automatic')).toBeChecked();
    expect(screen.getByLabelText('Sweep · Automatic')).toBeChecked();
    expect(screen.getByLabelText('Other')).toBeChecked();
  });

  it('shows no special glossary in setup, so rules stay in the game rules', () => {
    render(<Editor mode="linked" context="churchie" supportedKinds={allKinds} onChange={vi.fn()} />);
    expect(screen.queryByText('What each special means')).not.toBeInTheDocument();
    expect(screen.queryByText('Approach inside the flagstick; replaced by Super Dime.')).not.toBeInTheDocument();
  });

  it('copies the picked preset, never sharing its list with the game', () => {
    const onChange = vi.fn<DotSpecialsSettingsProps['onChange']>();
    render(<Editor mode="linked" context="churchie" supportedKinds={allKinds} onChange={onChange} />);
    fireEvent.change(presetList(), { target: { value: 'built-in:churcie-default' } });
    expect(screen.getByLabelText('KP')).toBeChecked();
    expect(specialUnits('Blue Plate')).toBe(1);
    const first = onChange.mock.lastCall?.[0];
    expect(first).toEqual(defaultChurchieSpecialSelections);
    expect(first).not.toBe(defaultChurchieSpecialSelections);
    expect(first?.[0]).not.toBe(defaultChurchieSpecialSelections[0]);
    setSpecialUnits('Eagle', '9');
    expect(defaultChurchieSpecialSelections.find((entry) => entry.kind === 'eagle')?.units).toBe(4);
    // The changed list reads Custom, so the same preset can be picked again.
    fireEvent.change(presetList(), { target: { value: 'built-in:churcie-default' } });
    expect(onChange.mock.lastCall?.[0]).toEqual(defaultChurchieSpecialSelections);
  });

  it('replaces one preset with another instead of keeping the first one\'s units', () => {
    render(<Editor mode="individual" supportedKinds={allKinds} manualSweep onChange={vi.fn()} />);
    fireEvent.change(presetList(), { target: { value: 'built-in:churcie-default' } });
    expect(specialUnits('Eagle')).toBe(4);
    fireEvent.change(presetList(), { target: { value: 'built-in:dots-common' } });
    expect(specialUnits('Eagle')).toBe(5);
    expect(presetList()).toHaveDisplayValue('Dots common');
  });

  it('puts the user\'s own specials back with Undo, even after browsing several presets', () => {
    const onChange = vi.fn();
    render(<Editor mode="individual" supportedKinds={allKinds} manualSweep onChange={onChange} />);
    fireEvent.change(presetList(), { target: { value: 'built-in:dots-common' } });
    fireEvent.change(presetList(), { target: { value: 'built-in:churcie-default' } });
    expect(screen.getByRole('status')).toHaveTextContent('Replaced your own specials.');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onChange).toHaveBeenLastCalledWith([{ kind: 'sandy', units: 7 }]);
    expect(presetList()).toHaveDisplayValue('Custom');
    expect(presetList()).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('withdraws Undo when the game\'s rules change, so it never restores a special the game cannot use', () => {
    // Custom specials with Assassin in fixed partners, replaced by a preset that reads the same in both modes.
    function Custom({ mode }: { readonly mode: 'fixed' | 'individual' }) {
      const [specials, setSpecials] = useState<readonly DotsSpecialSelection[]>([{ kind: 'assassin', units: 3 }]);
      return <DotSpecialsSettings mode={mode} supportedKinds={allKinds} manualSweep specials={specials}
        onChange={setSpecials} />;
    }
    const view = render(<Custom mode="fixed" />);
    fireEvent.change(presetList(), { target: { value: 'built-in:churcie-default' } });
    expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible();
    view.rerender(<Custom mode="individual" />);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Assassin · Automatic')).not.toBeChecked();
  });

  it('withdraws Undo once the specials change after the pick, and offers none between two presets', () => {
    render(<Editor mode="individual" supportedKinds={allKinds} manualSweep onChange={vi.fn()} />);
    fireEvent.change(presetList(), { target: { value: 'built-in:dots-common' } });
    expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible();
    setSpecialUnits('Birdie', '3');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    setSpecialUnits('Birdie', '2');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    setSpecialUnits('Sandy', '1');
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.change(presetList(), { target: { value: 'built-in:churcie-default' } });
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('applies the rest of a preset and names the specials the game cannot use', () => {
    const onChange = vi.fn();
    render(<Editor mode="individual" onChange={onChange} />);
    expect(screen.getByLabelText('Other')).toBeDisabled();
    fireEvent.change(presetList(), { target: { value: 'built-in:churcie-default' } });
    const applied = defaultChurchieSpecialSelections.filter((special) => special.kind !== 'sweep' && special.kind !== 'other');
    expect(onChange).toHaveBeenCalledWith(applied);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Left out: Sweep (not available in this mode), Other (not supported by this API).');
    expect(screen.getByLabelText('KP')).toBeChecked();
    // The note describes that pick only, so it goes once the specials change.
    fireEvent.click(screen.getByLabelText('KP'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('leaves manual Sweep out of a preset when High/Low already adds Sweep', () => {
    const onChange = vi.fn();
    render(<Editor mode="rotating" supportedKinds={allKinds} manualSweep highLowSweep onChange={onChange} />);
    fireEvent.change(presetList(), { target: { value: 'built-in:churcie-default' } });
    expect(onChange.mock.lastCall?.[0]).toEqual(
      defaultChurchieSpecialSelections.filter((special) => special.kind !== 'sweep'));
    expect(screen.getByRole('status')).toHaveTextContent('Left out: Sweep (High/Low already adds Sweep).');
    // The special itself stays available to switch on by hand.
    expect(screen.getByLabelText('Manual Sweep')).toBeEnabled();
  });

  it('leaves Sweep out of Dots common when High/Low already adds it', () => {
    const onChange = vi.fn<DotSpecialsSettingsProps['onChange']>();
    render(<Editor mode="rotating" supportedKinds={allKinds} manualSweep highLowSweep onChange={onChange} />);
    fireEvent.change(presetList(), { target: { value: 'built-in:dots-common' } });
    const applied = onChange.mock.lastCall?.[0] ?? [];
    expect(applied.some((special) => special.kind === 'sweep')).toBe(false);
    expect(applied.find((special) => special.kind === 'sandy')?.units).toBe(1);
    expect(screen.getByRole('status')).toHaveTextContent('Left out: Sweep (High/Low already adds Sweep).');
  });

  it('saves device-only snapshots and reuses them after remount without applying during reads', () => {
    let value: string | null = null;
    const store = createLocalDotPresetStore({ getItem: () => value, setItem: (_key, next) => { value = next; } });
    const onChange = vi.fn();
    const view = render(<Editor mode="individual" presetStore={store} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save as preset' }));
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'Practice set' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    expect(screen.getByRole('status')).toHaveTextContent('Saved Practice set on this device.');
    expect(screen.queryByLabelText('Preset name')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save as preset' })).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    setSpecialUnits('Sandy', '9');
    view.unmount();
    onChange.mockClear();
    render(<Editor mode="individual" presetStore={store} onChange={onChange} />);
    fireEvent.change(presetList(), { target: { value: 'device:custom-practice set' } });
    expect(onChange).toHaveBeenCalledWith([{ kind: 'sandy', units: 7 }]);
  });

  it('saves on Enter in the name field without submitting the surrounding game form', () => {
    let value: string | null = null;
    const store = createLocalDotPresetStore({ getItem: () => value, setItem: (_key, next) => { value = next; } });
    const submit = vi.fn((event: { preventDefault: () => void }) => { event.preventDefault(); });
    render(<form onSubmit={submit}><Editor mode="individual" presetStore={store} onChange={vi.fn()} /></form>);
    fireEvent.click(screen.getByRole('button', { name: 'Save as preset' }));
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'Enter set' } });
    fireEvent.keyDown(screen.getByLabelText('Preset name'), { key: 'Enter' });
    expect(screen.getByRole('status')).toHaveTextContent('Saved Enter set on this device.');
    expect(submit).not.toHaveBeenCalled();
  });

  it('lets Enter confirm an IME candidate without saving the unfinished name', () => {
    const save = vi.fn<DotPresetStore['save']>();
    const store: DotPresetStore = { load: vi.fn(() => []), save };
    render(<Editor mode="individual" presetStore={store} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save as preset' }));
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'にほん' } });
    fireEvent.keyDown(screen.getByLabelText('Preset name'), { key: 'Enter', isComposing: true });
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Preset name')).toHaveValue('にほん');
  });

  it('retains the editor and name after storage failure, blocks saving until retry, and keeps built-ins usable', () => {
    const store: DotPresetStore = { load: vi.fn(() => []), save: vi.fn(() => { throw new Error('Device storage is full.'); }) };
    const onChange = vi.fn();
    render(<Editor mode="linked" supportedKinds={allKinds} presetStore={store} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save as preset' }));
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'My set' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Device storage is full.');
    expect(screen.getByRole('button', { name: 'Save preset' })).toBeDisabled();
    expect(screen.getByLabelText('Preset name')).toHaveValue('My set');
    expect(specialUnits('Sandy')).toBe(7);
    fireEvent.change(presetList(), { target: { value: 'built-in:dots-common' } });
    expect(presetList()).toHaveDisplayValue('Dots common');
    onChange.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Retry reading presets' }));
    expect(screen.getByRole('button', { name: 'Save preset' })).toBeEnabled();
    expect(screen.getByLabelText('Preset name')).toHaveValue('My set');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the storage error and its retry after Cancel, so a blocked save can still recover', () => {
    const save = vi.fn<DotPresetStore['save']>(() => { throw new Error('Device storage is full.'); });
    const store: DotPresetStore = { load: vi.fn(() => []), save };
    render(<Editor mode="linked" supportedKinds={allKinds} presetStore={store} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save as preset' }));
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'My set' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Device storage is full.');
    expect(screen.getByRole('button', { name: 'Save as preset' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Retry reading presets' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Retry reading presets' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save as preset' })).toBeEnabled();
  });

  it('surfaces corrupt/blocked initial reads, retries without changing drafts, and explains an absent store', () => {
    const load = vi.fn<DotPresetStore['load']>(() => { throw new Error('Device presets are unreadable.'); });
    const store: DotPresetStore = { load, save: vi.fn() }, onChange = vi.fn();
    const view = render(<Editor mode="linked" supportedKinds={allKinds} presetStore={store} onChange={onChange} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Device presets are unreadable.');
    expect(screen.getByRole('button', { name: 'Save as preset' })).toBeDisabled();
    load.mockReturnValue([]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry reading presets' }));
    expect(specialUnits('Sandy')).toBe(7);
    fireEvent.click(screen.getByRole('button', { name: 'Save as preset' }));
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'Retained' } });
    expect(screen.getByRole('button', { name: 'Save preset' })).toBeEnabled();
    view.rerender(<Editor mode="linked" onChange={onChange} />);
    expect(screen.getByText('Custom presets unavailable here. Built-in presets still work.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Save (as )?preset/ })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('specials grid and value sheet', () => {
  it('switches a special on and off by tapping its name', async () => {
    const user = setupUser();
    const onChange = vi.fn<DotSpecialsSettingsProps['onChange']>();
    render(<Editor mode="individual" supportedKinds={allKinds} onChange={onChange} />);
    await user.click(screen.getByText('Hogan', { selector: '.dots-chip-label' }));
    expect(onChange).toHaveBeenLastCalledWith([{ kind: 'sandy', units: 7 }, { kind: 'hogan', units: 1 }]);
    await user.click(screen.getByText('Sandy', { selector: '.dots-chip-label' }));
    expect(onChange).toHaveBeenLastCalledWith([{ kind: 'hogan', units: 1 }]);
  });

  it('opens the value sheet from the number and returns focus there after a change', async () => {
    const user = setupUser();
    const onChange = vi.fn<DotSpecialsSettingsProps['onChange']>();
    render(<Editor mode="individual" supportedKinds={allKinds} onChange={onChange} />);
    const number = specialUnitsButton('Sandy');
    await user.click(number);
    const sheet = screen.getByRole('dialog', { name: 'Sandy pays' });
    await user.click(within(sheet).getByRole('button', { name: '3' }));
    await user.click(within(sheet).getByRole('button', { name: 'Use 3 dots for Sandy' }));
    expect(onChange).toHaveBeenLastCalledWith([{ kind: 'sandy', units: 3 }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(specialUnitsButton('Sandy')).toHaveFocus();
  });

  it('switches on an off special when its value is set from the sheet', () => {
    const onChange = vi.fn<DotSpecialsSettingsProps['onChange']>();
    render(<Editor mode="individual" supportedKinds={allKinds} onChange={onChange} />);
    expect(specialUnits('Hogan')).toBe(1);
    setSpecialUnits('Hogan', '2');
    expect(onChange).toHaveBeenLastCalledWith([{ kind: 'sandy', units: 7 }, { kind: 'hogan', units: 2 }]);
    expect(screen.getByLabelText('Hogan')).toBeChecked();
  });

  it('cancels without changing anything', async () => {
    const user = setupUser();
    const onChange = vi.fn();
    render(<Editor mode="individual" supportedKinds={allKinds} onChange={onChange} />);
    await user.click(specialUnitsButton('Sandy'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '10' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(specialUnits('Sandy')).toBe(7);
  });

  it('shows the preset the specials match now, or Custom and where it started', () => {
    render(<Editor mode="linked" context="churchie" supportedKinds={allKinds} onChange={vi.fn()} />);
    expect(presetList()).toHaveDisplayValue('Custom');
    fireEvent.change(presetList(), { target: { value: 'built-in:churcie-default' } });
    expect(presetList()).toHaveDisplayValue('Churchie familiar');
    setSpecialUnits('Birdie', '3');
    expect(presetList()).toHaveDisplayValue('Custom, from Churchie familiar');
    setSpecialUnits('Birdie', '2');
    expect(presetList()).toHaveDisplayValue('Churchie familiar');
  });

  it('clears every special in one tap, for a game that counts only a few', () => {
    const onChange = vi.fn();
    render(<Editor mode="individual" supportedKinds={allKinds} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeDisabled();
  });

  it('asks for a preset while no special is on', () => {
    render(<DotSpecialsSettings mode="individual" specials={[]} onChange={vi.fn()} />);
    expect(presetList()).toHaveDisplayValue('Choose preset');
  });

  it('names Dots common when every usable special is on at its starting value', () => {
    render(<Editor mode="individual" supportedKinds={allKinds} manualSweep onChange={vi.fn()} />);
    setSpecialUnits('Sandy', '1');
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(presetList()).toHaveDisplayValue('Dots common');
  });

  it('leaves out Sweep on Select all when High/Low already adds it', () => {
    const onChange = vi.fn<DotSpecialsSettingsProps['onChange']>();
    render(<Editor mode="rotating" supportedKinds={allKinds} manualSweep highLowSweep onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    const selected = onChange.mock.lastCall?.[0] ?? [];
    expect(selected.some((special) => special.kind === 'sweep')).toBe(false);
    expect(selected.find((special) => special.kind === 'sandy')?.units).toBe(7);
    expect(screen.getByRole('button', { name: 'Select all' })).toBeDisabled();
    expect(screen.getByLabelText('Manual Sweep')).toBeEnabled();
  });

  it('disables both targets of a special the game cannot use and says why', () => {
    render(<Editor mode="individual" supportedKinds={allKinds} onChange={vi.fn()} />);
    const assassin = screen.getByLabelText('Assassin · Automatic');
    expect(assassin).toBeDisabled();
    expect(specialUnitsButton('Assassin')).toBeDisabled();
    expect(assassin).toHaveAccessibleDescription('Assassin requires partnered 2-v-2 play, not individual mode.');
  });
  describe('folded behind its summary', () => {
    const six: readonly DotsSpecialSelection[] = [{ kind: 'birdie', units: 2 }, { kind: 'eagle', units: 5 },
      { kind: 'kp', units: 1 }, { kind: 'sandy', units: 1 }, { kind: 'hogan', units: 1 }, { kind: 'seve', units: 1 }];

    it('names the first specials, counts the rest and opens to the grid', async () => {
      const user = setupUser();
      render(<DotSpecialsSettings folded mode="individual" specials={[...six, { kind: 'dime', units: 1 }]} onChange={vi.fn()} />);
      expect(screen.getByText('Birdie 2, Eagle 5, KP, Sandy, Hogan, Seve and 1 more.')).toBeVisible();
      expect(presetList()).toBeVisible();
      expect(screen.getByLabelText('Dime')).not.toBeVisible();
      await user.click(screen.getByText('Change specials (7)'));
      expect(screen.getByLabelText('Dime')).toBeVisible();
    });

    it('starts open when a selected special cannot be used in this game', () => {
      render(<DotSpecialsSettings folded mode="individual" specials={[{ kind: 'assassin', units: 1 }]} onChange={vi.fn()} />);
      expect(screen.getByText(/Assassin requires partnered/)).toBeVisible();
    });

    it('starts open when device presets cannot be read, so the retry shows', () => {
      const store: DotPresetStore = { load: () => { throw new Error('Device presets are unreadable.'); }, save: vi.fn() };
      render(<DotSpecialsSettings folded mode="individual" specials={six} presetStore={store} onChange={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Retry reading presets' })).toBeVisible();
    });
  });
});
