import { describe, expect, it } from 'vitest';
import { fictionalId } from '../../client/catalog.test-support';
import { maximumExactGamePoints, teamSize } from '../../domain/games';
import { teamLeaderboardGame, teamLeaderboardRound } from '../../client/leaderboard.test-support';
import { addBand, buildGame, defaultGameGroup, draftFromGame, newGameDraft, replaceGame, resetTeamAssignments, setFormat, setGameKind, setPreset, teamDraftFeedback, upgradeChurchieDraft } from './game-draft';
import { churchieFixture } from '../../domain/churchie.test-support';
import { churchiePairs, defaultChurchieSpecials, defaultChurchieSpecialSelections } from '../../domain/churchie';

describe('game drafts', () => {
  it('round-trips custom Churchie names without changing any saved version, and retains them on explicit upgrades', () => {
    const f = churchieFixture();
    const v2 = { ...f.game, version: 2 as const, enabledSpecials: defaultChurchieSpecials };
    const v3 = buildGame({ ...setGameKind(newGameDraft(), 'churchy', 4),
      churchieGroup: f.game.groupNumber, churchiePlayers: f.game.playerIds }, f.game.playerIds);
    if (v3?.kind !== 'churchy') throw new Error('Missing fictional game.');
    for (const game of [f.game, v2, v3]) {
      const custom = { ...game, name: 'Fictional group game' };
      expect(buildGame(draftFromGame(custom), f.game.playerIds)).toEqual(custom);
    }
    expect(upgradeChurchieDraft(draftFromGame({ ...v2, name: 'Fictional legacy challenge' })).name).toBe('Fictional legacy challenge');
  });

  it('defaults names to game types while retaining typed and saved names across kind and preset changes', () => {
    const seed = newGameDraft();
    expect(seed.name).toBe('Stableford');
    let draft = seed;
    for (const [kind, name] of [['wolf', 'Wolf'], ['dots', 'Dots'], ['match-play', 'Match Play'],
      ['nassau', 'Nassau'], ['ball-drop', 'Ball Drop'], ['skins', 'Skins'], ['stroke-play', 'Stroke Play'],
      ['stableford', 'Stableford'], ['churchy', 'Churchie']] as const) {
      draft = setGameKind(draft, kind, 4);
      expect(draft.name).toBe(name);
      expect(draft.id).toBe(seed.id);
      expect(setGameKind({ ...seed, name: 'Fictional custom game' }, kind, 4).name).toBe('Fictional custom game');
    }
    expect(setPreset(seed, 'modified').name).toBe('Stableford');
    expect(setGameKind({ ...seed, preserveName: true }, 'skins', 4).name).toBe('Stableford');
    const game = buildGame(seed);
    if (!game) throw new Error('Missing fictional game.');
    for (const name of ['Stableford', 'Standard Stableford', 'Modified Stableford', 'Fictional saved name']) {
      const saved = draftFromGame({ ...game, name });
      expect(setGameKind(saved, 'skins', 4).name).toBe(name);
      expect(setPreset(saved, 'modified').name).toBe(name);
    }
  });

  it('uses first eligible saved group identity and order without assigning match sides or round-wide teams', () => {
    const ids = Array.from({ length: 8 }, (_, index) => fictionalId(index + 1));
    const groups = [{ number: 9, playerIds: ids.slice(0, 1) },
      { number: 7, playerIds: ids.slice(4).reverse() }, { number: 2, playerIds: ids.slice(0, 4) }];
    const seed = newGameDraft();
    for (const kind of ['wolf', 'churchy'] as const) {
      const draft = defaultGameGroup(setGameKind(seed, kind, 8), groups);
      expect(kind === 'wolf' ? draft.groupNumber : draft.churchieGroup).toBe(7);
      expect(kind === 'wolf' ? draft.wolfPlayers : draft.churchiePlayers).toEqual(groups[1]?.playerIds);
    }
    const dots = setGameKind(seed, 'dots', 8);
    expect(defaultGameGroup(dots, groups)).toMatchObject({ groupNumber: 7, dotsPlayerIds: groups[1]?.playerIds });
    expect(defaultGameGroup(dots, groups, [1, 2, 3, 4])).toMatchObject({ groupNumber: 9, dotsPlayerIds: groups[0]?.playerIds });
    expect(defaultGameGroup({ ...dots, groupNumber: 2 }, groups).dotsPlayerIds).toEqual(groups[2]?.playerIds);
    expect(defaultGameGroup(dots, groups, [])).toBe(dots);
    for (const kind of ['nassau', 'match-play'] as const) {
      const draft = defaultGameGroup(setGameKind(seed, kind, 8), groups);
      expect(draft.groupNumber).toBe(7);
      expect(draft.nassauSides?.map((side) => side.playerIds)).toEqual([[''], ['']]);
    }
    for (const kind of ['stableford', 'skins', 'stroke-play', 'ball-drop'] as const) {
      const draft = setGameKind(seed, kind, 8);
      expect(defaultGameGroup(draft, groups)).toBe(draft);
      expect(draft).not.toHaveProperty('groupNumber');
      expect(draft.teams?.flatMap((team) => team.playerIds).every((id) => id === '') ?? true).toBe(true);
    }
    const wolf = setGameKind(seed, 'wolf', 1);
    expect(defaultGameGroup(wolf, groups.slice(0, 1))).toBe(wolf);
    expect(defaultGameGroup(wolf, groups, [1, 2, 3, 4], 9).groupNumber).toBe(7);
    expect(defaultGameGroup(wolf, groups, [4], 2)).toMatchObject({ groupNumber: 2, wolfPlayers: groups[2]?.playerIds });
  });

  it.each([1, 4, 7, 10, 13, 16])('explicitly upgrades an unstarted legacy order while preserving its first partnership at hole %i', (startingHole) => {
    const f = churchieFixture();
    const legacy = { ...f.game, version: 2 as const, enabledSpecials: defaultChurchieSpecials };
    const draft = draftFromGame(legacy);
    const upgraded = buildGame(upgradeChurchieDraft(draft, startingHole), legacy.playerIds);
    const originalPairs = churchiePairs(legacy.playerIds, startingHole);
    if (upgraded?.kind !== 'churchy' || !originalPairs) throw new Error('Missing fictional game');
    expect(new Set([upgraded.playerIds[0], upgraded.playerIds[3]])).toEqual(new Set(originalPairs[0]));
    expect(draft.churchieVersion).toBe(2);
    expect(upgraded).toMatchObject({ version: 3, orderMode: 'tee' });
  });

  it('creates Churchie v3 defaults without converting saved legacy games, and retains independent groups', () => {
    const f = churchieFixture();
    const legacy = draftFromGame(f.game);
    expect(legacy.churchieVersion).toBe(1);
    expect(buildGame(legacy, f.game.playerIds)).toEqual(f.game);
    expect(buildGame(legacy, f.game.playerIds)).not.toHaveProperty('enabledSpecials');
    const draft = { ...setGameKind(newGameDraft(), 'churchy', f.cards.length),
      churchieGroup: 2, churchiePlayers: f.cards.slice(4).map((card) => card.playerId), amountPerDotMinor: '.50' };
    const built = buildGame(draft, f.cards.map((card) => card.playerId));
    expect(built).toMatchObject({ version: 3, name: 'Churchie', orderMode: 'approach',
      specials: defaultChurchieSpecialSelections, amountPerDotMinor: 50, groupNumber: 2 });
    if (!built || built.kind !== 'churchy') throw new Error('Missing fictional v3 game.');
    expect(buildGame(draftFromGame(built), f.cards.map((card) => card.playerId))).toEqual(built);
    const previousSpelling = { ...built, name: 'Churcie' };
    expect(buildGame(draftFromGame(previousSpelling), f.cards.map((card) => card.playerId))).toEqual(previousSpelling);
    expect(replaceGame([f.game], built)).toEqual([f.game, built]);
    expect(replaceGame([f.game], { ...built, groupNumber: 1, playerIds: f.game.playerIds })).toBeNull();
    const v2 = { ...f.game, version: 2 as const, enabledSpecials: defaultChurchieSpecials };
    expect(buildGame(draftFromGame(v2), f.game.playerIds)).toEqual(v2);
    const upgraded = buildGame(upgradeChurchieDraft(draftFromGame(v2)), f.game.playerIds);
    expect(upgraded).toMatchObject({ version: 3, name: v2.name, orderMode: 'tee',
      specials: defaultChurchieSpecialSelections.filter((special) => special.kind !== 'kp' && special.kind !== 'blue-plate') });
    expect(upgraded?.kind === 'churchy' && upgraded.playerIds).toEqual([
      f.game.playerIds[0], f.game.playerIds[3], f.game.playerIds[2], f.game.playerIds[1],
    ]);
  });
  it.each([2, 12, 40])('builds exact two-person teams for a %i-golfer full roster without an arbitrary cap', (count) => {
    const ids = Array.from({ length: count }, (_, index) => fictionalId(index + 1));
    const draft = setFormat(newGameDraft(), 'two-net-better-ball', count);
    const complete = { ...draft, teams: draft.teams?.map((team, index) => ({ ...team, playerIds: ids.slice(index * 2, index * 2 + 2) })) };
    expect(teamDraftFeedback(complete, ids)).toBeNull();
    expect(buildGame(complete, ids)).not.toBeNull();
    expect(teamDraftFeedback(complete, [...ids, fictionalId(count + 1)])).toContain('cannot form full 2-person teams');
  });
  it.each([4, 12, 40])('builds exact four-person teams for a %i-golfer full roster', (count) => {
    const ids = Array.from({ length: count }, (_, index) => fictionalId(index + 1));
    const draft = setFormat(newGameDraft(), 'four-two-net', count);
    const complete = { ...draft, teams: draft.teams?.map((team, index) => ({ ...team, playerIds: ids.slice(index * 4, index * 4 + 4) })) };
    expect(teamDraftFeedback(complete, ids)).toBeNull();
    expect(buildGame(complete, ids)).not.toBeNull();
    expect(teamDraftFeedback(complete, ids.slice(1))).toContain('cannot form full 4-person teams');
  });
  it('creates a fresh standard seed with 95% allowance and independent points rows', () => {
    const first = newGameDraft();
    const second = newGameDraft();
    expect(first.id).not.toBe(second.id);
    expect(first.allowance).toBe('95');
    expect(first.rows.map((row) => [row.scoreToPar, row.points])).toEqual([
      [-4, '6'], [-3, '5'], [-2, '4'], [-1, '3'], [0, '2'], [1, '1'], [2, '0'],
    ]);
    expect([first.better, first.worse]).toEqual(['6', '0']);
    expect(first.rows).not.toBe(second.rows);
    expect(buildGame(first)?.handicapAllowancePercent).toBe(95);
  });

  it('seeds modified explicitly, preserves identity, and supports contiguous extra bands and editable tails', () => {
    const initial = newGameDraft();
    const modified = setPreset(initial, 'modified');
    expect(modified.id).toBe(initial.id);
    expect(modified.rows.map((row) => [row.scoreToPar, row.points])).toEqual([
      [-3, '8'], [-2, '5'], [-1, '2'], [0, '0'], [1, '-1'], [2, '-2'],
    ]);
    expect([modified.better, modified.worse]).toEqual(['8', '-2']);
    const extended = addBand(addBand({ ...modified, better: '12', worse: '-7' }, 'better'), 'worse');
    expect(buildGame(extended)?.points).toMatchObject({
      betterScorePoints: 12, worseScorePoints: -7,
      rows: [{ scoreToPar: -4, points: 12 }, ...buildGame(modified)?.points?.rows ?? [], { scoreToPar: 3, points: -7 }],
    });
    expect(draftFromGame(buildGame(extended) ?? failGame())).toEqual({ ...extended, allowanceConfigured: true, preserveName: true });
  });

  it.each(['', ' ', '1.2', '1e2', 'Infinity', 'NaN', '9007199254740992', String(maximumExactGamePoints + 1)])(
    'rejects invalid points %j rather than converting blanks to zero', (value) => {
      expect(buildGame({ ...newGameDraft(), better: value })).toBeNull();
      expect(buildGame({ ...newGameDraft(), worse: value })).toBeNull();
      const draft = newGameDraft();
      expect(buildGame({ ...draft, rows: draft.rows.map((row) => ({ ...row, points: value })) })).toBeNull();
    },
  );

  it.each(['', '0', '-1', '101', '1.5', '2e1', '9007199254740992'])('rejects invalid net allowance %j', (allowance) => {
    expect(buildGame({ ...newGameDraft(), basis: 'net', allowance })).toBeNull();
    expect(buildGame({ ...newGameDraft(), basis: 'gross', allowance })?.handicapAllowancePercent).toBe(95);
  });

  it('accepts zero and negative points and allowance boundaries without changing raw strokes', () => {
    for (const allowance of ['1', '100']) {
      const game = buildGame({ ...newGameDraft(), basis: 'net', allowance, better: '0', worse: '-10' });
      expect(game).toMatchObject({
        handicapAllowancePercent: Number(allowance),
        points: { betterScorePoints: 0, worseScorePoints: -10 },
      });
    }
  });

  it('validates names and constructed contiguous rows through the shared guard', () => {
    expect(buildGame({ ...newGameDraft(), name: ' ' })).toBeNull();
    expect(buildGame({ ...newGameDraft(), name: 'x'.repeat(101) })).toBeNull();
    expect(buildGame({ ...newGameDraft(), name: 'Bad\nname' })).toBeNull();
    const draft = newGameDraft();
    expect(buildGame({ ...draft, rows: draft.rows.filter((row) => row.scoreToPar !== 0) })).toBeNull();
  });

  it('bounds extra rows and game count and replaces only the selected definition', () => {
    let draft = newGameDraft();
    for (let index = 0; index < 40; index++) draft = addBand(draft, 'better');
    expect(draft.rows).toHaveLength(32);
    expect(addBand(draft, 'worse')).toBe(draft);
    const first = buildGame(newGameDraft()) ?? failGame();
    const peer = { ...first, id: fictionalId(502), name: 'Fictional peer game' };
    const updated = { ...first, name: 'Fictional edited game' };
    expect(replaceGame([first, peer], updated)).toEqual([updated, peer]);
    const full = Array.from({ length: 16 }, (_, index) => ({ ...first, id: fictionalId(600 + index) }));
    expect(replaceGame(full, first)).toBeNull();
    expect(replaceGame([first, first], updated)).toBeNull();
  });

  it('creates empty team slots without partner inference and preserves explicitly configured allowance', () => {
    const team = setFormat(newGameDraft(), 'two-net-better-ball', 6);
    expect(team.allowance).toBe('100');
    expect(team.basis).toBe('net');
    expect(team.teams).toHaveLength(3);
    expect(team.teams?.flatMap((entry) => entry.playerIds)).toEqual(['', '', '', '', '', '']);
    expect(buildGame(team, teamLeaderboardRound.cards.map((card) => card.playerId))).toBeNull();
    const saved = draftFromGame({ ...teamLeaderboardGame, handicapAllowancePercent: 95 });
    expect(setFormat(saved, 'two-net-aggregate', 6)).toMatchObject({ teams: saved.teams, allowance: '95' });
    expect(setPreset(setFormat(saved, 'two-net-aggregate', 6), 'standard').allowance).toBe('95');
    expect(setFormat({ ...team, allowance: '87', allowanceConfigured: true }, 'four-two-net', 8)).toMatchObject({
      allowance: '87', assignmentsCleared: true, teams: [
        { playerIds: ['', '', '', ''] }, { playerIds: ['', '', '', ''] },
      ],
    });
  });

  it('round-trips valid assignments and rejects missing, duplicate, stale and incompatible rosters', () => {
    const ids = teamLeaderboardRound.cards.map((card) => card.playerId);
    const draft = draftFromGame(teamLeaderboardGame);
    expect(buildGame(draft, ids)).toEqual(teamLeaderboardGame);
    expect(teamDraftFeedback(draft, ids)).toBeNull();
    expect(buildGame(draft, ids.slice(0, 4))).toBeNull();
    expect(buildGame({ ...draft, teams: draft.teams?.map((team) => ({ ...team, playerIds: [ids[0] ?? '', ''] })) }, ids)).toBeNull();
    expect(buildGame({ ...draft, format: 'four-two-net' }, ids)).toBeNull();
    expect(teamDraftFeedback({ ...draft, format: 'four-two-net' }, ids)).toContain('6 golfers cannot form full 4-person teams');
    expect(buildGame({ ...draft, teams: draft.teams?.map((team) => ({ ...team, name: '' })) }, ids)).toBeNull();
    expect(buildGame(draft)).toBeNull();
  });

  it.each([
    ['two-net-better-ball', 'standard'], ['two-net-aggregate', 'standard'],
    ['four-two-net', 'standard'], ['four-two-net', 'modified'],
  ] as const)('builds the requested %s / %s choice with editable independent points and allowance', (format, preset) => {
    const roster = Array.from({ length: 8 }, (_, index) => fictionalId(1000 + index));
    const seed = setPreset(setFormat(newGameDraft(), format, roster.length), preset);
    const draft = { ...seed, allowance: '91', teams: seed.teams?.map((team, index) => ({
      ...team, playerIds: roster.slice(index * teamSize(format), (index + 1) * teamSize(format)),
    })) };
    expect(buildGame(draft, roster)).toMatchObject({ format, preset, basis: 'net', handicapAllowancePercent: 91 });
    expect(setPreset(draft, preset === 'standard' ? 'modified' : 'standard')).toMatchObject({
      format, teams: draft.teams, allowance: '91',
    });
  });

  it('resets team slot count explicitly after roster growth or shrink and retains saved individual allowances', () => {
    const draft = draftFromGame(teamLeaderboardGame);
    expect(resetTeamAssignments(draft, 4).teams).toHaveLength(2);
    expect(resetTeamAssignments(draft, 8).teams).toHaveLength(4);
    expect(resetTeamAssignments(draft, 4).teams?.flatMap((team) => team.playerIds)).toEqual(['', '', '', '']);
    const gross = { id: fictionalId(1100), name: 'Fictional saved gross', preset: 'standard' as const,
      basis: 'gross' as const, handicapAllowancePercent: 100, points: teamLeaderboardGame.points };
    expect(buildGame(draftFromGame(gross))).toEqual(gross);
  });
});

function failGame(): never {
  throw new Error('Expected a valid fictional game.');
}
