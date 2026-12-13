import { describe, expect, it } from 'vitest';
import { fictionalId, fictionalSetup, fictionalWorkspace } from '../../client/catalog.test-support';
import type { EventWorkspace } from '../../domain/setup';
import {
  draftAfterGameSave, inputFrom, sameRoundInput, sameSetupInput, savedSetupChangedElsewhere, setupProblems,
} from './setup-draft';

describe('setup draft presentation', () => {
  it('retains the captured side on reopen and distinguishes returning to a full round', () => {
    const saved = fictionalWorkspace.rounds[0];
    if (!saved) throw new Error('Missing fictional round');
    const input = inputFrom({ ...fictionalWorkspace, rounds: [{ ...saved, roundSide: 'back' }] });
    const round = input.rounds[0];
    if (!round) throw new Error('Missing fictional input');
    expect(round.roundSide).toBe('back');
    expect(sameRoundInput(round, { ...round, roundSide: 'full' })).toBe(false);
  });
  it('retains end dates, detects clearing and explains invalid date ranges', () => {
    const input = inputFrom({ ...fictionalWorkspace, event: { ...fictionalWorkspace.event,
      startDate: '2026-11-06', endDate: '2026-11-10' } });
    expect(input.endDate).toBe('2026-11-10');
    expect(sameSetupInput(input, { ...input, endDate: '' })).toBe(false);
    expect(setupProblems({ ...input, endDate: '2026-11-05' })).toContain('Event end date cannot be before the start date.');
  });
  it('retains event/round dates in whole-event drafts and detects schedule-only edits and clearing', () => {
    const round = fictionalSetup.rounds[0];
    const saved = fictionalWorkspace.rounds[0];
    if (!round || !saved) throw new Error('Missing fictional round.');
    const draft = inputFrom({ ...fictionalWorkspace, event: { ...fictionalWorkspace.event, startDate: '2024-02-29' },
      rounds: [{ ...saved, startDate: '2026-11-06' }] });
    expect(draft.startDate).toBe('2024-02-29');
    expect(draft.rounds[0]?.startDate).toBe('2026-11-06');
    expect(sameSetupInput(draft, { ...draft, startDate: '' })).toBe(false);
    expect(sameRoundInput(round, { ...round, startDate: '' })).toBe(true);
    expect(sameRoundInput(round, { ...round, startDate: '2026-11-06' })).toBe(false);
    expect(setupProblems({ ...fictionalSetup, startDate: '2026-02-29',
      rounds: [{ ...round, startDate: '2026-04-31' }] })).toEqual(expect.arrayContaining(['Enter a valid event start date.', 'Round 1: enter a valid round date.']));
  });
  it('preserves saved tee times and detects edits/clear without treating an unset time as required', () => {
    const round = fictionalSetup.rounds[0];
    const saved = fictionalWorkspace.rounds[0];
    if (!round || !saved) throw new Error('Missing fictional round.');
    expect(inputFrom({ ...fictionalWorkspace, rounds: [{ ...saved, teeTime: '08:30' }] }).rounds[0]?.teeTime).toBe('08:30');
    expect(sameRoundInput(round, { ...round, teeTime: '' })).toBe(true);
    expect(sameRoundInput(round, { ...round, teeTime: '08:30' })).toBe(false);
    expect(setupProblems({ ...fictionalSetup, rounds: [{ ...round, teeTime: '24:00' }] })).toContain('Round 1: enter a valid course-local tee time.');
  });
  it('retains group starts and detects starting-hole edits while accepting legacy hole one', () => {
    const initial = fictionalSetup.rounds[0];
    const saved = fictionalWorkspace.rounds[0];
    if (!initial || !saved) throw new Error('Missing fictional round.');
    expect(sameRoundInput(initial, { ...initial, groups: initial.groups.map((group) => ({ ...group, startingHole: 1 })) })).toBe(true);
    const changed = { ...initial, groups: initial.groups.map((group) => ({ ...group, startingHole: 7 })) };
    expect(sameRoundInput(initial, changed)).toBe(false);
    expect(inputFrom({ ...fictionalWorkspace, rounds: [{ ...saved, groups: changed.groups }] }).rounds[0]?.groups)
      .toEqual(changed.groups);
    expect(setupProblems({ ...fictionalSetup, rounds: [{ ...changed, groups: changed.groups.map((group) => ({ ...group, startingHole: 19 })) }] }))
      .toContain('Round 1, group 1: choose a starting hole from 1 to 18.');
  });
  it.each([1, 2, 3])('allows a complete %i-player event draft without placeholder golfers', (count) => {
    const playerIds = fictionalSetup.playerIds.slice(0, count);
    const draft = { ...fictionalSetup, playerIds, rounds: fictionalSetup.rounds.map((round) => ({
      ...round, groups: [{ number: 1, playerIds }],
    })) };
    expect(setupProblems(draft)).toEqual([]);
    expect(setupProblems({ ...draft, playerIds: [] })).toContain('Choose at least one player.');
  });
  it('preserves explicit permission and sparse personal tees through captured round drafts and detects changed assignments', () => {
    const round = fictionalWorkspace.rounds[0];
    if (!round) throw new Error('Missing fictional round.');
    const workspace = { ...fictionalWorkspace, allowPerGolferTees: true, rounds: [{
      ...round, playerTees: [{ playerId: fictionalId(1), profile: { ...round.teeProfile, id: 990 } }],
    }] };
    const draft = inputFrom(workspace);
    expect(draft.allowPerGolferTees).toBe(true);
    expect(draft.rounds[0]?.playerTeeSelections).toEqual([{ playerId: fictionalId(1), teeProfileId: 990 }]);
    expect(sameSetupInput(draft, { ...draft, allowPerGolferTees: false })).toBe(false);
    const first = draft.rounds[0];
    if (!first) throw new Error('Missing fictional round input.');
    expect(sameRoundInput(first, { ...first, playerTeeSelections: [] })).toBe(false);
    expect(inputFrom(fictionalWorkspace).allowPerGolferTees).toBe(false);
  });
  it('uses explicit null for disabled saves, preserves saved competition and compares bindings without order sensitivity', () => {
    const disabled = inputFrom(fictionalWorkspace);
    expect(disabled.overallCompetition).toBeNull();
    const competition = { kind: 'stableford', credit: 'team', roundGames: [
      { roundId: fictionalId(70), gameId: fictionalId(500) }, { roundId: fictionalId(71), gameId: fictionalId(501) },
    ] } as const;
    const enabled = inputFrom({ ...fictionalWorkspace, overallCompetition: competition });
    expect(enabled.overallCompetition).toEqual(competition);
    expect(sameSetupInput(disabled, enabled)).toBe(false);
    expect(sameSetupInput(enabled, { ...enabled, overallCompetition: { ...competition, roundGames: [...competition.roundGames].reverse() } })).toBe(true);
    expect(sameSetupInput(enabled, { ...enabled, overallCompetition: { ...competition, credit: 'individual' } })).toBe(false);
    expect(sameSetupInput(disabled, { ...disabled, overallCompetition: { kind: 'stroke-play', basis: 'gross' } })).toBe(false);
    expect(setupProblems({ ...enabled, overallCompetition: { kind: 'stroke-play', basis: 'net', handicapAllowancePercent: 0 } }))
      .toContain('Review the overall competition settings. Net allowance must be a whole percentage from 1 to 100.');
  });
  it('compares editable inputs, not scoring locks or captured-index observations', () => {
    const saved = inputFrom(fictionalWorkspace);
    expect(sameSetupInput(saved, fictionalSetup)).toBe(true);
    expect(sameSetupInput(saved, inputFrom({
      ...fictionalWorkspace,
      rounds: fictionalWorkspace.rounds.map((round) => ({ ...round, scoringStarted: true })),
    }))).toBe(true);
    expect(setupProblems(saved)).toEqual([]);
  });

  it('detects changed metadata, roster order, round count, tee and group membership', () => {
    for (const draft of [
      { ...fictionalSetup, name: 'Fictional new name' },
      { ...fictionalSetup, location: 'Fictional new location' },
      { ...fictionalSetup, playerIds: [...fictionalSetup.playerIds].reverse() },
      { ...fictionalSetup, rounds: [] },
      { ...fictionalSetup, rounds: fictionalSetup.rounds.map((round) => ({ ...round, teeProfileId: 905 })) },
      { ...fictionalSetup, rounds: fictionalSetup.rounds.map((round) => ({ ...round, groups: [] })) },
      { ...fictionalSetup, rounds: fictionalSetup.rounds.map((round) => ({
        ...round, groups: round.groups.map((group) => ({ ...group, playerIds: [...group.playerIds].reverse() })),
      })) },
    ]) expect(sameSetupInput(draft, fictionalSetup)).toBe(false);
    const round = fictionalSetup.rounds[0];
    if (!round) throw new Error('Missing fictional round.');
    expect(sameRoundInput(round, { ...round, name: 'Another fictional round' })).toBe(false);
    expect(sameRoundInput(round, { ...round, courseVersionId: 'b'.repeat(64) })).toBe(false);
  });

  it('gives specific next steps without treating optional location or unknown indices as required', () => {
    expect(setupProblems({ name: '', location: '', playerIds: [], rounds: [] })).toEqual([
      'Enter an event name.', 'Choose at least one player.', 'Add at least one round.',
    ]);
    expect(setupProblems({ ...fictionalSetup, location: '' })).toEqual([]);
    expect(setupProblems({
      ...fictionalSetup,
      rounds: fictionalSetup.rounds.map((round) => ({ ...round, name: '', courseId: '', courseVersionId: '', teeProfileId: 0, groups: [] })),
    })).toEqual(['Round 1: enter a round name.', 'Round 1: choose a saved course.', 'Round 1: assign 4 players to playing groups.']);
    expect(setupProblems({
      ...fictionalSetup, rounds: fictionalSetup.rounds.map((round) => ({ ...round, courseVersionId: '' })),
    })).toEqual(['Round 1: choose a published course version.']);
    expect(setupProblems({
      ...fictionalSetup, rounds: fictionalSetup.rounds.map((round) => ({ ...round, teeProfileId: 0 })),
    })).toEqual(['Round 1: choose a tee profile.']);
  });

  it('identifies unassigned players and oversized groups rather than saying setup is ready', () => {
    const playerIds = [...fictionalSetup.playerIds, fictionalId(5)];
    expect(setupProblems({ ...fictionalSetup, playerIds })).toEqual(['Round 1: assign 1 player to playing groups.']);
    expect(setupProblems({
      ...fictionalSetup, playerIds,
      rounds: fictionalSetup.rounds.map((round) => ({ ...round, groups: [{ number: 1, playerIds }] })),
    })).toEqual(['Round 1, group 1: move players to another group (maximum four).']);
    expect(setupProblems({
      ...fictionalSetup, rounds: [...fictionalSetup.rounds, ...fictionalSetup.rounds],
    })).toEqual(['Review player selections, round names, course versions, tees and group assignments.']);
  });
});

describe('draft after a game save', () => {
  const roundId = fictionalWorkspace.rounds[0]?.id ?? '';
  const bound: EventWorkspace = { ...fictionalWorkspace, etag: 'before-game-save',
    overallCompetition: { kind: 'stableford', credit: 'individual', roundGames: [{ roundId, gameId: fictionalId(801) }] } };
  // Deleting the bound Stableford game drops the round's binding and changes the event revision.
  const unbound: EventWorkspace = { ...bound, etag: 'after-game-save',
    overallCompetition: { kind: 'stableford', credit: 'individual', roundGames: [] } };

  it('takes the new saved setup when the draft was untouched', () => {
    expect(draftAfterGameSave(inputFrom(bound), bound, unbound)).toEqual(inputFrom(unbound));
  });

  it('keeps other edits and takes the new overall binding', () => {
    const edited = { ...inputFrom(bound), name: 'Fictional renamed event' };
    const result = draftAfterGameSave(edited, bound, unbound);
    expect(result.name).toBe('Fictional renamed event');
    expect(result.overallCompetition).toEqual(unbound.overallCompetition);
  });

  it('explains a dropped binding for the saved round by the game save alone', () => {
    expect(savedSetupChangedElsewhere(bound, unbound, roundId)).toBe(false);
  });

  it('spots setup changes the game save cannot explain', () => {
    expect(savedSetupChangedElsewhere(bound, { ...unbound, location: 'Fictional elsewhere' }, roundId)).toBe(true);
    // Another round's binding is not this game save's to drop.
    expect(savedSetupChangedElsewhere(bound, unbound, fictionalId(999))).toBe(true);
  });

  it('treats a round that started scoring meanwhile as a change made elsewhere', () => {
    const started: EventWorkspace = { ...bound, etag: 'after-game-save',
      rounds: bound.rounds.map((round) => ({ ...round, scoringStarted: true })) };
    expect(savedSetupChangedElsewhere(bound, started, roundId)).toBe(true);
  });

  it('treats a binding replaced or added for the saved round as a change made elsewhere', () => {
    const rebound: EventWorkspace = { ...bound, etag: 'after-game-save',
      overallCompetition: { kind: 'stableford', credit: 'individual', roundGames: [{ roundId, gameId: fictionalId(802) }] } };
    expect(savedSetupChangedElsewhere(bound, rebound, roundId)).toBe(true);
    expect(savedSetupChangedElsewhere(unbound, bound, roundId)).toBe(true);
    expect(savedSetupChangedElsewhere(bound, { ...bound, etag: 'after-game-save' }, roundId)).toBe(false);
  });

  it('keeps an overall competition the organizer changed meanwhile', () => {
    const changed = { ...inputFrom(bound), overallCompetition: { kind: 'stroke-play' as const, basis: 'gross' as const } };
    expect(draftAfterGameSave(changed, bound, unbound).overallCompetition).toEqual(changed.overallCompetition);
  });
});
