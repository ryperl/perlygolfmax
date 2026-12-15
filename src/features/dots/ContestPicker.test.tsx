import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DotsGameDefinition, DotsHoleRecord } from '../../domain/dots';
import { setupUser } from '../../test/user-event';
import { DotsHoleControls } from './DotsHoleControls';
import { contestChoice, contestOutcomeText, contestRow, hasSecondRow, noQualifierChoice } from './contest-picker.test-support';
import { dotsFixture } from './dots.test-support';

/**
 * The group's contest choices for one hole, kept in local state like the specials step does. Fixed partners:
 * golfers 1 and 2 play golfers 3 and 4.
 */
function contestEditor(game: DotsGameDefinition, par: number, saved?: DotsHoleRecord) {
  const f = dotsFixture();
  const onChange = vi.fn<(record: DotsHoleRecord) => void>();
  function Editor() {
    const [draft, setDraft] = useState<DotsHoleRecord>();
    return <DotsHoleControls game={game} players={f.round.cards} holeNumber={1} par={par} etag="fictional-revision"
      saved={saved} draft={draft} groupOnly disabled={false} coexistenceRules
      onChange={(record) => { setDraft(record); onChange(record); }} />;
  }
  const golfer = (index: number) => f.round.cards.find((card) => card.playerId === f.ids[index])?.displayName ?? '';
  return { Editor, onChange, golfer, ids: f.ids };
}

function partneredGame(specials: DotsGameDefinition['specials']): DotsGameDefinition {
  const f = dotsFixture();
  return { ...f.game, mode: 'fixed', partnerIds: f.ids, specials };
}

describe('category contest picker', () => {
  it('picks 1st and 2nd, explains no Assassin across sides, then names an Assassin for partners', async () => {
    const user = setupUser();
    const game = partneredGame([{ kind: 'kp', units: 1 }, { kind: 'assassin', units: 1 }]);
    const { Editor, onChange, golfer, ids } = contestEditor(game, 3);
    render(<Editor />);
    expect(hasSecondRow('KP')).toBe(false);
    await user.click(contestChoice('KP', '1st', golfer(2)));
    await user.click(contestChoice('KP', '2nd', golfer(0)));
    expect(contestOutcomeText('KP')).toBe(`KP · ${golfer(2)}No Assassin: ${golfer(0)} plays on the other side.`);
    await user.click(contestChoice('KP', '1st', golfer(1)));
    expect(onChange.mock.lastCall?.[0].contests).toEqual([{ kind: 'kp', status: 'awarded', winnerId: ids[1], secondId: ids[0] }]);
    expect(contestOutcomeText('KP')).toBe(`Assassin · ${golfer(1)} + ${golfer(0)}`
      + `Partners hold 1st and 2nd. ${golfer(1)} also takes KP.`);
    expect(screen.getByText('Blue Plate on par 5s works the same way.')).toBeVisible();
  });

  it('shows a blocked golfer disabled with the reason, in both rows', () => {
    const f = dotsFixture();
    const game = partneredGame([{ kind: 'kp', units: 1 }, { kind: 'assassin', units: 1 }, { kind: 'sandy', units: 1 }]);
    const sandy = f.ids[3] ?? '';
    const saved: DotsHoleRecord = { number: 1, gameId: game.id, gameEtag: 'fictional-revision',
      players: [{ playerId: sandy, counts: { sandy: 1 }, calls: [] }],
      contests: [{ kind: 'kp', status: 'awarded', winnerId: f.ids[2] ?? '' }] };
    const { Editor, golfer } = contestEditor(game, 3, saved);
    render(<Editor />);
    expect(contestChoice('KP', '1st', golfer(3))).toBeDisabled();
    expect(contestChoice('KP', '1st', golfer(3))).toHaveAccessibleName(`${golfer(3)} · Sandy`);
    expect(contestChoice('KP', '2nd', golfer(3))).toBeDisabled();
    expect(contestChoice('KP', '1st', golfer(0))).toBeEnabled();
  });

  it('records no one on the green as a carry, and a second tap takes it back to pending', async () => {
    const user = setupUser();
    const { Editor, onChange } = contestEditor(partneredGame([{ kind: 'kp', units: 1 }]), 3);
    render(<Editor />);
    await user.click(noQualifierChoice('KP'));
    expect(onChange.mock.lastCall?.[0].contests).toEqual([{ kind: 'kp', status: 'no-qualifier' }]);
    expect(contestOutcomeText('KP')).toBe('No KP · carriesIt carries to the next par 3.');
    await user.click(noQualifierChoice('KP'));
    expect(onChange.mock.lastCall?.[0].contests).toEqual([]);
    expect(contestOutcomeText('KP')).toContain('KP · pending');
  });

  it('hides second place in individual play, where there is no Assassin', async () => {
    const user = setupUser();
    const f = dotsFixture();
    const game: DotsGameDefinition = { ...f.game, specials: [{ kind: 'long-drive', units: 1 }, { kind: 'blue-plate', units: 1 }] };
    const { Editor, golfer } = contestEditor(game, 5);
    render(<Editor />);
    await user.click(contestChoice('Long Drive', '1st', golfer(0)));
    expect(hasSecondRow('Long Drive')).toBe(false);
    expect(contestOutcomeText('Long Drive')).toBe(`Long Drive · ${golfer(0)}`);
    expect(screen.queryByText(/Long Drive Assassin/)).not.toBeInTheDocument();
  });

  it('keeps KP and Blue Plate for Assassin while switched off, without claiming the contest is won', async () => {
    const user = setupUser();
    const { Editor, golfer } = contestEditor(partneredGame([{ kind: 'assassin', units: 1 }]), 5);
    render(<Editor />);
    expect(screen.queryByRole('region', { name: 'Long Drive' })).not.toBeInTheDocument();
    await user.click(contestChoice('Blue Plate', '1st', golfer(0)));
    expect(contestOutcomeText('Blue Plate')).toBe(`Closest · ${golfer(0)}Blue Plate is off here; it only decides Assassin.`);
  });

  it('works from the keyboard: Tab to a golfer and press Space or Enter', async () => {
    const user = setupUser();
    const { Editor, onChange, ids } = contestEditor(partneredGame([{ kind: 'kp', units: 1 }]), 3);
    render(<Editor />);
    within(contestRow('KP', '1st')).getAllByRole('button')[0]?.focus();
    await user.tab();
    await user.keyboard(' ');
    expect(onChange.mock.lastCall?.[0].contests).toEqual([{ kind: 'kp', status: 'awarded', winnerId: ids[1] }]);
    await user.keyboard('{Enter}');
    expect(onChange.mock.lastCall?.[0].contests).toEqual([]);
  });
});
