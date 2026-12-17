import { describe, expect, it } from 'vitest';
import type { RoundGameDefinition } from '../domain/games.js';
import { stablefordPoints } from '../domain/stableford.js';
import type { GameTemplateInput, SavedGameTemplate } from '../domain/game-templates.js';
import { gameTemplateBlockReason, maximumGameTemplates } from '../domain/game-templates.js';
import {
  gameTemplateNameKey, isGameTemplateContent, isGameTemplateInput, isGameTemplateList, isSavedGameTemplate,
  isTemplateGameSettings, templateGameSettings, withoutRoundBoundFields,
} from './game-templates.js';

const golfer = (number: number) => `00000000-0000-4000-8000-0000000001${String(number).padStart(2, '0')}`;
const foursome = [golfer(1), golfer(2), golfer(3), golfer(4)];
const gameId = '00000000-0000-4000-8000-000000000201';
const teamId = (number: number) => `00000000-0000-4000-8000-00000000030${String(number)}`;

/** One saved game of every kind a template can hold, each with its round-bound fields filled in. */
const savedGames = {
  'net stableford': {
    id: gameId, name: 'Fictional Stableford', preset: 'standard', basis: 'net', handicapAllowancePercent: 100,
    points: stablefordPoints('standard'), handicapRule: 'full-course-v1',
  },
  'team stableford': {
    id: gameId, name: 'Fictional Team Stableford', preset: 'standard', basis: 'net', handicapAllowancePercent: 100,
    points: stablefordPoints('standard'), format: 'two-net-better-ball',
    teams: [{ id: teamId(1), name: 'Team 1', playerIds: [golfer(1), golfer(2)] },
      { id: teamId(2), name: 'Team 2', playerIds: [golfer(3), golfer(4)] }],
  },
  skins: { id: gameId, name: 'Fictional Skins', kind: 'skins', version: 1, basis: 'gross', carryovers: true,
    carryOrder: 'shared-group-v1' },
  'stroke play': { id: gameId, name: 'Fictional Stroke Play', kind: 'stroke-play', version: 1, basis: 'gross' },
  'ball drop': {
    id: gameId, name: 'Fictional Ball Drop', kind: 'ball-drop', version: 1, basis: 'net', format: 'ball-drop-net-gross',
    teams: [{ id: teamId(1), name: 'Team 1', playerIds: foursome }],
  },
  nassau: {
    id: gameId, name: 'Fictional Nassau', kind: 'nassau', version: 1, basis: 'net', groupNumber: 2,
    variant: 'two-v-two-best-ball', playOrder: 'shared-group-v1', sidesVersion: 2,
    sides: [{ id: teamId(1), name: 'Side A', playerIds: [golfer(1), golfer(2)] },
      { id: teamId(2), name: 'Side B', playerIds: [golfer(3), golfer(4)] }],
    stakes: { frontMinor: 500, backMinor: 500, overallMinor: 500, currency: 'USD' }, automaticPresses: true,
  },
  'match play': {
    id: gameId, name: 'Fictional Match', kind: 'match-play', version: 1, basis: 'gross', groupNumber: 1,
    variant: 'singles',
    sides: [{ id: teamId(1), name: 'Side A', playerIds: [golfer(1)] },
      { id: teamId(2), name: 'Side B', playerIds: [golfer(2)] }],
    stakes: { frontMinor: 0, backMinor: 0, overallMinor: 500, currency: 'USD' }, automaticPresses: false,
  },
  wolf: {
    id: gameId, name: 'Fictional Wolf', kind: 'wolf', version: 2, basis: 'net', groupNumber: 1, playerIds: foursome,
    allowPig: true, stakeMinor: 100, orderMode: 'first-tee-v1', handicapRule: 'full-course-v1',
  },
  sixes: {
    id: gameId, name: 'Fictional Sixes', kind: 'sixes', version: 1, basis: 'gross', groupNumber: 1,
    playerIds: foursome, rotationHoles: 6, orderMode: 'tee-flip', highLowSweep: false, stakeMinor: null,
  },
  nines: {
    id: gameId, name: 'Fictional Nines', kind: 'nines', version: 1, basis: 'gross', groupNumber: 3,
    playerIds: foursome.slice(0, 3), stakeMinor: 25,
  },
  'fixed dots': {
    id: gameId, name: 'Fictional Partner Dots', kind: 'dots', version: 1, mode: 'fixed', groupNumber: 1,
    playerIds: foursome, partnerIds: [golfer(1), golfer(3), golfer(2), golfer(4)],
    specials: [{ kind: 'birdie', units: 1 }], stakeMinor: 50,
  },
  'individual dots': {
    id: gameId, name: 'Fictional Dots', kind: 'dots', version: 1, mode: 'individual', groupNumber: 1,
    playerIds: foursome, specials: [{ kind: 'birdie', units: 1 }, { kind: 'sandy', units: 2 }], stakeMinor: 100,
  },
  'rotating dots': {
    id: gameId, name: 'Fictional 3s Dots', kind: 'dots', version: 3, mode: 'rotating', rotationHoles: 3,
    orderMode: 'tee-flip', groupNumber: 1, playerIds: foursome, specials: [{ kind: 'birdie', units: 1 }],
    stakeMinor: null, earlierOrders: [[golfer(2), golfer(1), golfer(3), golfer(4)]],
  },
  churchie: {
    id: gameId, name: 'Fictional Churchie', kind: 'churchy', version: 3, basis: 'net', currency: 'USD',
    groupNumber: 1, amountPerDotMinor: 50, playerIds: foursome, orderMode: 'approach',
    specials: [{ kind: 'birdie', units: 1 }],
  },
} satisfies Record<string, RoundGameDefinition>;

function settingsOf(game: RoundGameDefinition) {
  const settings = templateGameSettings(game);
  if (settings === null) throw new Error('Expected the fictional game to become a template');
  return settings;
}

describe('game template settings', () => {
  it.each(Object.entries(savedGames))('keeps %s settings and drops everything tied to the round', (_label, game) => {
    const settings = settingsOf(game);
    for (const field of ['id', 'name', 'groupNumber', 'playerIds', 'teams', 'sides', 'earlierOrders', 'sidesVersion']) {
      expect(Object.hasOwn(settings, field)).toBe(false);
    }
    expect(isTemplateGameSettings(settings)).toBe(true);
    expect(JSON.stringify(settings)).not.toContain('-0000000001');
  });

  it('keeps the stake, specials and handicap rule a template is meant to reuse', () => {
    expect(settingsOf(savedGames.nassau)).toMatchObject({
      stakes: { frontMinor: 500, backMinor: 500, overallMinor: 500, currency: 'USD' }, playOrder: 'shared-group-v1',
      variant: 'two-v-two-best-ball', automaticPresses: true,
    });
    expect(settingsOf(savedGames.wolf)).toMatchObject({ stakeMinor: 100, handicapRule: 'full-course-v1', allowPig: true });
    expect(settingsOf(savedGames['individual dots'])).toMatchObject({
      specials: [{ kind: 'birdie', units: 1 }, { kind: 'sandy', units: 2 }],
    });
  });

  it('refuses settings that still name golfers, a group or sides', () => {
    const settings = settingsOf(savedGames.wolf);
    expect(isTemplateGameSettings({ ...settings, playerIds: foursome })).toBe(false);
    expect(isTemplateGameSettings({ ...settings, groupNumber: 1 })).toBe(false);
    expect(isTemplateGameSettings({ ...settingsOf(savedGames['match play']), sides: [] })).toBe(false);
  });

  it('refuses settings a saved game could not have', () => {
    expect(isTemplateGameSettings({ ...settingsOf(savedGames.skins), carryovers: 'yes' })).toBe(false);
    expect(isTemplateGameSettings({ ...settingsOf(savedGames.nassau), variant: 'four-way' })).toBe(false);
    expect(isTemplateGameSettings({ ...settingsOf(savedGames['team stableford']), format: 'scramble' })).toBe(false);
    expect(isTemplateGameSettings({ kind: 'putting-contest' })).toBe(false);
    expect(isTemplateGameSettings(null)).toBe(false);
  });

  it('never makes a template from older rule versions, printed-order Skins carries or linked Dots', () => {
    const legacyWolf: RoundGameDefinition = {
      id: gameId, name: 'Fictional Old Wolf', kind: 'wolf', version: 1, basis: 'net', groupNumber: 1,
      playerIds: foursome, allowPig: false,
    };
    const linkedDots: RoundGameDefinition = {
      id: gameId, name: 'Fictional Linked Dots', kind: 'dots', version: 1, mode: 'linked', groupNumber: 1,
      playerIds: foursome, specials: [], linkedGameId: teamId(1),
    };
    // Printed-order Skins carries are refused in new games, so they never become a template.
    const legacySkinsCarry: RoundGameDefinition = {
      id: gameId, name: 'Fictional Old Skins', kind: 'skins', version: 1, basis: 'gross', carryovers: true,
    };
    // Setup-order Wolf and printed-order Nassau presses are kept only in the games that already have them.
    const { orderMode, ...setupOrderWolf } = savedGames.wolf;
    const { playOrder, ...printedOrderNassau } = savedGames.nassau;
    expect([orderMode, playOrder]).toEqual(['first-tee-v1', 'shared-group-v1']);
    for (const game of [legacyWolf, linkedDots, legacySkinsCarry, setupOrderWolf, printedOrderNassau]) {
      expect(gameTemplateBlockReason(game)).not.toBeNull();
      expect(templateGameSettings(game)).toBeNull();
    }
    expect(gameTemplateBlockReason(linkedDots)).toBe('Linked Dots belongs to its base game.');
    expect(isTemplateGameSettings(withoutRoundBoundFields(legacyWolf))).toBe(false);
  });

  it('keeps the Nassau turn press in a template, and refuses an unknown rule', () => {
    const turnPressNassau = { ...savedGames.nassau, turnPress: 'one-down-v1' as const };
    expect(gameTemplateBlockReason(turnPressNassau)).toBeNull();
    expect(templateGameSettings(turnPressNassau)).toMatchObject({ turnPress: 'one-down-v1' });
    expect(isTemplateGameSettings(withoutRoundBoundFields(turnPressNassau))).toBe(true);
    const unknownRule = { ...withoutRoundBoundFields(savedGames.nassau), turnPress: 'fictional-later-rule' };
    expect(isTemplateGameSettings(unknownRule)).toBe(false);
  });
});

describe('game template transport', () => {
  const input: GameTemplateInput = {
    name: 'Fictional Fall Wolf', content: { kind: 'game', game: settingsOf(savedGames.wolf) }, usableInQuickRounds: false,
  };
  const saved: SavedGameTemplate = {
    ...input, id: teamId(1), createdAt: '2026-12-13T10:00:00.000Z', updatedAt: '2026-12-13T10:00:00.000Z',
    etag: 'W/"datetime\'2026-12-13T10%3A00%3A00Z\'"',
  };

  it('accepts a named game or specials template and nothing extra', () => {
    expect(isGameTemplateInput(input)).toBe(true);
    expect(isGameTemplateInput({ ...input, content: { kind: 'specials', specials: [{ kind: 'birdie', units: 2 }] } }))
      .toBe(true);
    expect(isGameTemplateInput({ ...input, scores: [] })).toBe(false);
    expect(isGameTemplateInput({ ...input, name: '' })).toBe(false);
    expect(isGameTemplateInput({ ...input, name: ' Padded' })).toBe(false);
    expect(isGameTemplateInput({ ...input, name: 'x'.repeat(61) })).toBe(false);
    expect(isGameTemplateInput({ ...input, usableInQuickRounds: 'yes' })).toBe(false);
  });

  it('accepts a specials list, even empty, only with known specials, each once, with positive whole units', () => {
    const specials = (value: unknown) => isGameTemplateContent({ kind: 'specials', specials: value });
    expect(specials([{ kind: 'birdie', units: 1 }, { kind: 'sandy', units: 3 }])).toBe(true);
    // Device presets may switch every special off, so an empty list is a valid template too.
    expect(specials([])).toBe(true);
    expect(specials([{ kind: 'birdie', units: 1 }, { kind: 'birdie', units: 2 }])).toBe(false);
    expect(specials([{ kind: 'birdie', units: 0 }])).toBe(false);
    expect(specials([{ kind: 'birdie', units: 1.5 }])).toBe(false);
    expect(specials([{ kind: 'fictional-special', units: 1 }])).toBe(false);
    expect(isGameTemplateContent({ kind: 'specials', specials: [{ kind: 'birdie', units: 1 }], game: {} })).toBe(false);
  });

  it('reads a saved list with revisions, and refuses duplicates or more than the cap', () => {
    expect(isSavedGameTemplate(saved)).toBe(true);
    expect(isSavedGameTemplate({ ...saved, etag: '*' })).toBe(false);
    expect(isSavedGameTemplate({ ...saved, ownerObjectId: golfer(1) })).toBe(false);
    expect(isGameTemplateList({ templates: [saved] })).toBe(true);
    expect(isGameTemplateList({ templates: [saved, saved] })).toBe(false);
    const many = Array.from({ length: maximumGameTemplates + 1 }, (_, index) => ({
      ...saved, id: `00000000-0000-4000-8000-${String(900 + index).padStart(12, '0')}`,
    }));
    expect(isGameTemplateList({ templates: many })).toBe(false);
  });

  it('compares names without case', () => {
    expect(gameTemplateNameKey('Fall Dots')).toBe(gameTemplateNameKey('fall DOTS'));
    // Final and medial sigma are one letter in two forms, so these three names are the same name.
    expect(gameTemplateNameKey('ΟΣ')).toBe(gameTemplateNameKey('οσ'));
    expect(gameTemplateNameKey('ος')).toBe(gameTemplateNameKey('οσ'));
  });
});
