import { describe, expect, it } from 'vitest';
import { churchieFixture } from '../../domain/churchie.test-support';
import { dotsSpecialCatalog } from '../../domain/dots';
import type { RoundGameKind } from '../../domain/games';
import { buildGame, newGameDraft, setFormat, setGameKind, setNassauVariant } from './game-draft';
import type { GameTemplate, TemplateAvailability, TemplateContext } from './game-templates';
import { applyGameTemplate, gameTemplates, templateAvailable } from './game-templates';

function template(id: string): GameTemplate {
  const found = gameTemplates.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing template ${id}`);
  return found;
}

function context(explicitHandicapRules = true): TemplateContext {
  const f = churchieFixture();
  return { rosterCount: f.cards.length, groups: f.snapshot.groups, preferredGroupNumber: undefined, explicitHandicapRules,
    dotsIndividualPlayerCounts: [1, 2, 3, 4], dotsSpecialKinds: everySpecial, dotsManualSweepSupported: true };
}

const everySpecial = dotsSpecialCatalog.map((special) => special.kind);

const everyKind: readonly RoundGameKind[] = ['stableford', 'ball-drop', 'skins', 'stroke-play', 'nassau', 'match-play',
  'wolf', 'sixes', 'nines', 'dots'];

/** A round where the API advertises every template's game and setup is still open. */
function openRound(): TemplateAvailability {
  return { internalOnly: false, setupLocked: false, supportedGameKinds: everyKind, wolfV2Supported: true,
    wolfOrderSupported: true, ballDropThreeNetSupported: true, dotsV3Supported: true, churchieCreatable: true };
}

function availableIds(availability: TemplateAvailability): readonly string[] {
  return gameTemplates.filter((entry) => templateAvailable(entry, availability)).map((entry) => entry.id);
}

describe('built-in game templates', () => {
  it('lists the group\'s eight games first, in the chosen order, and sends the rest to More', () => {
    const common = gameTemplates.filter((entry) => entry.more !== true).map((entry) => entry.id);
    expect(common).toEqual(['dots-threes', 'dots-sixes', 'dots', 'churchie', 'wolf', 'nines', 'nassau-5-net', 'ball-drop']);
    expect(gameTemplates.slice(0, common.length).map((entry) => entry.id)).toEqual(common);
  });

  it('fills a net Stableford with full Course Handicap and the standard points table', () => {
    const draft = applyGameTemplate(newGameDraft(true), template('net-stableford'), context());
    // A Stableford draft leaves its kind unset, which means Stableford.
    expect(draft.kind ?? 'stableford').toBe('stableford');
    expect(draft).toMatchObject({ basis: 'net', handicapRule: 'full-course-v1', preset: 'standard',
      allowance: '100', allowanceConfigured: true });
    expect(draft.format).toBeUndefined();
    expect(buildGame(draft)).toMatchObject({ basis: 'net', handicapAllowancePercent: 100 });
  });

  it('returns a team Stableford to individual play and standard points', () => {
    const team = setFormat(newGameDraft(true), 'two-net-better-ball', 4);
    const draft = applyGameTemplate({ ...team, preset: 'modified' }, template('gross-stableford'), context());
    expect(draft.format).toBeUndefined();
    expect(draft.teams).toBeUndefined();
    expect(draft).toMatchObject({ basis: 'gross', preset: 'standard' });
  });

  it('fills a $5 net Nassau for the first eligible playing group', () => {
    const draft = applyGameTemplate(newGameDraft(true), template('nassau-5-net'), context());
    expect(draft).toMatchObject({ kind: 'nassau', basis: 'net', nassauStakes: ['5', '5', '5'], nassauVariant: 'singles',
      handicapRule: 'full-course-v1', playOrder: 'shared-group-v1', groupNumber: 1, automaticPresses: false });
  });

  it('keeps the saved legacy net rule when the API takes no explicit handicap rules', () => {
    const draft = applyGameTemplate(newGameDraft(), template('net-skins'), context(false));
    expect(draft).toMatchObject({ kind: 'skins', basis: 'net', carryovers: false });
    expect(draft.handicapRule).toBeUndefined();
  });

  it('turns carries off and replaces SO when a gross Skins template is picked', () => {
    const skins = { ...setGameKind(newGameDraft(true), 'skins', 4), carryovers: true, handicapRule: 'group-low-v1' as const,
      basis: 'net' as const };
    const draft = applyGameTemplate(skins, template('gross-skins'), context());
    expect(draft).toMatchObject({ kind: 'skins', basis: 'gross', carryovers: false, handicapRule: 'full-course-v1' });
  });

  it('keeps a custom game name the scorer typed', () => {
    const named = { ...newGameDraft(true), name: 'Fictional Saturday game', preserveName: true };
    expect(applyGameTemplate(named, template('net-skins'), context()).name).toBe('Fictional Saturday game');
    expect(applyGameTemplate(newGameDraft(true), template('net-skins'), context()).name).toBe('Skins');
  });

  it('offers Nassau only when the API advertises it and setup is still open', () => {
    const nassau = template('nassau-5-net');
    const open = openRound();
    expect(templateAvailable(nassau, open)).toBe(true);
    expect(templateAvailable(nassau, { ...open, supportedGameKinds: undefined })).toBe(false);
    expect(templateAvailable(nassau, { ...open, supportedGameKinds: ['stableford'] })).toBe(false);
    expect(templateAvailable(nassau, { ...open, setupLocked: true })).toBe(false);
    expect(templateAvailable(template('net-skins'), { ...open, setupLocked: true })).toBe(true);
  });

  it('offers nothing to a golfer who manages only their own group games', () => {
    expect(availableIds({ ...openRound(), internalOnly: true })).toEqual([]);
  });

  it('closes Match Play, Wolf, Sixes, Nines, Dots and Churchie once scoring locks setup, as the Game type list does', () => {
    const locked = availableIds({ ...openRound(), setupLocked: true });
    for (const id of ['match-play-5-net', 'wolf', 'sixes', 'threes', 'nines', 'dots', 'dots-threes', 'churchie']) {
      expect(locked).not.toContain(id);
    }
    for (const id of ['ball-drop', 'ball-drop-three-net', 'net-stroke-play', 'gross-stroke-play']) {
      expect(locked).toContain(id);
    }
  });

  it('follows advertised kinds and versions for the new templates', () => {
    const older = availableIds({ ...openRound(), supportedGameKinds: ['stableford', 'ball-drop', 'skins'],
      wolfV2Supported: false, wolfOrderSupported: false, ballDropThreeNetSupported: false, dotsV3Supported: false,
      churchieCreatable: false });
    expect(older).toEqual(['ball-drop', 'net-stableford', 'gross-stableford', 'net-skins', 'gross-skins']);
    // Both rotating Dots templates need version 3 Dots.
    expect(availableIds({ ...openRound(), dotsV3Supported: false })).not.toContain('dots-sixes');
    // Wolf is advertised, but only legacy version 1: a new game would need version 2.
    expect(availableIds({ ...openRound(), wolfV2Supported: false })).not.toContain('wolf');
    // The template saves a first-tee order, which needs its own advertised capability.
    expect(availableIds({ ...openRound(), wolfOrderSupported: false })).not.toContain('wolf');
  });
});

describe('templates for Ball Drop, Stroke Play and Match Play', () => {
  it('fills a 1 Net + 1 Gross Ball Drop on full Course Handicap with empty foursome teams', () => {
    const draft = applyGameTemplate(newGameDraft(true), template('ball-drop'), context());
    expect(draft).toMatchObject({ kind: 'ball-drop', format: 'ball-drop-net-gross', basis: 'net',
      handicapRule: 'full-course-v1', name: 'Ball Drop' });
    expect(draft.teams?.[0]?.playerIds).toEqual(['', '', '', '']);
  });

  it('replaces SO and 2 Gross when the 3 Net Ball Drop template is picked', () => {
    const ballDrop = setFormat(setGameKind(newGameDraft(true), 'ball-drop', 4), 'ball-drop-two-gross', 4);
    const draft = applyGameTemplate({ ...ballDrop, handicapRule: 'group-low-v1' }, template('ball-drop-three-net'),
      context());
    expect(draft).toMatchObject({ kind: 'ball-drop', format: 'ball-drop-three-net', basis: 'net',
      handicapRule: 'full-course-v1' });
  });

  it('fills net and gross Stroke Play that build valid games', () => {
    const net = applyGameTemplate(newGameDraft(true), template('net-stroke-play'), context());
    expect(buildGame(net)).toMatchObject({ kind: 'stroke-play', basis: 'net', handicapRule: 'full-course-v1' });
    const gross = applyGameTemplate({ ...net, handicapRule: 'group-low-v1' }, template('gross-stroke-play'), context());
    expect(gross).toMatchObject({ kind: 'stroke-play', basis: 'gross', handicapRule: 'full-course-v1' });
  });

  it('fills a $5 net Match Play with one match stake and no front or back money', () => {
    const draft = applyGameTemplate(newGameDraft(true), template('match-play-5-net'), context());
    expect(draft).toMatchObject({ kind: 'match-play', basis: 'net', nassauStakes: ['0', '0', '5'],
      nassauVariant: 'singles', groupNumber: 1, automaticPresses: false });
    // Match Play has no starting-hole order of its own; only Nassau saves one.
    expect(draft.playOrder).toBeUndefined();
  });

  it('returns a customized three-way Match Play with presses to one singles match when picked again', () => {
    const custom = { ...setNassauVariant(setGameKind(newGameDraft(true), 'match-play', 4), 'three-way'),
      automaticPresses: true, nassauStakes: ['0', '0', '20'] };
    const draft = applyGameTemplate(custom, template('match-play-5-net'), context());
    expect(draft).toMatchObject({ nassauVariant: 'singles', automaticPresses: false, nassauStakes: ['0', '0', '5'] });
    expect(draft.nassauSides).toHaveLength(2);
  });

  it('keeps singles golfers already chosen when the Match Play template is picked again', () => {
    const singles = setGameKind(newGameDraft(true), 'match-play', 4);
    const sides = (singles.nassauSides ?? []).map((side, index) => ({ ...side, playerIds: [`fictional-${String(index)}`] }));
    const draft = applyGameTemplate({ ...singles, nassauSides: sides }, template('match-play-5-net'), context());
    expect(draft.nassauSides).toEqual(sides);
  });
});

describe('templates for Wolf, Sixes and Nines', () => {
  it('fills an earned-dot Wolf with the order chosen on the first tee', () => {
    const draft = applyGameTemplate(newGameDraft(true), template('wolf'), context());
    expect(draft).toMatchObject({ kind: 'wolf', wolfVersion: 2, wolfOrderMode: 'first-tee-v1', basis: 'net',
      groupNumber: 1, handicapRule: 'full-course-v1' });
    expect(draft.wolfPlayers).toHaveLength(4);
  });

  it('fills gross Sixes and 3s for the saved foursome, named for their rotation', () => {
    const sixes = applyGameTemplate(newGameDraft(true), template('sixes'), context());
    expect(sixes).toMatchObject({ kind: 'sixes', sixesRotationHoles: 6, basis: 'gross', name: 'Sixes', groupNumber: 1 });
    const threes = applyGameTemplate({ ...sixes, basis: 'net', handicapRule: 'group-low-v1' }, template('threes'),
      context());
    expect(threes).toMatchObject({ kind: 'sixes', sixesRotationHoles: 3, basis: 'gross', name: '3s',
      handicapRule: 'full-course-v1' });
  });

  it('fills gross Nines for the saved group of three', () => {
    const f = churchieFixture();
    const ids = f.cards.map((card) => card.playerId);
    const groups = [{ number: 1, playerIds: ids.slice(0, 4) }, { number: 2, playerIds: ids.slice(0, 3) }];
    const draft = applyGameTemplate(newGameDraft(true), template('nines'), { ...context(), groups });
    expect(draft).toMatchObject({ kind: 'nines', basis: 'gross', groupNumber: 2, name: 'Nines' });
    expect(draft.ninesPlayers).toEqual(ids.slice(0, 3));
  });
});

/** Dots specials as kinds, to compare what a template selected. */
function kindsOf(draft: ReturnType<typeof applyGameTemplate>): readonly string[] {
  return (draft.dotsSpecials ?? []).map((special) => special.kind);
}

describe('templates for Dots and Churchie', () => {
  it('fills individual Dots with the Dots common specials individual play can use', () => {
    const draft = applyGameTemplate(newGameDraft(true), template('dots'), context());
    expect(draft).toMatchObject({ kind: 'dots', dotsMode: 'individual', dotsVersion: 1, groupNumber: 1,
      dotsSweepRule: 'manual-v1' });
    // Assassin needs partners, so the common preset leaves it out of individual play.
    expect(kindsOf(draft)).not.toContain('assassin');
    expect(kindsOf(draft)).toHaveLength(dotsSpecialCatalog.length - 1);
    expect(buildGame(draft, draft.dotsPlayers ?? [])).toMatchObject({ kind: 'dots', mode: 'individual',
      sweepRule: 'manual-v1' });
  });

  it('leaves out specials and manual Sweep the API does not advertise', () => {
    const older = { ...context(), dotsSpecialKinds: everySpecial.filter((kind) => kind !== 'other'),
      dotsManualSweepSupported: false };
    const draft = applyGameTemplate(newGameDraft(true), template('dots'), older);
    expect(kindsOf(draft)).not.toContain('other');
    expect(kindsOf(draft)).not.toContain('sweep');
    expect(draft.dotsSweepRule).toBeUndefined();
  });

  it.each([3, 6] as const)('fills %is with partners on approach, strokes off low and common specials', (holes) => {
    const draft = applyGameTemplate(newGameDraft(true), template(holes === 3 ? 'dots-threes' : 'dots-sixes'), context());
    expect(draft).toMatchObject({ kind: 'dots', dotsMode: 'rotating', dotsRotationHoles: holes, dotsVersion: 3,
      dotsOrderMode: 'approach', dotsHighLow: true, dotsHighLowHandicapRule: 'group-low-v1', groupNumber: 1 });
    expect(draft.dotsPlayerIds).toHaveLength(4);
    expect(kindsOf(draft)).toContain('assassin');
    // High/Low already adds the Sweep, so the template leaves the manual one out.
    expect(kindsOf(draft)).not.toContain('sweep');
    expect(buildGame(draft, draft.dotsPlayerIds ?? [])).toMatchObject({ mode: 'rotating', version: 3, rotationHoles: holes,
      orderMode: 'approach', highLow: { version: 2, handicapRule: 'group-low-v1' } });
  });

  it('turns High/Low off when the individual Dots template replaces a 3s draft', () => {
    const threes = applyGameTemplate(newGameDraft(true), template('dots-threes'), context());
    const draft = applyGameTemplate(threes, template('dots'), context());
    expect(draft).toMatchObject({ dotsMode: 'individual', dotsVersion: 1, dotsHighLow: false });
    expect(kindsOf(draft)).not.toContain('assassin');
  });

  it('fills a version 3 Churchie with approach order and the familiar specials', () => {
    const draft = applyGameTemplate(newGameDraft(true), template('churchie'), context());
    expect(draft).toMatchObject({ kind: 'churchy', churchieVersion: 3, churchieOrderMode: 'approach', basis: 'net',
      handicapRule: 'full-course-v1', churchieGroup: 1, name: 'Churchie' });
    expect(draft.churchieSpecialSelections?.find((special) => special.kind === 'birdie')?.units).toBe(2);
  });

  it('restores approach order and the familiar specials when Churchie is picked again', () => {
    const first = applyGameTemplate(newGameDraft(true), template('churchie'), context());
    const changed = { ...first, churchieOrderMode: 'tee' as const,
      churchieSpecialSelections: [{ kind: 'kp' as const, units: 3 }] };
    const draft = applyGameTemplate(changed, template('churchie'), context());
    expect(draft).toMatchObject({ churchieVersion: 3, churchieOrderMode: 'approach', churchieGroup: 1 });
    expect(draft.churchieSpecialSelections).toEqual(first.churchieSpecialSelections);
  });

  it('offers 3s only with version 3 Dots support, and Churchie only when it can be created', () => {
    expect(availableIds({ ...openRound(), dotsV3Supported: false })).not.toContain('dots-threes');
    expect(availableIds({ ...openRound(), dotsV3Supported: false })).toContain('dots');
    expect(availableIds({ ...openRound(), churchieCreatable: false })).not.toContain('churchie');
    expect(availableIds({ ...openRound(), supportedGameKinds: ['stableford'] })).not.toContain('dots');
  });
});
