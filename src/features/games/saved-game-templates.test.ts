import { describe, expect, it } from 'vitest';
import { templateGameSettings } from '../../contracts/game-templates';
import { dotsSpecialCatalog } from '../../domain/dots';
import type { RoundGameDefinition } from '../../domain/games';
import { stablefordPoints } from '../../domain/stableford';
import type { TemplateGameSettings } from '../../domain/game-templates';
import type { RoundGroup } from '../../domain/setup';
import type { GameDraft } from './game-draft';
import { buildGame, draftFromGame, newGameDraft, setFormat, setGameKind } from './game-draft';
import type { TemplateAvailability, TemplateContext } from './game-templates';
import type { SavedGameSettingsTemplate } from './saved-game-templates';
import { applySavedGameTemplate, savedTemplateAvailable } from './saved-game-templates';

const golfer = (number: number) => `00000000-0000-4000-8000-0000000004${String(number).padStart(2, '0')}`;
/** This round: a foursome in group 1 and a threesome in group 2, none of whom the template ever saw. */
const foursome = [golfer(1), golfer(2), golfer(3), golfer(4)];
const threesome = [golfer(5), golfer(6), golfer(7)];
const groups: readonly RoundGroup[] = [{ number: 1, playerIds: foursome }, { number: 2, playerIds: threesome }];
const roster = [...foursome, ...threesome];
const other = (number: number) => `00000000-0000-4000-8000-0000000009${String(number).padStart(2, '0')}`;
const elsewhere = [other(1), other(2), other(3), other(4)];

function context(overrides: Partial<TemplateContext> = {}): TemplateContext {
  return { rosterCount: roster.length, groups, preferredGroupNumber: undefined, explicitHandicapRules: true,
    dotsIndividualPlayerCounts: [1, 2, 3, 4], dotsSpecialKinds: dotsSpecialCatalog.map((special) => special.kind),
    dotsManualSweepSupported: true, nassauTurnPressSupported: true, ...overrides };
}

function saved(game: RoundGameDefinition, name = 'Fictional Template'): SavedGameSettingsTemplate {
  const settings = templateGameSettings(game);
  if (settings === null) throw new Error('Expected the fictional game to become a template');
  return { id: other(50), name, content: { kind: 'game', game: settings } };
}

/** Assigns this round's golfers to the sides or teams the form leaves for the organizer to fill. */
function assignGolfers(draft: GameDraft): GameDraft {
  const sides = draft.nassauSides?.map((side, index) => {
    const start = index === 0 ? 0 : draft.nassauSides?.slice(0, index).reduce((sum, entry) => sum + entry.playerIds.length, 0) ?? 0;
    return { ...side, playerIds: foursome.slice(start, start + side.playerIds.length) };
  });
  const teams = draft.teams?.map((team, index) => ({
    ...team, playerIds: roster.slice(index * team.playerIds.length, (index + 1) * team.playerIds.length),
  }));
  return { ...draft, ...(sides ? { nassauSides: sides } : {}), ...(teams ? { teams } : {}) };
}

/** Applies the template to a fresh form here, saves the game and reads its settings back. */
function roundTrip(game: RoundGameDefinition): { settings: TemplateGameSettings | null; built: RoundGameDefinition } {
  // Ball Drop teams are foursomes, so its round is just the foursome.
  const players = game.kind === 'ball-drop' ? foursome : roster;
  const applied = applySavedGameTemplate(newGameDraft(true), saved(game), context({ rosterCount: players.length }));
  const built = buildGame(assignGolfers(applied.draft), players);
  if (built === null) throw new Error('Expected the applied template to build a game');
  return { settings: templateGameSettings(built), built };
}

const gameId = other(60);
const savedGames = {
  'net stableford': { id: gameId, name: 'Old', preset: 'modified', basis: 'net', handicapAllowancePercent: 85,
    points: stablefordPoints('modified'), handicapRule: 'group-low-v1' },
  skins: { id: gameId, name: 'Old', kind: 'skins', version: 1, basis: 'net', carryovers: false,
    handicapRule: 'full-course-v1' },
  'stroke play': { id: gameId, name: 'Old', kind: 'stroke-play', version: 1, basis: 'gross' },
  'ball drop': { id: gameId, name: 'Old', kind: 'ball-drop', version: 1, basis: 'net', format: 'ball-drop-two-net',
    handicapRule: 'full-course-v1', teams: [{ id: other(70), name: 'Team 1', playerIds: elsewhere }] },
  nassau: { id: gameId, name: 'Old', kind: 'nassau', version: 1, basis: 'net', groupNumber: 3,
    variant: 'two-v-two-best-ball', handicapRule: 'group-low-v1', playOrder: 'shared-group-v1',
    sides: [{ id: other(71), name: 'Side A', playerIds: elsewhere.slice(0, 2) },
      { id: other(72), name: 'Side B', playerIds: elsewhere.slice(2) }],
    stakes: { frontMinor: 200, backMinor: 300, overallMinor: 500, currency: 'USD' }, automaticPresses: true },
  'turn-press nassau': { id: gameId, name: 'Old', kind: 'nassau', version: 1, basis: 'net', groupNumber: 3,
    variant: 'singles', handicapRule: 'full-course-v1', playOrder: 'shared-group-v1', turnPress: 'one-down-v1',
    sides: [{ id: other(71), name: 'Side A', playerIds: [other(1)] }, { id: other(72), name: 'Side B', playerIds: [other(2)] }],
    stakes: { frontMinor: 500, backMinor: 500, overallMinor: 1000, currency: 'USD' }, automaticPresses: false },
  'match play': { id: gameId, name: 'Old', kind: 'match-play', version: 1, basis: 'gross', groupNumber: 3,
    variant: 'singles', sides: [{ id: other(71), name: 'Side A', playerIds: [other(1)] },
      { id: other(72), name: 'Side B', playerIds: [other(2)] }],
    stakes: { frontMinor: 0, backMinor: 0, overallMinor: 1000, currency: 'USD' }, automaticPresses: false },
  wolf: { id: gameId, name: 'Old', kind: 'wolf', version: 2, basis: 'net', groupNumber: 3, playerIds: elsewhere,
    allowPig: true, stakeMinor: 150, highLowSweep: true, orderMode: 'first-tee-v1', handicapRule: 'full-course-v1' },
  sixes: { id: gameId, name: 'Old', kind: 'sixes', version: 1, basis: 'net', groupNumber: 3, playerIds: elsewhere,
    rotationHoles: 3, orderMode: 'approach', highLowSweep: true, stakeMinor: 50, handicapRule: 'full-course-v1' },
  nines: { id: gameId, name: 'Old', kind: 'nines', version: 1, basis: 'gross', groupNumber: 3,
    playerIds: elsewhere.slice(0, 3), stakeMinor: 25 },
  'individual dots': { id: gameId, name: 'Old', kind: 'dots', version: 1, mode: 'individual', groupNumber: 3,
    playerIds: elsewhere, specials: [{ kind: 'birdie', units: 2 }, { kind: 'sandy', units: 1 }], stakeMinor: 100 },
  'rotating dots': { id: gameId, name: 'Old', kind: 'dots', version: 3, mode: 'rotating', rotationHoles: 6,
    orderMode: 'approach', highLow: { version: 2, handicapRule: 'group-low-v1' }, groupNumber: 3, playerIds: elsewhere,
    specials: [{ kind: 'birdie', units: 1 }], stakeMinor: 200 },
  churchie: { id: gameId, name: 'Old', kind: 'churchy', version: 3, basis: 'net', currency: 'USD', groupNumber: 3,
    amountPerDotMinor: 75, playerIds: elsewhere, orderMode: 'tee', specials: [{ kind: 'eagle', units: 4 }],
    handicapRule: 'full-course-v1' },
} satisfies Record<string, RoundGameDefinition>;

describe('applying a saved game template', () => {
  it.each(Object.entries<RoundGameDefinition>(savedGames))('%s comes back with the same settings and this round\'s golfers', (_label, game) => {
    const { settings, built } = roundTrip(game);
    expect(settings).toEqual(templateGameSettings(game));
    expect(JSON.stringify(built)).not.toContain('-0000000009');
  });

  it('names the game after the template and keeps that name when the form switches kinds', () => {
    const applied = applySavedGameTemplate(newGameDraft(true), saved(savedGames.skins, 'Fall Skins'), context());
    expect(applied.draft.name).toBe('Fall Skins');
    expect(setGameKind(applied.draft, 'stroke-play', roster.length).name).toBe('Fall Skins');
  });

  it('picks the group the organizer was already on when it fits', () => {
    const applied = applySavedGameTemplate(newGameDraft(true), saved(savedGames.nines), context({ preferredGroupNumber: 2 }));
    expect(applied.draft).toMatchObject({ groupNumber: 2, ninesPlayers: threesome });
  });

  it('leaves out specials this API cannot take, and says which', () => {
    const applied = applySavedGameTemplate(newGameDraft(true), saved(savedGames['individual dots']),
      context({ dotsSpecialKinds: ['birdie'] }));
    expect(applied.draft.dotsSpecials).toEqual([{ kind: 'birdie', units: 2 }]);
    expect(applied.leftOut).toEqual([{ kind: 'sandy', reason: 'api' }]);
  });

  it('clears settings the template leaves out, even when the form held the same game type', () => {
    // The form holds rotating Dots with High/Low; the template is individual Dots without it.
    const form = draftFromGame(savedGames['rotating dots']);
    const applied = applySavedGameTemplate(form, saved(savedGames['individual dots']), context());
    expect(applied.draft.dotsHighLow).toBeUndefined();
    expect(applied.draft.dotsHighLowHandicapRule).toBeUndefined();
    expect(buildGame(applied.draft, roster)).toMatchObject({ kind: 'dots', mode: 'individual' });
  });

  it('turns a team Stableford form back into the individual game the template saved', () => {
    const team = setFormat(newGameDraft(true), 'two-net-better-ball', roster.length);
    expect(team.format).toBe('two-net-better-ball');
    const applied = applySavedGameTemplate(team, saved(savedGames['net stableford']), context());
    expect(applied.draft.format).toBeUndefined();
    expect(applied.draft.teams).toBeUndefined();
  });

  it('gives a partnered Dots template a foursome even when a threesome was the group in use', () => {
    const applied = applySavedGameTemplate(newGameDraft(true), saved(savedGames['rotating dots']),
      context({ preferredGroupNumber: 2 }));
    expect(applied.draft).toMatchObject({ groupNumber: 1, dotsPlayerIds: foursome });
  });

  it('keeps a manual Sweep chosen next to High/Low, and Churchie specials outside the Dots flags', () => {
    const sweep = { ...savedGames['rotating dots'], sweepRule: 'manual-v1' as const,
      specials: [{ kind: 'birdie' as const, units: 1 }, { kind: 'sweep' as const, units: 1 }] };
    const dots = applySavedGameTemplate(newGameDraft(true), saved(sweep), context());
    expect(dots.draft.dotsSpecials?.map((special) => special.kind)).toEqual(['birdie', 'sweep']);
    const churchie = { ...savedGames.churchie, specials: [{ kind: 'other' as const, units: 1 }] };
    const applied = applySavedGameTemplate(newGameDraft(true), saved(churchie),
      context({ dotsSpecialKinds: ['birdie'], dotsManualSweepSupported: false }));
    expect(applied.draft.churchieSpecialSelections).toEqual([{ kind: 'other', units: 1 }]);
    expect(applied.leftOut).toEqual([]);
  });

  it('keeps a turn-press template\'s turn press, and leaves it out where the API does not advertise it', () => {
    const template = saved(savedGames['turn-press nassau']);
    expect(applySavedGameTemplate(newGameDraft(true), template, context()).draft.turnPress).toBe('one-down-v1');
    const unsupported = applySavedGameTemplate(newGameDraft(true), template, context({ nassauTurnPressSupported: false }));
    expect(unsupported.draft.kind).toBe('nassau');
    expect(unsupported.draft).not.toHaveProperty('turnPress');
  });

  it('turns the turn press off when a plain Nassau template replaces a turn-press form', () => {
    const form = applySavedGameTemplate(newGameDraft(true), saved(savedGames['turn-press nassau']), context()).draft;
    const plain = applySavedGameTemplate(form, saved(savedGames.nassau), context()).draft;
    expect(plain).not.toHaveProperty('turnPress');
  });

  it('drops the explicit handicap rule for an API that saves only the legacy rule', () => {
    const applied = applySavedGameTemplate(newGameDraft(), saved(savedGames.skins), context({ explicitHandicapRules: false }));
    expect(applied.draft.handicapRule).toBeUndefined();
    expect(applied.draft.basis).toBe('net');
  });
});

describe('saved template availability', () => {
  const open: TemplateAvailability = { internalOnly: false, setupLocked: false,
    supportedGameKinds: ['stableford', 'skins', 'ball-drop', 'nassau', 'wolf', 'dots', 'nines', 'sixes'],
    wolfV2Supported: true, wolfOrderSupported: true, ballDropThreeNetSupported: false, dotsV3Supported: false,
    churchieCreatable: false };

  it('follows the same capability rules as the built-in templates', () => {
    expect(savedTemplateAvailable(saved(savedGames.wolf), open)).toBe(true);
    expect(savedTemplateAvailable(saved(savedGames.wolf), { ...open, wolfOrderSupported: false })).toBe(false);
    expect(savedTemplateAvailable(saved(savedGames['rotating dots']), open)).toBe(false);
    expect(savedTemplateAvailable(saved(savedGames['individual dots']), open)).toBe(true);
    expect(savedTemplateAvailable(saved(savedGames.churchie), open)).toBe(false);
    expect(savedTemplateAvailable(saved(savedGames['match play']), open)).toBe(false);
    expect(savedTemplateAvailable(saved(savedGames.nassau), { ...open, setupLocked: true })).toBe(false);
    expect(savedTemplateAvailable(saved(savedGames.skins), { ...open, internalOnly: true })).toBe(false);
  });

  it('needs Ball Drop 3 Net advertised for a 3 Net template', () => {
    const threeNet: RoundGameDefinition = { id: gameId, name: 'Old', kind: 'ball-drop', version: 1, basis: 'net',
      format: 'ball-drop-three-net', teams: [{ id: other(70), name: 'Team 1', playerIds: elsewhere }] };
    expect(savedTemplateAvailable(saved(threeNet), open)).toBe(false);
    expect(savedTemplateAvailable(saved(threeNet), { ...open, ballDropThreeNetSupported: true })).toBe(true);
  });
});
