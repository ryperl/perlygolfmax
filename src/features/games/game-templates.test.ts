import { describe, expect, it } from 'vitest';
import { churchieFixture } from '../../domain/churchie.test-support';
import { buildGame, newGameDraft, setFormat, setGameKind } from './game-draft';
import type { GameTemplate, TemplateContext } from './game-templates';
import { applyGameTemplate, gameTemplates, templateAvailable } from './game-templates';

function template(id: string): GameTemplate {
  const found = gameTemplates.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing template ${id}`);
  return found;
}

function context(explicitHandicapRules = true): TemplateContext {
  const f = churchieFixture();
  return { rosterCount: f.cards.length, groups: f.snapshot.groups, preferredGroupNumber: undefined, explicitHandicapRules };
}

describe('built-in game templates', () => {
  it('offers Stableford, Nassau and Skins starting points only', () => {
    expect(new Set(gameTemplates.map((entry) => entry.kind))).toEqual(new Set(['stableford', 'nassau', 'skins']));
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
    const open = { internalOnly: false, setupLocked: false, supportedGameKinds: ['nassau' as const] };
    expect(templateAvailable(nassau, open)).toBe(true);
    expect(templateAvailable(nassau, { ...open, supportedGameKinds: undefined })).toBe(false);
    expect(templateAvailable(nassau, { ...open, supportedGameKinds: ['stableford'] })).toBe(false);
    expect(templateAvailable(nassau, { ...open, setupLocked: true })).toBe(false);
    expect(templateAvailable(template('net-skins'), { ...open, setupLocked: true })).toBe(true);
  });

  it('offers nothing to a golfer who manages only their own group games', () => {
    const internal = { internalOnly: true, setupLocked: false, supportedGameKinds: ['nassau' as const] };
    expect(gameTemplates.filter((entry) => templateAvailable(entry, internal))).toEqual([]);
  });
});
