import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { setupUser } from '../../test/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DotsGameDefinition, DotsPlayerDeclaration } from '../../domain/dots';
import { dotsSpecialCatalog } from '../../domain/dots';
import { DotsPlayerControls } from './DotsPlayerControls';

const game: DotsGameDefinition = {
  id: 'fictional-game', name: 'Fictional Dots', kind: 'dots', version: 1, mode: 'individual',
  groupNumber: 1, playerIds: ['a', 'b', 'c', 'd'], stakeMinor: null,
  specials: [{ kind: 'hogan', units: 1 }, { kind: 'seve', units: 1 }, { kind: 'sandy', units: 1 }, { kind: 'birdie', units: 2 }],
};
function Editor() {
  const [declaration, setDeclaration] = useState<DotsPlayerDeclaration>({ playerId: 'a', counts: {}, calls: [] });
  return <DotsPlayerControls game={game} declaration={declaration} saved={undefined}
    name="Fictional golfer" par={4} onChange={setDeclaration} />;
}

const compatibleGame: DotsGameDefinition = { ...game,
  specials: dotsSpecialCatalog.map(({ kind }) => ({ kind, units: 1 })) };

function CompatibleEditor({ initial, changed }: {
  readonly initial: DotsPlayerDeclaration;
  readonly changed?: (declaration: DotsPlayerDeclaration) => void;
}) {
  const [declaration, setDeclaration] = useState(initial);
  return <DotsPlayerControls game={compatibleGame} declaration={declaration} saved={initial}
    name="Fictional golfer" par={4} specialLabels={{ dime: 'Sticky' }} allowMurphyPresses
    onChange={(value) => { setDeclaration(value); changed?.(value); }} />;
}

describe('quick per-golfer Dots choices', () => {
  it('blocks Chippy/Poley in both directions for one source without blocking another golfer or hiding repairable saved claims', () => {
    const changed = vi.fn<(declaration: DotsPlayerDeclaration) => void>();
    function Current({ initial }: { readonly initial: DotsPlayerDeclaration }) {
      const [value, setValue] = useState(initial);
      return <DotsPlayerControls game={compatibleGame} declaration={value} saved={initial}
        name="Fictional golfer" par={4} score={{ kind: 'strokes', strokes: 4 }} coexistenceRules
        onChange={(next) => { setValue(next); changed(next); }} />;
    }
    const view = render(<Current initial={{ playerId: 'a', counts: {}, calls: [] }} />);
    fireEvent.click(screen.getByLabelText('Chippy for Fictional golfer'));
    expect(screen.getByLabelText('Poley for Fictional golfer')).toBeDisabled();
    expect(screen.getByLabelText('Poley for Fictional golfer')).toHaveAttribute('title', expect.stringContaining('Chippy'));
    fireEvent.click(screen.getByLabelText('Chippy for Fictional golfer'));
    fireEvent.click(screen.getByLabelText('Poley for Fictional golfer'));
    expect(screen.getByLabelText('Chippy for Fictional golfer')).toBeDisabled();
    view.unmount();
    render(<Current initial={{ playerId: 'a', counts: { chippy: 1, pully: 1 }, calls: [] }} />);
    expect(screen.getByLabelText('Chippy for Fictional golfer')).toBeEnabled();
    expect(screen.getByLabelText('Poley for Fictional golfer')).toBeEnabled();
    expect(screen.getByRole('alert')).toHaveTextContent('same golfer on this hole');
    fireEvent.click(screen.getByLabelText('Poley for Fictional golfer'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(changed.mock.lastCall?.[0].counts).toEqual({ chippy: 1 });
  });

  it('disables score-qualified additions on bogey/pickup but keeps saved claims editable and Gorilla valid on a personal par five', () => {
    const changed = vi.fn<(declaration: DotsPlayerDeclaration) => void>();
    const props = { game: compatibleGame, declaration: { playerId: 'a', counts: {}, calls: [] }, saved: undefined,
      name: 'Fictional golfer', par: 5, coexistenceRules: true, onChange: changed };
    const view = render(<DotsPlayerControls {...props} score={{ kind: 'strokes', strokes: 6 }} />);
    for (const label of ['Hogan', 'Seve', 'Haz Par', 'Chippy', 'Poley']) expect(screen.getByLabelText(`${label} for Fictional golfer`)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase Sandy for Fictional golfer' })).toBeDisabled();
    expect(screen.getByLabelText('Gorilla for Fictional golfer')).toBeEnabled();
    view.rerender(<DotsPlayerControls {...props} score={{ kind: 'picked-up', reportedStrokes: 7 }}
      declaration={{ playerId: 'a', counts: { sandy: 2 }, calls: [] }} />);
    expect(screen.getByRole('button', { name: 'Decrease Sandy for Fictional golfer' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Increase Sandy for Fictional golfer' })).toBeDisabled();
    expect(screen.getByLabelText('Sandy count · Fictional golfer')).toHaveValue(2);
    expect(changed).not.toHaveBeenCalled();
  });

  it('allows Seve with Blue Plate and Gorilla but blocks Seve for the same actual KP/Long Drive source qualifier', () => {
    const props = { game: compatibleGame, declaration: { playerId: 'a', counts: {}, calls: [] }, saved: undefined,
      name: 'Fictional golfer', par: 5, score: { kind: 'strokes' as const, strokes: 5 }, coexistenceRules: true, onChange: vi.fn() };
    const view = render(<DotsPlayerControls {...props} contests={[{ kind: 'long-drive', status: 'awarded', winnerId: 'b', secondId: 'a' }]} />);
    expect(screen.getByLabelText('Seve for Fictional golfer')).toBeDisabled();
    view.rerender(<DotsPlayerControls {...props} contests={[{ kind: 'kp', status: 'awarded', winnerId: 'a' }]} />);
    expect(screen.getByLabelText('Seve for Fictional golfer')).toBeDisabled();
    view.rerender(<DotsPlayerControls {...props} contests={[{ kind: 'blue-plate', status: 'awarded', winnerId: 'a' },
      { kind: 'long-drive', status: 'awarded', winnerId: 'b' }]} />);
    expect(screen.getByLabelText('Seve for Fictional golfer')).toBeEnabled();
    expect(screen.getByLabelText('Gorilla for Fictional golfer')).toBeEnabled();
  });

  it('blocks Sandy when the same golfer holds KP on a par three, but permits a teammate source and an empty category', () => {
    const props = { game: compatibleGame, declaration: { playerId: 'a', counts: {}, calls: [] }, saved: undefined,
      name: 'Fictional golfer', par: 3, score: { kind: 'strokes' as const, strokes: 3 }, coexistenceRules: true, onChange: vi.fn() };
    const view = render(<DotsPlayerControls {...props} contests={[{ kind: 'kp', status: 'awarded', winnerId: 'a' }]} />);
    expect(screen.getByRole('button', { name: 'Increase Sandy for Fictional golfer' })).toBeDisabled();
    view.rerender(<DotsPlayerControls {...props} contests={[{ kind: 'kp', status: 'awarded', winnerId: 'b' }]} />);
    expect(screen.getByRole('button', { name: 'Increase Sandy for Fictional golfer' })).toBeEnabled();
    view.rerender(<DotsPlayerControls {...props} contests={[{ kind: 'kp', status: 'no-qualifier' }]} />);
    expect(screen.getByRole('button', { name: 'Increase Sandy for Fictional golfer' })).toBeEnabled();
  });
  it('offers a scorer-declared Sweep checkbox and custom count without requiring High/Low or gross par', async () => {
    const user = setupUser(), changed = vi.fn<(declaration: DotsPlayerDeclaration) => void>();
    const manual: DotsGameDefinition = { ...game, specials: [{ kind: 'sweep', units: 2 }], sweepRule: 'manual-v1' };
    render(<DotsPlayerControls game={manual} declaration={{ playerId: 'a', counts: {}, calls: [] }}
      saved={undefined} name="Fictional golfer" par={4} score={{ kind: 'picked-up', reportedStrokes: 7 }} onChange={changed} />);
    await user.click(screen.getByLabelText('Manual Sweep for Fictional golfer'));
    expect(changed).toHaveBeenLastCalledWith({ playerId: 'a', counts: { sweep: 1 }, calls: [] });
    await user.click(screen.getByText('Details / edit counts'));
    const count = screen.getByLabelText('Manual Sweep count · Fictional golfer');
    await user.clear(count);
    await user.type(count, '3');
    expect(changed.mock.lastCall?.[0].counts.sweep).toBe(3);
    expect(screen.getByText(/Scorer-declared Sweep; shared with current teammates/)).toBeVisible();
    expect(screen.queryByText(/The same partnered pair wins linked High and Low/)).not.toBeInTheDocument();
  });
  it('prevents missed calls and par-or-better choices in both directions without clearing existing input', async () => {
    const user = setupUser(), changed = vi.fn();
    render(<CompatibleEditor initial={{ playerId: 'a', counts: { sandy: 1 },
      calls: [{ id: 'fictional-paree', kind: 'paree', result: 'pending' }] }} changed={changed} />);
    const paree = screen.getByRole('combobox', { name: 'Paree call 1 · Fictional golfer' });
    expect(within(paree).getByRole('option', { name: 'Failed · Opponents earn' })).toBeDisabled();
    expect(within(paree).getByRole('option', { name: 'Success' })).toBeEnabled();
    await user.selectOptions(paree, 'failure');
    expect(paree).toHaveValue('pending');
    expect(screen.getByLabelText('Sandy count · Fictional golfer')).toHaveValue(1);
    expect(changed).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Decrease Sandy for Fictional golfer' }));
    await user.selectOptions(paree, 'failure');
    expect(paree).toHaveValue('failure');
    expect(screen.getByRole('button', { name: 'Increase Sandy for Fictional golfer' })).toBeDisabled();
    for (const label of ['Hogan', 'Seve', 'Poley', 'Sticky', 'Super Dime', 'Haz Par', 'Chippy']) {
      expect(screen.getByRole('checkbox', { name: `${label} for Fictional golfer` })).toBeDisabled();
    }
    expect(screen.getByRole('button', { name: 'Increase Other for Fictional golfer' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Call Murphy · Fictional golfer' }));
    const murphy = screen.getByRole('combobox', { name: 'Murphy call 1 · Fictional golfer' });
    expect(within(murphy).getByRole('option', { name: 'Success' })).toBeDisabled();
    await user.selectOptions(murphy, 'success');
    expect(murphy).toHaveValue('pending');
  });

  it('shows legacy conflicts without removing values and allows explicit count repair while preserving presses and call identities', async () => {
    const user = setupUser(), changed = vi.fn();
    const calls: DotsPlayerDeclaration['calls'] = [{ id: 'fictional-murphy', kind: 'murphy', result: 'failure', murphyPresses: 2 }];
    render(<CompatibleEditor initial={{ playerId: 'a', counts: { sandy: 2, dime: 1 }, calls }} changed={changed} />);
    expect(screen.getByRole('alert')).toHaveTextContent('saved values have not been removed');
    const sticky = screen.getByRole('checkbox', { name: 'Sticky for Fictional golfer' });
    expect(sticky).toBeChecked();
    expect(sticky).toBeEnabled();
    expect(screen.getByLabelText('Sandy count · Fictional golfer')).toHaveValue(2);
    expect(screen.getByRole('button', { name: 'Increase Sandy for Fictional golfer' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Murphy press stage 1 · Fictional golfer' })).toHaveValue('2');
    await user.click(sticky);
    await user.click(screen.getByRole('button', { name: 'Decrease Sandy for Fictional golfer' }));
    await user.click(screen.getByRole('button', { name: 'Decrease Sandy for Fictional golfer' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(changed).toHaveBeenLastCalledWith({ playerId: 'a', counts: {}, calls });
    expect(screen.getByRole('combobox', { name: 'Murphy press stage 1 · Fictional golfer' })).toHaveValue('2');
  });

  it('lets the scorer correct a failed outcome to made without clearing the compatible special', async () => {
    const user = setupUser();
    render(<CompatibleEditor initial={{ playerId: 'a', counts: { sandy: 1 },
      calls: [{ id: 'fictional-paree', kind: 'paree', result: 'failure' }] }} />);
    expect(screen.getByRole('alert')).toBeVisible();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Paree call 1 · Fictional golfer' }), 'success');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Sandy count · Fictional golfer')).toHaveValue(1);
    expect(screen.getByRole('button', { name: 'Increase Sandy for Fictional golfer' })).toBeEnabled();
  });

  it('uses the Sticky alias without emitting a disabled Super Dime claim, but still clears a selected unsaved alternative', async () => {
    const user = setupUser(), onChange = vi.fn<(value: DotsPlayerDeclaration) => void>();
    const props = { game: { ...game, specials: [{ kind: 'dime' as const, units: 1 }] },
      declaration: { playerId: 'a', counts: {}, calls: [] }, saved: undefined,
      name: 'Fictional golfer', par: 4, specialLabels: { dime: 'Sticky' }, onChange };
    const view = render(<DotsPlayerControls {...props} />);
    await user.click(screen.getByRole('checkbox', { name: 'Sticky for Fictional golfer' }));
    expect(onChange).toHaveBeenLastCalledWith({ playerId: 'a', counts: { dime: 1 }, calls: [] });
    expect(screen.queryByRole('checkbox', { name: 'Dime for Fictional golfer' })).not.toBeInTheDocument();
    view.rerender(<DotsPlayerControls {...props}
      game={{ ...game, specials: [{ kind: 'dime', units: 1 }, { kind: 'super-dime', units: 1 }] }}
      declaration={{ playerId: 'a', counts: { 'super-dime': 1 }, calls: [] }} />);
    await user.click(screen.getByRole('checkbox', { name: 'Sticky for Fictional golfer' }));
    expect(onChange).toHaveBeenLastCalledWith({ playerId: 'a', counts: { dime: 1 }, calls: [] });
  });

  it('keeps common choices and the Sandy counter visible while optional count editing stays collapsed', async () => {
    const user = setupUser();
    render(<Editor />);
    const hogan = screen.getByRole('checkbox', { name: 'Hogan for Fictional golfer' });
    expect(hogan).toBeVisible();
    expect(screen.getByLabelText('Hogan count · Fictional golfer')).not.toBeVisible();
    expect(screen.queryByRole('checkbox', { name: /Birdie/ })).not.toBeInTheDocument();
    await user.click(hogan);
    expect(hogan).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Seve for Fictional golfer' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Increase Sandy for Fictional golfer' }));
    expect(screen.getByLabelText('Sandy count · Fictional golfer')).toHaveValue(1);
    await user.click(screen.getByText('Details / edit counts', { selector: 'summary' }));
    const count = screen.getByLabelText('Hogan count · Fictional golfer');
    expect(count).toBeVisible();
    await user.clear(count);
    await user.type(count, '2');
    expect(count).toHaveValue(2);
    expect(hogan).toBeChecked();
    await user.click(screen.getByText('Details / edit counts', { selector: 'summary' }));
    expect(count).not.toBeVisible();
    expect(screen.getByLabelText('Sandy count · Fictional golfer')).toHaveValue(1);
  });

  it('removes a count key when its field is cleared to blank', () => {
    const onChange = vi.fn<(value: DotsPlayerDeclaration) => void>();
    render(<DotsPlayerControls game={game} declaration={{ playerId: 'a', counts: { sandy: 2, hogan: 1 }, calls: [] }}
      saved={undefined} name="Fictional golfer" par={4} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Sandy count · Fictional golfer'), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith({ playerId: 'a', counts: { hogan: 1 }, calls: [] });
  });

  it('removes a count key when a checkbox is unticked', () => {
    const onChange = vi.fn<(value: DotsPlayerDeclaration) => void>();
    render(<DotsPlayerControls game={game} declaration={{ playerId: 'a', counts: { hogan: 1 }, calls: [] }}
      saved={undefined} name="Fictional golfer" par={4} onChange={onChange} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hogan for Fictional golfer' }));
    expect(onChange).toHaveBeenLastCalledWith({ playerId: 'a', counts: {}, calls: [] });
  });
});

describe('a special switched off after scoring', () => {
  it('keeps its saved claim but never blocks the specials still in play', () => {
    // Hogan was claimed, then switched off; Seve and the claim's Hogan are otherwise exclusive.
    const seveOnly: DotsGameDefinition = { ...game, specials: [{ kind: 'seve', units: 1 }, { kind: 'sandy', units: 1 }] };
    const saved: DotsPlayerDeclaration = { playerId: 'a', counts: { hogan: 1 }, calls: [] };
    const changed = vi.fn<(declaration: DotsPlayerDeclaration) => void>();
    render(<DotsPlayerControls game={seveOnly} declaration={saved} saved={saved} name="Fictional golfer" par={4}
      score={{ kind: 'strokes', strokes: 4 }} coexistenceRules onChange={changed} />);
    const seve = screen.getByRole('checkbox', { name: 'Seve for Fictional golfer' });
    expect(seve).toBeEnabled();
    fireEvent.click(seve);
    expect(changed).toHaveBeenLastCalledWith({ playerId: 'a', counts: { hogan: 1, seve: 1 }, calls: [] });
  });
});

describe('a switched-off Hogan', () => {
  it('never blocks a Murphy call', () => {
    const murphyOnly: DotsGameDefinition = { ...game, specials: [{ kind: 'murphy', units: 1 }] };
    const saved: DotsPlayerDeclaration = { playerId: 'a', counts: { hogan: 1 }, calls: [] };
    render(<DotsPlayerControls game={murphyOnly} declaration={saved} saved={saved} name="Fictional golfer" par={4}
      onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Call Murphy · Fictional golfer' })).toBeEnabled();
  });
});

describe('a switched-off Dime', () => {
  it('never locks a replacement Super Dime', () => {
    const superDimeOnly: DotsGameDefinition = { ...game, specials: [{ kind: 'super-dime', units: 1 }] };
    const saved: DotsPlayerDeclaration = { playerId: 'a', counts: { dime: 1 }, calls: [] };
    render(<DotsPlayerControls game={superDimeOnly} declaration={saved} saved={saved} name="Fictional golfer" par={4}
      score={{ kind: 'strokes', strokes: 4 }} coexistenceRules onChange={vi.fn()} />);
    expect(screen.getByRole('checkbox', { name: 'Super Dime for Fictional golfer' })).toBeEnabled();
  });
});

describe('specials chip headings', () => {
  it('groups a golfer’s specials under Made it, More than once, Called and Pays the other side', () => {
    render(<CompatibleEditor initial={{ playerId: 'a', counts: {}, calls: [] }} />);
    const madeIt = within(screen.getByRole('group', { name: 'Made it' }));
    expect(madeIt.getByRole('checkbox', { name: 'Hogan for Fictional golfer' })).toBeVisible();
    expect(madeIt.getByRole('checkbox', { name: 'Sticky for Fictional golfer' })).toBeVisible();
    expect(madeIt.queryByRole('checkbox', { name: 'Walk for Fictional golfer' })).not.toBeInTheDocument();
    const counted = within(screen.getByRole('group', { name: 'More than once' }));
    expect(counted.getByRole('button', { name: 'Increase Sandy for Fictional golfer' })).toBeVisible();
    expect(counted.getByRole('button', { name: 'Increase Other for Fictional golfer' })).toBeVisible();
    expect(within(screen.getByRole('group', { name: 'Called' })).getByRole('button', { name: 'Call Murphy · Fictional golfer' }))
      .toBeVisible();
    const pays = within(screen.getByRole('group', { name: 'Pays the other side' }));
    expect(pays.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label')))
      .toEqual(['Walk for Fictional golfer', 'Pickup for Fictional golfer']);
  });

  it('leaves out a heading with nothing under it', () => {
    render(<Editor />);
    expect(screen.getByRole('group', { name: 'Made it' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'More than once' })).toBeVisible();
    expect(screen.queryByRole('group', { name: /^Called/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Pays the other side' })).not.toBeInTheDocument();
  });
});
