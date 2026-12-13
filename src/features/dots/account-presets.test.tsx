import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DotPreset, DotPresetStore } from '../../client/dot-presets';
import type { DotsSpecialSelection } from '../../domain/dots';
import { setupUser } from '../../test/user-event';
import type { AccountSpecialsPresets } from './account-presets';
import { devicePresetsToCopy } from './account-presets';
import { DotPresetControls } from './DotPresetControls';

const devicePresets: readonly DotPreset[] = [
  { id: 'custom-fictional birdies', name: 'Fictional Birdies', specials: [{ kind: 'birdie', units: 3 }] },
  { id: 'custom-fictional sandies', name: 'Fictional Sandies', specials: [{ kind: 'sandy', units: 2 }] },
];

/** A device store that can only be read; the copy must never write to it. */
function readOnlyStore() {
  return { load: () => devicePresets, save: vi.fn<DotPresetStore['save']>() } satisfies DotPresetStore;
}

function Controls({ account, store, onChange = vi.fn() }: {
  readonly account: AccountSpecialsPresets | undefined;
  readonly store: DotPresetStore;
  readonly onChange?: (specials: readonly DotsSpecialSelection[]) => void;
}) {
  return <DotPresetControls specials={[]} mode="individual" supportedKinds={['birdie', 'sandy']} context="dots"
    onChange={onChange} store={store} account={account} />;
}

describe('account specials presets', () => {
  it('offers only device presets whose name the account does not have yet, ignoring case', () => {
    expect(devicePresetsToCopy(devicePresets, ['fictional BIRDIES']).map((preset) => preset.name))
      .toEqual(['Fictional Sandies']);
  });

  it('does not offer a device preset whose name a whole-game template already has', () => {
    // The server keeps one template per name across whole games and specials, so the copy could only fail.
    const takenNames = ['Fictional Sandies'];
    expect(devicePresetsToCopy(devicePresets, takenNames).map((preset) => preset.name)).toEqual(['Fictional Birdies']);
  });

  it('lists account templates as presets and applies one', async () => {
    const user = setupUser();
    const onChange = vi.fn();
    const account: AccountSpecialsPresets = {
      presets: [{ id: 'fictional-account', name: 'Fictional Account Set', specials: [{ kind: 'sandy', units: 4 }] }],
      takenNames: ['Fictional Account Set'], saveToAccount: vi.fn(),
    };
    render(<Controls account={account} store={readOnlyStore()} onChange={onChange} />);
    expect(screen.getByRole('group', { name: 'Your templates' })).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Specials preset'), 'account:fictional-account');
    await user.click(screen.getByRole('button', { name: 'Apply preset' }));
    expect(onChange).toHaveBeenCalledWith([{ kind: 'sandy', units: 4 }]);
  });

  it('copies a device preset to the account once, keeping it on the device', async () => {
    const user = setupUser();
    const store = readOnlyStore();
    const saveToAccount = vi.fn<AccountSpecialsPresets['saveToAccount']>(() => Promise.resolve());
    const view = render(<Controls account={{ presets: [], takenNames: [], saveToAccount }} store={store} />);
    await user.click(screen.getByText('Save device presets to your account'));
    await user.click(screen.getByRole('button', { name: 'Save Fictional Birdies to my account' }));
    expect(await screen.findByText(/Saved Fictional Birdies to your account/)).toBeVisible();
    expect(saveToAccount).toHaveBeenCalledWith(devicePresets[0]);
    expect(store.save).not.toHaveBeenCalled();
    // Once the account lists it, the preset is no longer offered, and it is still a device preset.
    const saved = { ...devicePresets[0], id: 'fictional-account-copy', name: 'Fictional Birdies',
      specials: [{ kind: 'birdie' as const, units: 3 }] };
    view.rerender(<Controls account={{ presets: [saved], takenNames: [saved.name], saveToAccount }} store={store} />);
    expect(screen.queryByRole('button', { name: 'Save Fictional Birdies to my account' })).toBeNull();
    expect(screen.getByRole('group', { name: 'This device' })).toHaveTextContent('Fictional Birdies');
  });

  it('shows a failed copy without hiding the preset', async () => {
    const user = setupUser();
    const saveToAccount = vi.fn<AccountSpecialsPresets['saveToAccount']>(
      () => Promise.reject(new Error('You have reached the limit of 50 templates. Delete one before saving another.')));
    render(<Controls account={{ presets: [], takenNames: [], saveToAccount }} store={readOnlyStore()} />);
    await user.click(screen.getByText('Save device presets to your account'));
    await user.click(screen.getByRole('button', { name: 'Save Fictional Sandies to my account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('limit of 50 templates');
    expect(screen.getByRole('button', { name: 'Save Fictional Sandies to my account' })).toBeEnabled();
  });
});
