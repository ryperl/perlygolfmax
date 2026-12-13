import { parseScoreEntry, scoreEntryText } from '../../contracts/scoring';
import type { HoleScore, RoundScores, ScoreChange, Scorecard } from '../../domain/scoring';
import type { RoundGameDefinition } from '../../domain/games';
import type { ChurchieSpecials } from '../../domain/churchie';
import type { KpEntry } from '../../domain/kp';
import type { NassauHoleRecord } from '../../domain/nassau';
import type { WolfHoleRecord } from '../../domain/wolf';
import type { DotsHoleRecord } from '../../domain/dots';
import type { SixesHoleRecord } from '../../domain/sixes';
import type { ChurchieCountTexts } from '../churchie';

export interface HoleDraft {
  readonly nassau?: readonly NassauHoleRecord[];
  readonly wolf?: readonly WolfHoleRecord[];
  readonly dots?: readonly DotsHoleRecord[];
  /** A staged Sixes P1-P4 order, on the group-first golfer's draft only. */
  readonly sixes?: readonly SixesHoleRecord[];
  readonly kp?: KpEntry | null;
  readonly rawEdited?: true;
  readonly churchie?: ChurchieSpecials;
  readonly churchieCounts?: ChurchieCountTexts;
  readonly text: string;
  readonly baseEtag: string | null;
  readonly status: 'draft' | 'saving' | 'failed' | 'conflict';
  readonly attempt?: { readonly id: string; readonly etag: string | null; readonly sent: boolean };
  readonly mustWrite?: boolean;
  readonly conflictAt?: number;
  readonly acknowledged?: ScoreChange;
}

/** Keeps only the records of games still saved in the round. */
function savedOnly<T>(records: readonly T[] | undefined, gameId: (record: T) => string,
  saved: ReadonlySet<string>): readonly T[] | undefined {
  const kept = records?.filter((record) => saved.has(gameId(record)));
  return kept?.length ? kept : undefined;
}

/**
 * A draft without the declarations of games that were deleted from the round. They can no longer be
 * saved, and keeping them would force the scorer to discard the whole draft, strokes included.
 */
export function withoutDeletedGameRecords(draft: HoleDraft, games: readonly RoundGameDefinition[]):
  { readonly draft: HoleDraft; readonly dropped: boolean } {
  const saved = new Set(games.map((game) => game.id));
  const { nassau, wolf, dots, sixes, churchie, churchieCounts, ...rest } = draft;
  const keptNassau = savedOnly(nassau, (record) => record.gameId, saved);
  const keptWolf = savedOnly(wolf, (record) => record.choice.gameId, saved);
  const keptDots = savedOnly(dots, (record) => record.gameId, saved);
  const keptSixes = savedOnly(sixes, (record) => record.gameId, saved);
  const churchieKept = churchie !== undefined && saved.has(churchie.gameId);
  const pruned: HoleDraft = { ...rest,
    ...(keptNassau ? { nassau: keptNassau } : {}), ...(keptWolf ? { wolf: keptWolf } : {}),
    ...(keptDots ? { dots: keptDots } : {}), ...(keptSixes ? { sixes: keptSixes } : {}),
    ...(churchieKept ? { churchie } : {}), ...(churchieKept && churchieCounts ? { churchieCounts } : {}) };
  const dropped = keptNassau?.length !== nassau?.length || keptWolf?.length !== wolf?.length
    || keptDots?.length !== dots?.length || keptSixes?.length !== sixes?.length
    || churchie !== undefined && !churchieKept;
  return { draft: dropped ? pruned : draft, dropped };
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
    ...(previous?.churchie ? { churchie: previous.churchie } : {}),
    ...(previous?.churchieCounts ? { churchieCounts: previous.churchieCounts } : {}),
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
    ...(previous?.churchie ?? score.churchy ? { churchie: previous?.churchie ?? score.churchy } : {}),
    ...(previous?.churchieCounts ? { churchieCounts: previous.churchieCounts } : {}),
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

export function entryScore(text: string, churchie?: ChurchieSpecials, kp?: KpEntry | null,
  nassau?: readonly NassauHoleRecord[], wolf?: readonly WolfHoleRecord[], dots?: readonly DotsHoleRecord[],
  sixes?: readonly SixesHoleRecord[]): HoleScore | null {
  const score = parseScoreEntry(text);
  return score ? { ...score, ...(churchie ? { churchy: churchie } : {}), ...(kp !== undefined ? { kp } : {}),
    ...(nassau ? { nassau } : {}), ...(wolf ? { wolf } : {}), ...(dots ? { dots } : {}),
    ...(sixes ? { sixes } : {}) } : null;
}

/** The card revision a golfer's Other sheet opened on. */
export interface SheetBaseline {
  readonly key: string;
  /** The card revision when the Other sheet opened; null for a card never saved. */
  readonly etag: string | null;
}

/**
 * The card as the Other sheet saw it when it opened. A background read may have brought a newer card since; a
 * first draft must still carry the older revision so a concurrent change becomes a conflict, not an overwrite.
 */
export function withSheetBaseline(card: Scorecard, key: string, previous: HoleDraft | undefined,
  baseline: SheetBaseline | null): Scorecard {
  if (previous || baseline?.key !== key || baseline.etag === card.etag) return card;
  return { ...card, etag: baseline.etag };
}
