import { describe, expect, it } from 'vitest';
import type { DotsHoleResult, DotsResults } from '../../domain/dots';
import { dotsPendingNotes } from './dots-pending-notes';

const pars = [4, 3, 5, 4, 3, 5, 3].map((par, index) => ({ number: index + 1, par }));

function hole(number: number, status: DotsHoleResult['status'], reason?: string): DotsHoleResult {
  return { number, status, awards: [], points: [], ...(reason === undefined ? {} : { reason }) };
}

function results(holes: readonly DotsHoleResult[]): DotsResults {
  return { status: 'in-progress', players: [], holes, awards: [], unawarded: [], issues: [] };
}

describe('pending Dots hole notes', () => {
  it('names the earlier hole whose missing KP holds later par 3s', () => {
    const notes = dotsPendingNotes(results([hole(1, 'complete'), hole(2, 'pending', 'missing-contest-decision'),
      hole(5, 'pending', 'earlier-contest-unresolved'), hole(7, 'pending', 'earlier-contest-unresolved')]), pars);
    expect(notes).toEqual([
      { number: 2, text: 'Hole 2: pick the KP winner, or "No one on the green".', contest: true },
      { number: 5, text: "Hole 5: waiting on hole 2's KP, which carries to this hole.", contest: true },
      { number: 7, text: "Hole 7: waiting on hole 2's KP, which carries to this hole.", contest: true },
    ]);
  });

  it('matches a par 5 hold to the earlier par 5, not an earlier par 3', () => {
    const notes = dotsPendingNotes(results([hole(2, 'pending', 'missing-contest-decision'),
      hole(3, 'pending', 'missing-contest-decision'), hole(6, 'pending', 'earlier-contest-unresolved')]), pars);
    expect(notes[1]?.text).toBe('Hole 3: pick the Long Drive and Blue Plate winners, or record that no one qualified.');
    expect(notes[2]?.text).toBe("Hole 6: waiting on hole 3's Long Drive or Blue Plate, which carries to this hole.");
  });

  it('follows play order, so a shotgun start on hole 5 is not held by a later-numbered hole it played first', () => {
    const notes = dotsPendingNotes(results([hole(5, 'pending', 'missing-contest-decision'),
      hole(7, 'pending', 'earlier-contest-unresolved'), hole(2, 'pending', 'earlier-contest-unresolved')]), pars);
    expect(notes.map((note) => note.text)).toEqual([
      'Hole 5: pick the KP winner, or "No one on the green".',
      "Hole 7: waiting on hole 5's KP, which carries to this hole.",
      "Hole 2: waiting on hole 5's KP, which carries to this hole.",
    ]);
  });

  it('falls back to a general wording when no earlier hole is missing its decision', () => {
    const notes = dotsPendingNotes(results([hole(5, 'pending', 'earlier-contest-unresolved'),
      hole(4, 'pending', 'unresolved-call'), hole(1, 'complete')]), pars);
    expect(notes).toEqual([
      { number: 5, text: 'Hole 5: waiting on an earlier KP, which carries to this hole.', contest: true },
      { number: 4, text: 'Hole 4: saved scores or declarations pending.', contest: false },
    ]);
  });
});
