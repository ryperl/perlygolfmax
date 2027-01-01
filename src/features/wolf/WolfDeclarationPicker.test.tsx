import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '../../test/user-event';
import { declarationChip, pickedDeclarationChip } from '../../test/wolf-declaration';
import { WolfDeclarationPicker, type WolfDeclarationPick } from './WolfDeclarationPicker';

const wolf = { playerId: 'fictional-wolf', displayName: 'Hank' };
const partners = [
  { playerId: 'fictional-moe', displayName: 'Moe' },
  { playerId: 'fictional-lou', displayName: 'Lou' },
  { playerId: 'fictional-sal', displayName: 'Sal' },
];

function renderPicker(overrides: Partial<Parameters<typeof WolfDeclarationPicker>[0]> = {}) {
  const onPick = vi.fn<(pick: WolfDeclarationPick) => void>();
  const view = render(<WolfDeclarationPicker wolf={wolf} partners={partners} allowPig value={undefined} locked={false}
    onPick={onPick} {...overrides} />);
  return { onPick, view };
}

describe('WolfDeclarationPicker', () => {
  it('offers every partner by name and both solo modes as one-tap chips, with nothing chosen yet', () => {
    renderPicker();
    for (const golfer of partners) expect(declarationChip(golfer.displayName)).toBeEnabled();
    expect(declarationChip('Blind ×2')).toHaveAccessibleName('Blind ×2, after drives');
    expect(declarationChip('PIG ×3')).toHaveAccessibleName('PIG ×3, before drives');
    expect(pickedDeclarationChip()).toBeNull();
    expect(screen.queryByText(/ vs /)).not.toBeInTheDocument();
  });

  it('sends a partner or solo pick on one tap', async () => {
    const user = setupUser();
    const { onPick } = renderPicker();
    await user.click(declarationChip('Lou'));
    expect(onPick).toHaveBeenLastCalledWith({ mode: 'partner', partnerId: 'fictional-lou' });
    await user.click(declarationChip('PIG ×3'));
    expect(onPick).toHaveBeenLastCalledWith({ mode: 'pig' });
  });

  it('marks the chosen chip and reads back the teams, and tapping it again sends nothing', async () => {
    const user = setupUser();
    const { onPick, view } = renderPicker({ value: { mode: 'partner', partnerId: 'fictional-moe' } });
    expect(pickedDeclarationChip()).toHaveAccessibleName('Moe');
    expect(screen.getByText('Hank + Moe vs Lou + Sal')).toBeVisible();
    await user.click(declarationChip('Moe'));
    expect(onPick).not.toHaveBeenCalled();

    view.rerender(<WolfDeclarationPicker wolf={wolf} partners={partners} allowPig value={{ mode: 'blind' }} locked={false}
      onPick={onPick} />);
    expect(screen.getByText('Hank alone vs Moe, Lou, Sal · ×2')).toBeVisible();
  });

  it('leaves PIG out when the game does not allow it', () => {
    renderPicker({ allowPig: false });
    expect(screen.queryByRole('button', { name: /PIG/ })).not.toBeInTheDocument();
    expect(declarationChip('Blind ×2')).toBeEnabled();
  });

  it('disables every chip once the declaration is saved, keeping the saved one marked', () => {
    renderPicker({ value: { mode: 'pig' }, locked: true });
    expect(declarationChip('Blind ×2')).toBeDisabled();
    expect(declarationChip('Moe')).toBeDisabled();
    expect(pickedDeclarationChip()).toHaveAccessibleName('PIG ×3, before drives');
  });

  it('skips the read-back while the Wolf is still pending', () => {
    renderPicker({ wolf: null, value: { mode: 'blind' } });
    expect(screen.queryByText(/alone vs/)).not.toBeInTheDocument();
  });

  it('offers the declined chip only once a partner is picked, and sends that partner as the lone golfer', async () => {
    const user = setupUser();
    const { onPick, view } = renderPicker({ allowDecline: true });
    expect(screen.queryByRole('button', { name: /^Solo/ })).not.toBeInTheDocument();
    const picked = { wolf, partners, allowPig: true, allowDecline: true, locked: false, onPick };
    view.rerender(<WolfDeclarationPicker {...picked} value={{ mode: 'partner', partnerId: 'fictional-moe' }} />);
    expect(screen.getByRole('group', { name: 'Moe says no?' })).toBeVisible();
    await user.click(declarationChip('Solo ×2'));
    expect(onPick).toHaveBeenLastCalledWith({ mode: 'declined', partnerId: 'fictional-moe' });

    view.rerender(<WolfDeclarationPicker {...picked} value={{ mode: 'declined', partnerId: 'fictional-moe' }} />);
    expect(pickedDeclarationChip()).toHaveAccessibleName('Solo ×2, declined');
    expect(screen.getByText('Moe alone vs Hank, Lou, Sal · ×2')).toBeVisible();
    // Tapping the partner again takes the decline back.
    await user.click(declarationChip('Moe'));
    expect(onPick).toHaveBeenLastCalledWith({ mode: 'partner', partnerId: 'fictional-moe' });
  });

  it('hides the declined chip when it is unsupported or a partner is already saved, but shows a saved decline', () => {
    const partner = { mode: 'partner', partnerId: 'fictional-moe' } as const;
    const { view, onPick } = renderPicker({ value: partner });
    expect(screen.queryByRole('button', { name: /^Solo/ })).not.toBeInTheDocument();
    const saved = { wolf, partners, allowPig: true, allowDecline: true, locked: true, onPick };
    view.rerender(<WolfDeclarationPicker {...saved} value={partner} />);
    expect(screen.queryByRole('button', { name: /^Solo/ })).not.toBeInTheDocument();
    view.rerender(<WolfDeclarationPicker {...saved} value={{ ...partner, mode: 'declined' }} />);
    expect(declarationChip('Solo ×2')).toBeDisabled();
  });
});
