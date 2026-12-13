import { describe, expect, it } from 'vitest';
import { newGameDraft, setFormat, setGameKind } from './game-draft';
import type { GameDraft } from './game-draft';
import type { BasisContext } from './handicap-basis';
import { basisChoices, basisHint, currentBasis, withHandicapBasis } from './handicap-basis';

const open: BasisContext = { gameHandicapsSupported: true, setupLocked: false, scoredSettingsSupported: false };
const oldApi: BasisContext = { ...open, gameHandicapsSupported: false };
const scored: BasisContext = { ...open, setupLocked: true };

function labels(draft: GameDraft, context: BasisContext): readonly string[] {
  return basisChoices(draft, context).map((choice) => choice.label);
}

function disabledLabels(draft: GameDraft, context: BasisContext): readonly string[] {
  return basisChoices(draft, context).filter((choice) => choice.disabled).map((choice) => choice.label);
}

/** A saved net game from before explicit handicap rules: net, with no rule. */
function legacyNet(): GameDraft {
  const { handicapRule, ...draft } = setGameKind(newGameDraft(true), 'stableford', 4);
  void handicapRule;
  return { ...draft, basis: 'net' };
}

describe('the Net or gross question', () => {
  it('offers Gross, Full handicap and Strokes off low for a game that may be either', () => {
    expect(labels(newGameDraft(true), open)).toEqual(['Gross', 'Full handicap', 'Strokes off low']);
    expect(currentBasis(newGameDraft(true))).toBe('gross');
  });

  it('offers only the net choices a fixed-net game allows', () => {
    expect(labels(setGameKind(newGameDraft(true), 'churchy', 4), open)).toEqual(['Full handicap', 'Strokes off low']);
    const ballDrop = setGameKind(newGameDraft(true), 'ball-drop', 4);
    expect(labels(ballDrop, open)).toEqual(['Full handicap', 'Strokes off low']);
    const twoGross = setFormat(ballDrop, 'ball-drop-two-gross', 4);
    expect(labels(twoGross, open)).toEqual(['Gross']);
  });

  it('keeps a saved legacy rule chosen and offers the explicit rules beside it', () => {
    expect(currentBasis(legacyNet())).toBe('legacy');
    expect(labels(legacyNet(), open)).toEqual(['Gross', 'Full handicap', 'Strokes off low', 'Saved net rule']);
  });

  it('shows plain Net when the API offers no explicit rule, and keeps an explicit saved rule visible', () => {
    expect(labels(newGameDraft(), oldApi)).toEqual(['Gross', 'Net']);
    const savedSo = { ...newGameDraft(true), basis: 'net' as const, handicapRule: 'group-low-v1' as const };
    expect(labels(savedSo, oldApi)).toEqual(['Gross', 'Strokes off low', 'Net']);
    expect(disabledLabels(savedSo, oldApi)).toEqual(['Net']);
  });

  it('treats a net Nines or Sixes with no rule as Full handicap, as it is saved', () => {
    const nines = { ...setGameKind(newGameDraft(), 'nines', 3), basis: 'net' as const };
    expect(currentBasis(nines)).toBe('full');
    expect(labels(nines, oldApi)).toEqual(['Gross', 'Full handicap', 'Strokes off low']);
  });

  it('locks a scored SO game to net and every rule change once scoring starts', () => {
    const so = { ...newGameDraft(true), basis: 'net' as const, handicapRule: 'group-low-v1' as const };
    expect(disabledLabels(so, scored)).toEqual(['Gross', 'Full handicap']);
    const full = { ...newGameDraft(true), basis: 'net' as const };
    expect(disabledLabels(full, scored)).toEqual(['Strokes off low']);
  });

  it('lets a scored legacy game go to gross and back to its saved net rule', () => {
    const legacy = legacyNet();
    const gross = withHandicapBasis(legacy, 'gross');
    expect(labels(gross, scored)).toEqual(['Gross', 'Full handicap', 'Strokes off low', 'Saved net rule']);
    expect(disabledLabels(gross, scored)).toEqual(['Full handicap', 'Strokes off low']);
    expect(withHandicapBasis(gross, 'legacy')).toEqual(legacy);
  });

  it('offers a saved legacy gross game its net option on an old API', () => {
    const { handicapRule, ...gross } = newGameDraft(true);
    void handicapRule;
    expect(labels(gross, oldApi)).toEqual(['Gross', 'Net']);
    expect(disabledLabels(gross, oldApi)).toEqual([]);
  });

  it('lets a scored Churchie change its rule where the API allows', () => {
    const churchie = setGameKind(newGameDraft(true), 'churchy', 4);
    expect(disabledLabels(churchie, scored)).toEqual(['Strokes off low']);
    expect(disabledLabels(churchie, { ...scored, scoredSettingsSupported: true })).toEqual([]);
  });
});

describe('changing the basis', () => {
  it('sets net with the chosen rule and changes nothing else', () => {
    const gross = newGameDraft(true);
    expect(withHandicapBasis(gross, 'so')).toEqual({ ...gross, basis: 'net', handicapRule: 'group-low-v1' });
    expect(withHandicapBasis(gross, 'full')).toEqual({ ...gross, basis: 'net' });
  });

  it('leaves SO when switching to gross, so a later net choice starts from Full handicap', () => {
    const so = { ...newGameDraft(true), basis: 'net' as const, handicapRule: 'group-low-v1' as const };
    expect(withHandicapBasis(so, 'gross')).toMatchObject({ basis: 'gross', handicapRule: 'full-course-v1' });
  });

  it('never adds a rule to a legacy game unless one is picked', () => {
    const legacy = legacyNet();
    expect(withHandicapBasis(legacy, 'legacy')).not.toHaveProperty('handicapRule');
    expect(withHandicapBasis(withHandicapBasis(legacy, 'gross'), 'legacy')).not.toHaveProperty('handicapRule');
    expect(withHandicapBasis(legacy, 'full')).toMatchObject({ basis: 'net', handicapRule: 'full-course-v1' });
  });
});

describe('the basis hint', () => {
  it('names the Stableford allowance, which still scales a full handicap', () => {
    const stableford = { ...newGameDraft(true), basis: 'net' as const, allowance: '85' };
    expect(basisHint(stableford)).toBe('Each golfer gets 85% of their Course Handicap, on their own tees. '
      + 'Change the allowance under Advanced.');
    const skins = { ...setGameKind(newGameDraft(true), 'skins', 4), basis: 'net' as const };
    expect(basisHint(skins)).toContain('full Course Handicap');
  });
});
