import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { defaultTiltSettings } from '../../domain/tilt-settings';
import type { TiltSettings } from '../../domain/tilt-settings';
import { TiltSettingsForm } from './TiltSettingsForm';

function renderForm(scoringLocked = false) {
  const onChange = vi.fn<(settings: TiltSettings) => void>();
  render(<TiltSettingsForm settings={defaultTiltSettings(5)} roundCount={5} scoringLocked={scoringLocked}
    onChange={onChange} />);
  return onChange;
}

function lastSettings(onChange: ReturnType<typeof renderForm>): TiltSettings | undefined {
  return onChange.mock.calls.at(-1)?.[0];
}

describe('TiltSettingsForm', () => {
  it('starts from the defaults', () => {
    renderForm();
    expect(screen.getByRole('radio', { name: 'Net' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Carry over' })).toBeChecked();
    expect(screen.getByLabelText('Pool ($)')).toHaveValue('500.00');
    expect(screen.getByLabelText('1st (%)')).toHaveValue('50');
    expect(screen.getByLabelText('3rd (%)')).toHaveValue('20');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('applies a valid change, such as a 4x cap', async () => {
    const user = userEvent.setup();
    const onChange = renderForm();
    await user.selectOptions(screen.getByLabelText('Maximum multiplier'), '4x');
    expect(lastSettings(onChange)?.multiplierCap).toBe(4);
  });

  it('keeps an invalid split in the form, explains it and does not apply it', async () => {
    const user = userEvent.setup();
    const onChange = renderForm();
    await user.clear(screen.getByLabelText('3rd (%)'));
    await user.type(screen.getByLabelText('3rd (%)'), '10');
    expect(screen.getByLabelText('3rd (%)')).toHaveValue('10');
    expect(screen.getByRole('alert')).toHaveTextContent('Place percentages must total 100%.');
    expect(lastSettings(onChange)?.payout.placePercents).not.toEqual([50, 30, 10]);
  });

  it('adds a paid place and applies it once the split totals 100', async () => {
    const user = userEvent.setup();
    const onChange = renderForm();
    await user.selectOptions(screen.getByLabelText('Paid places'), '4');
    await user.clear(screen.getByLabelText('3rd (%)'));
    await user.type(screen.getByLabelText('3rd (%)'), '15');
    await user.clear(screen.getByLabelText('4th (%)'));
    await user.type(screen.getByLabelText('4th (%)'), '5');
    expect(lastSettings(onChange)?.payout.placePercents).toEqual([50, 30, 15, 5]);
  });

  it('asks for dollars when the pool is not an amount', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.clear(screen.getByLabelText('Pool ($)'));
    await user.type(screen.getByLabelText('Pool ($)'), 'five hundred');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the pool in dollars, such as 500 or 12.50.');
  });

  it('offers missed-round handling only with Best N', async () => {
    const user = userEvent.setup();
    const onChange = renderForm();
    expect(screen.queryByRole('radio', { name: 'Is excluded' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Best rounds' }));
    await user.click(screen.getByRole('radio', { name: 'Is excluded' }));
    expect(lastSettings(onChange)?.roundsCounted).toEqual({ kind: 'best', count: 4 });
    expect(lastSettings(onChange)?.missedRound).toBe('excluded');
  });

  it('turns on a daily prize with an amount', async () => {
    const user = userEvent.setup();
    const onChange = renderForm();
    await user.click(screen.getByRole('checkbox', { name: 'Daily prize for the best round' }));
    expect(lastSettings(onChange)?.dailyPrizeMinor).toBe(50_00);
  });

  it('disables the allowance on the Gross basis', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole('radio', { name: 'Gross' }));
    expect(screen.getByLabelText('Handicap allowance (%)')).toBeDisabled();
  });

  it('applies Gross even after the allowance was cleared, and keeps the typed allowance', async () => {
    const user = userEvent.setup();
    const onChange = renderForm();
    await user.clear(screen.getByLabelText('Handicap allowance (%)'));
    await user.click(screen.getByRole('radio', { name: 'Gross' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(lastSettings(onChange)?.scoreBasis).toBe('gross');
    await user.click(screen.getByRole('radio', { name: 'Net' }));
    expect(screen.getByLabelText('Handicap allowance (%)')).toHaveValue('');
    expect(screen.getByRole('alert')).toHaveTextContent('Handicap allowance must be a whole percent');
  });

  it('explains locked scoring rules', () => {
    renderForm(true);
    expect(screen.getByText(/Scoring rules lock once the first score is saved/)).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Gross' })).toBeDisabled();
    expect(screen.getByLabelText('Pool ($)')).toBeEnabled();
  });
});
