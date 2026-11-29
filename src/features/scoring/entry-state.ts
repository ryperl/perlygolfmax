import { parseScoreEntry, scoreEntryText } from '../../contracts/scoring';
import type { HoleScore, RoundScores, ScoreChange, Scorecard } from '../../domain/scoring';
import type { ChurchySpecials } from '../../domain/churchy';
import type { KpEntry } from '../../domain/kp';
import type { NassauHoleRecord } from '../../domain/nassau';
import type { WolfHoleRecord } from '../../domain/wolf';
import type { DotsHoleRecord } from '../../domain/dots';
import type { SixesHoleRecord } from '../../domain/sixes';
import type { ChurchyCountTexts } from '../churchy';

export interface HoleDraft {
  readonly nassau?: readonly NassauHoleRecord[];
  readonly wolf?: readonly WolfHoleRecord[];
  readonly dots?: readonly DotsHoleRecord[];
  /** A staged Sixes P1-P4 order, on the group-first golfer's draft only. */
  readonly sixes?: readonly SixesHoleRecord[];
  readonly kp?: KpEntry | null;
  readonly rawEdited?: true;
  readonly churchy?: ChurchySpecials;
  readonly churchyCounts?: ChurchyCountTexts;
  readonly text: string;
  readonly baseEtag: string | null;
  readonly status: 'draft' | 'saving' | 'failed' | 'conflict';
  readonly attempt?: { readonly id: string; readonly etag: string | null; readonly sent: boolean };
  readonly mustWrite?: boolean;
  readonly conflictAt?: number;
  readonly acknowledged?: ScoreChange;
}

export function entryKey(playerId: string, holeNumber: number): string {
  return `${playerId}:${String(holeNumber)}`;
}

export function savedHole(card: Scorecard, holeNumber: number): HoleScore {
  return card.holes.find((hole) => hole.number === holeNumber)?.score ?? { kind: 'unplayed' };
}

export function cardFor(round: RoundScores, playerId: string): Scorecard {
  const card = round.cards.find((item) => item.playerId === playerId);
  if (!card) throw new Error('Saved group player is missing a scorecard. Refresh before entering scores.');
  return card;
}

export function editedDraft(text: string, card: Scorecard, previous?: HoleDraft, rawEdited = true): HoleDraft {
  return {
    text, baseEtag: previous ? previous.baseEtag : card.etag,
    ...(previous?.churchy ? { churchy: previous.churchy } : {}),
    ...(previous?.churchyCounts ? { churchyCounts: previous.churchyCounts } : {}),
    ...(previous?.kp !== undefined ? { kp: previous.kp } : {}),
    ...(previous?.nassau ? { nassau: previous.nassau } : {}),
    ...(previous?.wolf ? { wolf: previous.wolf } : {}),
    ...(previous?.dots ? { dots: previous.dots } : {}),
    ...(previous?.sixes ? { sixes: previous.sixes } : {}),
    ...(rawEdited || previous?.rawEdited ? { rawEdited: true } : {}),
    status: previous?.status === 'conflict' ? 'conflict' : 'draft',
    ...(previous?.conflictAt !== undefined ? { conflictAt: previous.conflictAt } : {}),
    ...(previous?.mustWrite || previous?.attempt?.sent ? { mustWrite: true } : {}),
    ...(previous?.acknowledged ? { acknowledged: previous.acknowledged } : {}),
  };
}

export function conflictedDraft(score: HoleScore, card: Scorecard, refreshVersion: number, previous?: HoleDraft, acknowledged?: ScoreChange): HoleDraft {
  return {
    text: previous?.text ?? scoreEntryText(score), baseEtag: previous ? previous.baseEtag : card.etag,
    ...(previous?.churchy ?? score.churchy ? { churchy: previous?.churchy ?? score.churchy } : {}),
    ...(previous?.churchyCounts ? { churchyCounts: previous.churchyCounts } : {}),
    ...(previous?.kp !== undefined ? { kp: previous.kp } : score.kp !== undefined ? { kp: score.kp } : {}),
    ...(previous?.nassau ? { nassau: previous.nassau } : {}),
    ...(previous?.wolf ? { wolf: previous.wolf } : {}),
    ...(previous?.dots ? { dots: previous.dots } : {}),
    ...(previous?.sixes ? { sixes: previous.sixes } : {}),
    ...(previous?.rawEdited ? { rawEdited: true } : {}),
    status: 'conflict', conflictAt: refreshVersion,
    ...(previous?.attempt ? { attempt: previous.attempt } : {}),
    ...(acknowledged ? { acknowledged } : previous?.acknowledged ? { acknowledged: previous.acknowledged } : {}),
  };
}

export function scoreLabel(score: HoleScore): string {
  switch (score.kind) {
    case 'strokes': return `${String(score.strokes)} strokes`;
    case 'unplayed': return 'Unplayed';
    case 'picked-up': return score.reportedStrokes === undefined ? 'X — picked up' : `X${String(score.reportedStrokes)} — picked up; ${String(score.reportedStrokes)} reported, incomplete`;
    case 'did-not-finish': return 'DNF (hole)';
  }
}

export function entryScore(text: string, churchy?: ChurchySpecials, kp?: KpEntry | null,
  nassau?: readonly NassauHoleRecord[], wolf?: readonly WolfHoleRecord[], dots?: readonly DotsHoleRecord[],
  sixes?: readonly SixesHoleRecord[]): HoleScore | null {
  const score = parseScoreEntry(text);
  return score ? { ...score, ...(churchy ? { churchy } : {}), ...(kp !== undefined ? { kp } : {}),
    ...(nassau ? { nassau } : {}), ...(wolf ? { wolf } : {}), ...(dots ? { dots } : {}),
    ...(sixes ? { sixes } : {}) } : null;
}
