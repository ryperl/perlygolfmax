import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import { DotsAdvancedSettings, HighLowRuleSelect } from './DotsAdvancedSettings';
import type { DotsAdvancedSettingsProps } from './DotsAdvancedSettings';
import { hasDotsAdvancedSettings } from './dots-advanced';
import { DotsSettings } from './DotsSettings';
import type { DotsSetupDraft } from './DotsSettings';

const threes: DotsSetupDraft = { dotsMode: 'rotating', dotsRotationHoles: 3, dotsVersion: 3, dotsHighLow: true };

function renderAdvanced(draft: DotsSetupDraft, overrides: Partial<DotsAdvancedSettingsProps> = {}) {
  const onChange = vi.fn<(patch: DotsSetupDraft) => void>();
  render(<DotsAdvancedSettings draft={draft} onChange={onChange} v3Supported manualSweepSupported
    locked={false} {...overrides} />);
  return onChange;
}

describe('Dots Advanced settings', () => {
  it('chooses strokes off low for High/Low from two equal choices', async () => {
    const user = setupUser();
    const onChange = vi.fn();
    render(<HighLowRuleSelect draft={threes} onChange={onChange} disabled={false} />);
    expect(screen.getByRole('radio', { name: 'Full handicap' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'Strokes off low' }));
    expect(onChange).toHaveBeenCalledWith({ dotsHighLowHandicapRule: 'group-low-v1' });
  });

  it('keeps saved version 2 rules until the organizer updates them, and not once scoring locks them', async () => {
    const user = setupUser();
    const version2: DotsSetupDraft = { ...threes, dotsVersion: 2, dotsHighLow: false };
    const onChange = renderAdvanced(version2);
    expect(screen.getByText(/Saved version 2 team rules stay unchanged/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Use updated team and scoring rules' }));
    expect(onChange).toHaveBeenCalledWith({ dotsVersion: 3, dotsOrderMode: 'tee-flip' });
  });

  it('offers no update once scoring locks the rules', () => {
    renderAdvanced({ ...threes, dotsVersion: 2 }, { locked: true });
    expect(screen.queryByRole('button', { name: 'Use updated team and scoring rules' })).not.toBeInTheDocument();
  });

  it('explains a saved legacy Sweep and switches it to manual only on request', async () => {
    const user = setupUser();
    const onChange = renderAdvanced({ dotsMode: 'linked', dotsLegacySweep: true });
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Use manual Sweep' }));
    expect(onChange).toHaveBeenCalledWith({ dotsSweepRule: 'manual-v1', dotsLegacySweep: false });
  });

  it('has nothing to show for individual Dots, or for version 2 when the API offers no version 3', () => {
    expect(hasDotsAdvancedSettings({ dotsMode: 'individual' }, true)).toBe(false);
    // The High/Low rule is its own setup step, so updated 3s have nothing for Advanced.
    expect(hasDotsAdvancedSettings(threes, true)).toBe(false);
    const version2: DotsSetupDraft = { ...threes, dotsVersion: 2, dotsHighLow: false };
    expect(hasDotsAdvancedSettings(version2, false)).toBe(false);
    expect(hasDotsAdvancedSettings(version2, true)).toBe(true);
  });

  it('shows the High/Low strokes choice in the Dots form, also when Advanced is elsewhere', () => {
    const props = { groups: [], players: [], wolves: [], onChange: vi.fn(), v2Supported: true, v3Supported: true,
      highLowSupported: true, existing: false };
    const view = render(<DotsSettings draft={threes} {...props} />);
    expect(screen.getByRole('radiogroup', { name: 'High/Low net strokes' })).toBeInTheDocument();
    view.rerender(<DotsSettings draft={threes} {...props} advancedElsewhere />);
    expect(screen.getByRole('radiogroup', { name: 'High/Low net strokes' })).toBeInTheDocument();
    expect(screen.getByLabelText('Net High/Low')).toBeChecked();
  });
});
