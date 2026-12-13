import { describe, expect, it } from 'vitest';
import type { DotsHoleResult, DotsResults } from '../../domain/dots';
import { dotsPendingNotes, dotsPlayedHoles } from './dots-pending-notes';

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
    expect(notes[1]?.text).toBe('Hole 3: record the remaining Long Drive or Blue Plate result, a winner or no one qualified.');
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

  it('uses the general wording, not a KP blame, when the carry is held by something else such as partner order', () => {
    const notes = dotsPendingNotes(results([hole(5, 'pending', 'earlier-contest-unresolved'),
      hole(4, 'pending', 'unresolved-call'), hole(1, 'complete')]), pars);
    expect(notes).toEqual([
      { number: 5, text: 'Hole 5: saved scores or declarations pending.', contest: false },
      { number: 4, text: 'Hole 4: saved scores or declarations pending.', contest: false },
    ]);
  });

  it('leaves out holes not yet reached, but keeps an unplayed earlier hole that a played hole waits on', () => {
    const blank = results([hole(2, 'pending', 'missing-contest-decision'), hole(5, 'pending', 'earlier-contest-unresolved')]);
    expect(dotsPendingNotes(blank, pars, new Set())).toEqual([]);
    const notes = dotsPendingNotes(results([hole(2, 'pending', 'missing-contest-decision'),
      hole(5, 'pending', 'earlier-contest-unresolved'), hole(7, 'pending', 'earlier-contest-unresolved')]), pars, new Set([5]));
    expect(notes.map((note) => note.number)).toEqual([2, 5]);
  });

  it('counts a hole as played when any golfer in the game has a score or a Dots entry on it', () => {
    const cards = [
      { playerId: 'a', holes: [{ number: 1, score: { kind: 'strokes' } }, { number: 2, score: { kind: 'unplayed' } }] },
      { playerId: 'b', holes: [{ number: 2, score: { kind: 'unplayed', dots: [{}] } }, { number: 3, score: { kind: 'unplayed' } }] },
      { playerId: 'c', holes: [{ number: 3, score: { kind: 'strokes' } }] },
    ];
    expect([...dotsPlayedHoles(cards, ['a', 'b'])].sort()).toEqual([1, 2]);
  });
});
