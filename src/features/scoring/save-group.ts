import type { ScoresClient } from '../../client/scoring';
import { EventChangedError } from '../../client/events';
import type { HoleScore, RoundScores, ScoreChange } from '../../domain/scoring';
import { sameHoleScore, preserveScoreExtras, supportsDotsSpecials, supportsIndividualDotsPlayerCount, supportsDotsGameRules } from '../../domain/scoring';
import { scoreDeclarationIntent } from '../../domain/game-declarations';
import { cardFor, conflictedDraft, entryKey, entryScore, savedHole, withoutDeletedGameRecords } from './entry-state';
import type { HoleDraft } from './entry-state';
import { scoreAccessKey, writablePlayerIds } from './score-access';
import { isHoleScore } from '../../contracts/scoring';
import { validChurchieCounts } from '../churchie';
import { churchieSpecialsMatchGame, churchyV3Records, countedChurchieSpecials, keepsUncountedChurchieClaims, sameChurchieSpecials }
  from '../../domain/churchie';
import { dotsAutomaticWriteConflicts, dotsCoexistenceWriteConflicts, dotsDeclarationWriteIssues } from '../../domain/dots';
import { countedDotsRecord, isEmptyDotsRecord, keepsUncountedDotsClaims } from '../../domain/dots';
import type { DotsHoleRecord, DotsPlayerDeclaration } from '../../domain/dots';
import type { ChurchieSpecials } from '../../domain/churchie';
import { dotsRecordsFor } from '../../domain/game-declarations';
import type { DotRoundInput } from '../../domain/dot-context';
import type { SixesHoleRecord } from '../../domain/sixes';
import { sixesRecordsFor } from '../../domain/sixes';

function changedDeclarationConflicts(players: readonly DotsPlayerDeclaration[], previous: readonly DotsPlayerDeclaration[] = []): boolean {
  const canonical = (player: DotsPlayerDeclaration | undefined) => player && JSON.stringify({
    playerId: player.playerId, counts: Object.entries(player.counts).sort(([a], [b]) => a.localeCompare(b)),
    calls: player.calls.map((call) => [call.id, call.kind, call.result, call.murphyPresses ?? null,
      call.murphyTarget ?? null, call.pareeTarget ?? null]),
  });
  return players.some((player) => canonical(player) !== canonical(previous.find((entry) => entry.playerId === player.playerId))
    && dotsDeclarationWriteIssues(player).conflicts.length > 0);
}

/**
 * Ticking and unticking a special on a hole with nothing saved leaves an empty Dots or Churchie record.
 * It claims nothing, so it is not sent and does not make the hole count as changed.
 */
function emptyAndUnsaved(record: DotsHoleRecord, saved: HoleScore): boolean {
  const savedRecord = saved.dots?.find((entry) => entry.gameId === record.gameId && entry.number === record.number);
  return savedRecord === undefined && isEmptyDotsRecord(record);
}

/** A Sixes order with no golfer chosen claims nothing, so it is not sent. */
function chosenSixesOrders(records: readonly SixesHoleRecord[] | undefined): readonly SixesHoleRecord[] | undefined {
  const chosen = records?.filter((record) => record.order.playerIds.some((id) => id !== ''));
  return chosen?.length ? chosen : undefined;
}

/**
 * True when a staged Sixes order differs from the receipt already saved for its game (on any hole),
 * which can happen after a refresh brings in another scorer's order. The saved order is immutable.
 */
function sixesOrderSavedElsewhere(round: RoundScores, staged: readonly SixesHoleRecord[] | undefined): boolean {
  return (chosenSixesOrders(staged) ?? []).some((record) => {
    const game = round.games?.configuration.games.find((entry) => entry.id === record.gameId);
    if (game?.kind !== 'sixes') return false;
    const receipt = sixesRecordsFor(game, round.groups, round.cards)[0];
    if (!receipt) return false;
    const sameOrder = receipt.order.playerIds.every((id, index) => id === record.order.playerIds[index]);
    return receipt.number !== record.number || !sameOrder;
  });
}

function unlessEmptyAndUnsaved(churchie: ChurchieSpecials | undefined, saved: HoleScore): ChurchieSpecials | undefined {
  if (churchie?.version !== 3 || saved.churchy !== undefined) return churchie;
  return isEmptyDotsRecord(churchie) ? undefined : churchie;
}

/**
 * The draft without a deleted game's declarations. A retry must resend exactly what its request ID
 * first carried, so a draft changed this way gets a new request: it either saves, or the card's
 * revision check turns it into an ordinary conflict for review.
 */
function draftForCurrentGames(stored: HoleDraft, round: RoundScores): HoleDraft {
  const { draft, dropped } = withoutDeletedGameRecords(stored, round.games?.configuration.games ?? []);
  if (!dropped || draft.attempt === undefined) return draft;
  const { attempt: replaced, ...rest } = draft;
  void replaced;
  return rest;
}

export interface GroupWrite {
  readonly playerId: string;
  readonly draft: HoleDraft;
  readonly score: HoleScore;
}
export interface GroupPlan {
  readonly targets: ReadonlyMap<string, HoleScore>;
  readonly writes: readonly GroupWrite[];
  readonly unchanged: readonly string[];
  readonly invalid: readonly string[];
  readonly conflicts: readonly string[];
}

export function planGroup(round: RoundScores, playerIds: readonly string[], holeNumber: number, drafts: ReadonlyMap<string, HoleDraft>): GroupPlan {
  const targets = new Map<string, HoleScore>();
  const writes: GroupWrite[] = [];
  const unchanged: string[] = [];
  const invalid: string[] = [];
  const conflicts: string[] = [];
  for (const playerId of playerIds) {
    const card = cardFor(round, playerId);
    const saved = savedHole(card, holeNumber);
    // A deleted game's declarations can no longer be saved; they must not block the rest of the group.
    const stored = drafts.get(entryKey(playerId, holeNumber));
    const draft = stored && draftForCurrentGames(stored, round);
    const draftChurchie = unlessEmptyAndUnsaved(draft?.churchie, saved);
    const draftDots = draft?.dots?.filter((record) => !emptyAndUnsaved(record, saved));
    if (draft?.churchieCounts && !validChurchieCounts(draft.churchieCounts)) { invalid.push(playerId); continue; }
    if (draftChurchie && !sameChurchieSpecials(draftChurchie, saved.churchy)) {
      const specials = draftChurchie;
      const game = round.games?.configuration.games.find((game) => game.kind === 'churchy' && game.id === specials.gameId);
      if (round.churchyEnabled !== true || game?.kind !== 'churchy'
        || game.version !== 1 && !round.churchyRulesVersions?.includes(game.version)
        || !churchieSpecialsMatchGame(countedChurchieSpecials(specials, game), game)
        || !keepsUncountedChurchieClaims(specials, saved.churchy, game)
        || specials.version === 3 && changedDeclarationConflicts(countedChurchieSpecials(specials, game).players,
          saved.churchy?.version === 3 && saved.churchy.gameId === specials.gameId
            && saved.churchy.number === specials.number ? countedChurchieSpecials(saved.churchy, game).players : undefined)) {
        invalid.push(playerId);
        continue;
      }
    }
    if (draftDots?.some((record) => {
      const game = round.games?.configuration.games.find((game) => game.kind === 'dots' && game.id === record.gameId);
      if (game?.kind !== 'dots' || !supportsDotsGameRules(round, game)
        || !supportsDotsSpecials(round, game.specials)
        || game.mode === 'individual' && !supportsIndividualDotsPlayerCount(round, game.playerIds.length)) return true;
      const previous = saved.dots?.find((entry) => entry.gameId === record.gameId && entry.number === record.number);
      if (!keepsUncountedDotsClaims(record, previous, game)) return true;
      // Claims for a switched-off special are not counted, so they cannot conflict either.
      return changedDeclarationConflicts(countedDotsRecord(record, game).players,
        previous && countedDotsRecord(previous, game).players);
    })) { invalid.push(playerId); continue; }
    const entry = draft ? entryScore(draft.text, draftChurchie ?? saved.churchy, draft.kp !== undefined ? draft.kp : saved.kp,
      draft.nassau, draft.wolf, draftDots, chosenSixesOrders(draft.sixes)) : saved;
    if (!entry || !isHoleScore(entry)) { invalid.push(playerId); continue; }
    // Another scorer may have saved a different order since this draft began; keep the draft for review.
    if (draft && sixesOrderSavedElsewhere(round, draft.sixes)) { conflicts.push(playerId); continue; }
    const score = preserveScoreExtras(entry, saved);
    if (round.dotsCallTargets !== true && score.dots?.some((record) => record.players.some((player) =>
      player.calls.some((call) => call.murphyTarget !== undefined || call.pareeTarget !== undefined
        || call.murphyPresses !== undefined)))) { invalid.push(playerId); continue; }
    targets.set(playerId, score);
    if (!draft) continue;
    if (draft.status === 'conflict' || !draft.attempt?.sent && draft.baseEtag !== card.etag) {
      conflicts.push(playerId);
    } else if (!draft.attempt?.sent && !draft.mustWrite && sameHoleScore(score, saved)) {
      unchanged.push(entryKey(playerId, holeNumber));
    } else {
      writes.push({ playerId, draft, score: scoreDeclarationIntent(entry, saved) });
    }
  }
  const nextCards = round.cards.map((card) => ({ ...card, holes: card.holes.map((hole) => {
    const score = targets.get(card.playerId);
    return hole.number === holeNumber && score ? { ...hole, score } : hole;
  }) }));
  const before: DotRoundInput = { layout: round.layout, groups: round.groups, cards: round.cards,
    stringRulesVersion: round.stringRulesVersion ?? 1,
    dotsCategorySweepsVersion: round.dotsCategorySweepsVersion ?? 0,
    playerLayouts: round.playerTees?.map((entry) => ({ playerId: entry.playerId, layout: entry.profile.holes })) ?? [] };
  for (const game of round.games?.configuration.games ?? []) {
    if (game.kind !== 'dots' && (game.kind !== 'churchy' || game.version !== 3)) continue;
    const previous = game.kind === 'dots' ? dotsRecordsFor(game, round.groups, round.cards) : churchyV3Records(game, round.groups, round.cards);
    const records = game.kind === 'dots' ? dotsRecordsFor(game, round.groups, nextCards) : churchyV3Records(game, round.groups, nextCards);
    if (round.dotsCoexistenceRulesVersion === 2) {
      for (const id of dotsCoexistenceWriteConflicts(game, before, { ...before, cards: nextCards }, previous, records)) {
        if (!invalid.includes(id)) invalid.push(id);
      }
    }
    for (const id of dotsAutomaticWriteConflicts(game, before, { ...before, cards: nextCards }, previous, records)) {
      if (!invalid.includes(id)) invalid.push(id);
    }
  }
  return { targets, writes, unchanged, invalid, conflicts };
}

export async function saveGroupEntries({ client, round, holeNumber, plan, signal, refreshVersion, onDraft, onProjection }: {
  readonly client: ScoresClient;
  readonly round: RoundScores;
  readonly holeNumber: number;
  readonly plan: GroupPlan;
  readonly signal: AbortSignal;
  readonly refreshVersion: number;
  readonly onDraft: (key: string, value: HoleDraft | null) => void;
  readonly onProjection: (round: RoundScores) => void;
}): Promise<RoundScores> {
  if (plan.invalid.length > 0 || plan.conflicts.length > 0) throw new Error('Review all entries and resolve incompatible specials for the same golfer and hole before saving this group.');
  const accessKey = scoreAccessKey(round);
  let latest = round;
  const acknowledged = new Map<string, ScoreChange>();
  const queued = plan.writes.map((write) => ({
    ...write, attempt: write.draft.attempt ?? { id: crypto.randomUUID(), etag: write.draft.baseEtag, sent: false },
  }));
  for (const write of queued) onDraft(entryKey(write.playerId, holeNumber), { ...write.draft, attempt: write.attempt });
  const detectLaterChanges = () => {
    let changed = false;
    for (const [playerId, intended] of plan.targets) {
      if (queued.some((write) => write.playerId === playerId) && !acknowledged.has(playerId)) continue;
      const card = cardFor(latest, playerId);
      const expected = acknowledged.get(playerId)?.after ?? intended;
      const saved = savedHole(card, holeNumber);
      if (sameHoleScore(saved, expected)) continue;
      const written = queued.some((write) => write.playerId === playerId);
      // Another scorer saving a KP for a golfer this save did not touch is not a conflict:
      // each group keeps one KP and the last save wins (see kp-last-save.ts).
      if (!written && sameHoleScore(withoutKp(saved), withoutKp(expected))) continue;
      onDraft(entryKey(playerId, holeNumber), conflictedDraft(intended, card, refreshVersion,
        queued.find((write) => write.playerId === playerId)?.draft, acknowledged.get(playerId)));
      changed = true;
    }
    return changed;
  };
  try {
    for (const write of queued) {
      signal.throwIfAborted();
      const key = entryKey(write.playerId, holeNumber);
      const card = cardFor(latest, write.playerId);
      if (scoreAccessKey(latest) !== accessKey || !writablePlayerIds(latest).includes(write.playerId)
        || !write.attempt.sent && card.etag !== write.attempt.etag) {
        onDraft(key, conflictedDraft(write.score, card, refreshVersion, { ...write.draft, attempt: write.attempt }));
        throw new EventChangedError('Saved data changed while saving this group. Refresh and review; remaining values were not sent.');
      }
      const attempt = { ...write.attempt, sent: true };
      onDraft(key, { ...write.draft, attempt, status: 'saving' });
      try {
        const result = await client.save(round.eventId, round.roundId, write.playerId, holeNumber, write.score,
          attempt.etag, attempt.id, signal, round.inputRevision ?? null);
        signal.throwIfAborted();
        latest = result.round;
        acknowledged.set(write.playerId, result.change);
        onDraft(key, null);
        onProjection(latest);
      } catch (failure) {
        signal.throwIfAborted();
        onDraft(key, failure instanceof EventChangedError
          ? conflictedDraft(write.score, card, refreshVersion, { ...write.draft, attempt })
          : { ...write.draft, attempt, status: 'failed' });
        throw failure;
      }
    }
  } catch (failure) {
    signal.throwIfAborted();
    detectLaterChanges();
    throw failure;
  }
  if (detectLaterChanges()) throw new EventChangedError('Saves were acknowledged, but later saved values differ. Refresh and review before continuing.');
  return latest;
}

function withoutKp(score: HoleScore): HoleScore {
  const { kp, ...rest } = score;
  void kp;
  return rest;
}
