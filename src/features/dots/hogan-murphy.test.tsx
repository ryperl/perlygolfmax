import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DotsGameDefinition, DotsPlayerDeclaration } from '../../domain/dots';
import { setupUser } from '../../test/user-event';
import { DotsPlayerControls } from './DotsPlayerControls';
import { dotsFixture } from './dots.test-support';

const golfer = 'Fictional golfer';
const hogan = () => screen.getByRole('checkbox', { name: `Hogan for ${golfer}` });
const dime = () => screen.getByRole('checkbox', { name: `Dime for ${golfer}` });
const murphy = () => screen.getByRole('checkbox', { name: `Murphy called · ${golfer}` });
const forBirdie = () => screen.getByRole('checkbox', { name: `Murphy for birdie · ${golfer}` });

/** One golfer's specials on a hole they birdied, unless told otherwise. */
function renderControls({ par = 5, supported = true, strokes = par - 1 }: {
  readonly par?: number; readonly supported?: boolean; readonly strokes?: number;
} = {}) {
  const f = dotsFixture();
  const playerId = f.ids[0] ?? '';
  const game: DotsGameDefinition = { ...f.game,
    specials: (['hogan', 'dime', 'murphy'] as const).map((kind) => ({ kind, units: 1 })) };
  const onChange = vi.fn<(value: DotsPlayerDeclaration) => void>();
  function Editor() {
    const [declaration, setDeclaration] = useState<DotsPlayerDeclaration>({ playerId, counts: {}, calls: [] });
    return <DotsPlayerControls game={game} declaration={declaration} saved={undefined} name={golfer} par={par}
      score={{ kind: 'strokes', strokes }} scoreDerivedMurphy allowMurphyPresses coexistenceRules
      hoganBirdieMurphy={supported} onChange={(value) => { setDeclaration(value); onChange(value); }} />;
  }
  render(<Editor />);
  return { user: setupUser(), onChange };
}

describe('Hogan with a birdie Murphy in score entry', () => {
  it('calls Murphy for birdie from the start when Hogan and Dime are already ticked', async () => {
    const { user, onChange } = renderControls();
    await user.click(hogan());
    await user.click(dime());
    await user.click(murphy());
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ counts: { hogan: 1, dime: 1 },
      calls: [{ kind: 'murphy', murphyTarget: 'birdie' }] });
    expect(forBirdie()).toBeChecked();
    // Back to par would contradict the Hogan.
    expect(forBirdie()).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('opens Hogan once an existing par Murphy is changed to birdie', async () => {
    const { user } = renderControls();
    await user.click(murphy());
    expect(forBirdie()).not.toBeChecked();
    expect(hogan()).toBeDisabled();
    await user.click(forBirdie());
    expect(hogan()).toBeEnabled();
  });

  it('lets Hogan, Dime and a missed birdie Murphy stand together when the golfer makes par', async () => {
    const { user, onChange } = renderControls({ strokes: 5 });
    await user.click(hogan());
    await user.click(dime());
    await user.click(murphy());
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ counts: { hogan: 1, dime: 1 }, calls: [{ murphyTarget: 'birdie' }] });
    expect(screen.getByText(/Missed · opponents earn · needs 4 or better/)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps Dime closed beside a missed birdie Murphy when the API does not advertise it', async () => {
    const { user } = renderControls({ strokes: 5, supported: false });
    await user.click(murphy());
    await user.click(forBirdie());
    expect(dime()).toBeDisabled();
  });

  it.each([
    ['on a par 3, where Murphy cannot be called for birdie', { par: 3 }],
    ['when the API does not advertise the pair', { supported: false }],
  ])('keeps Murphy closed beside a Hogan %s', async (_case, options) => {
    const { user } = renderControls(options);
    await user.click(hogan());
    expect(murphy()).toBeDisabled();
    expect(screen.getByText(/Clear this golfer.s Hogan before calling Murphy/)).toBeVisible();
  });
});
