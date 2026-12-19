import { countedDotsRecord, dotsCoexistenceWriteIssues, dotsSpecialCatalog, isEmptyDotsDeclaration, sameDotsPlayerDeclaration } from '../../domain/dots';
import type { DotsContest, DotsGameDefinition, DotsHoleRecord, DotsPlayerDeclaration, DotsRotationContext, DotsSpecialKind } from '../../domain/dots';
import type { DotHoleContext } from '../../domain/dot-context';
import type { HoleScore } from '../../domain/scoring';
import { sameDotsRecords } from '../../domain/game-declarations';
import { DotsPlayerControls } from './DotsPlayerControls';
import { DotsRotationControls } from './DotsRotationControls';
import { coexistenceMessage } from './coexistence-message';
import { ContestPicker } from './ContestPicker';
import { assassinHint } from './contest-picker';
import './dots-entry.css';

type NameOf = (playerId: string) => string;

/** Linked sides where nobody has a partner: every Nines golfer, and every golfer in a singles or three-way Nassau. */
function everyoneAlone(context: DotHoleContext): boolean {
  return context.sides.length >= 2 && context.sides.every((side) => side.length === 1);
}

/** The selected golfer's linked side for this hole, as one line of score-entry text. */
function linkedPartnerText(context: DotHoleContext | undefined, teammates: readonly string[], name: NameOf,
  contextLabel: string, contextPreview: boolean): string {
  if (context?.status !== 'ready') return `Partners pending saved ${contextLabel} choice`;
  if (everyoneAlone(context)) return `Plays alone · ${contextLabel}`;
  // A 1v2 Nassau: the pair are on one side, but each keeps their own dots.
  if (context.awards === 'golfer') return `Keeps own dots · ${contextLabel}`;
  const multiplier = `×${String(context.multiplier)}`;
  if (teammates.length === 0) return `Solo · ${multiplier}`;
  const label = teammates.length === 1 ? 'Partner' : 'Teammates';
  const preview = contextPreview ? ' · Unsaved partner preview' : '';
  return `${label}: ${teammates.map(name).join(' + ')} · ${multiplier}${preview}`;
}

/** Every linked side for this hole, as one line of group score-entry text. */
function linkedSidesText(context: DotHoleContext | undefined, name: NameOf, contextLabel: string,
  contextPreview: boolean): string {
  if (context?.status !== 'ready') {
    return `Linked sides are pending saved ${contextLabel} choices. Results use the authoritative saved context.`;
  }
  if (everyoneAlone(context)) return `Each golfer plays alone · ${context.sides.flat().map(name).join(' · ')}`;
  const preview = contextPreview ? ' · Unsaved partner preview' : '';
  const sides = context.sides.map((side) => side.map(name).join(' + ')).join(' vs ');
  if (context.awards === 'golfer') return `${sides} · Each golfer keeps their own dots`;
  return `${sides} · ×${String(context.multiplier)}${preview}`;
}

/**
 * Replaces one golfer's declaration in a hole record, keeping the other golfers in their saved order.
 * An edit that returns the golfer to their saved claims restores the saved declaration exactly, so the
 * hole compares as unchanged. A golfer left with no claims and nothing saved is dropped from the record.
 */
function playersAfterEdit(players: readonly DotsPlayerDeclaration[], edited: DotsPlayerDeclaration,
  savedPlayers: readonly DotsPlayerDeclaration[]): readonly DotsPlayerDeclaration[] {
  const saved = savedPlayers.find((entry) => entry.playerId === edited.playerId);
  const others = players.filter((entry) => entry.playerId !== edited.playerId);
  if (saved && sameDotsPlayerDeclaration(edited, saved)) return replacePlayer(players, saved);
  if (!saved && isEmptyDotsDeclaration(edited)) return others;
  return replacePlayer(players, edited);
}

/**
 * Returns the saved record when an edit leaves its contents as saved. Edits stamp the current game revision,
 * so without this a record saved under an older revision would still look changed and send a new receipt.
 */
function savedIfUnchanged(next: DotsHoleRecord, saved: DotsHoleRecord | undefined): DotsHoleRecord {
  if (!saved) return next;
  const sameContents = sameDotsRecords([{ ...next, gameEtag: saved.gameEtag }], [saved]);
  return sameContents ? saved : next;
}

function replacePlayer(players: readonly DotsPlayerDeclaration[],
  player: DotsPlayerDeclaration): readonly DotsPlayerDeclaration[] {
  const index = players.findIndex((entry) => entry.playerId === player.playerId);
  if (index === -1) return [...players, player];
  return players.map((entry, position) => position === index ? player : entry);
}

export function DotsHoleControls({ game, holeNumber, par, playerPars, etag, saved, draft, players, context, disabled, onChange,
  playerId: selectedPlayerId, groupOnly = false, rotation, scoresExist = false, rotationLocked = false, specialLabels, contextLabel = 'Wolf',
  contextPreview = false, allowMurphyPresses = false, scoreDerivedMurphy = false, scoreDerivedParee = false, scoreDerivedPullyMurphy = false, playerScores, showRotation = true, coexistenceRules = false,
  hoganBirdieMurphy = false }: {
  readonly game: DotsGameDefinition;
  readonly holeNumber: number;
  readonly par: number;
  readonly playerPars?: readonly { readonly playerId: string; readonly par: number }[] | undefined;
  readonly etag: string;
  readonly saved: DotsHoleRecord | undefined;
  readonly draft: DotsHoleRecord | undefined;
  readonly players: readonly { readonly playerId: string; readonly displayName: string }[];
  readonly context?: DotHoleContext | undefined;
  readonly disabled: boolean;
  readonly onChange: (record: DotsHoleRecord) => void;
  readonly playerId?: string | undefined;
  readonly groupOnly?: boolean;
  readonly rotation?: DotsRotationContext | undefined;
  /** Whether the group has saved scores, so a newly chosen partner order would be marked late. */
  readonly scoresExist?: boolean;
  readonly rotationLocked?: boolean;
  readonly specialLabels?: Readonly<Partial<Record<DotsSpecialKind, string>>> | undefined;
  readonly contextLabel?: string;
  readonly contextPreview?: boolean;
  readonly allowMurphyPresses?: boolean;
  readonly scoreDerivedMurphy?: boolean;
  readonly scoreDerivedParee?: boolean;
  readonly scoreDerivedPullyMurphy?: boolean;
  readonly playerScores?: readonly { readonly playerId: string; readonly score: HoleScore | undefined }[] | undefined;
  readonly showRotation?: boolean;
  readonly coexistenceRules?: boolean;
  /** The API accepts a Hogan or Dime beside a Murphy called for birdie (`hoganBirdieMurphy` on the round). */
  readonly hoganBirdieMurphy?: boolean;
}) {
  const record = draft ?? saved ?? { number: holeNumber, gameId: game.id, gameEtag: etag, players: [], contests: [] };
  // Switched-off claims stay in the emitted record, but only counted claims take part in conflict checks.
  const counted = countedDotsRecord(record, game);
  const enabled = (kind: string) => game.specials.some((special) => special.kind === kind);
  const name = (id: string) => players.find((player) => player.playerId === id)?.displayName ?? 'Golfer unavailable';
  const sides = game.mode === 'fixed' ? [game.partnerIds.slice(0, 2), game.partnerIds.slice(2)]
    : (game.mode === 'linked' || game.mode === 'rotating') && context?.status === 'ready' ? context.sides : [];
  const partnered = sides.length === 2 && sides.every((side) => side.length === 2);
  const ownSide = selectedPlayerId ? sides.find((side) => side.includes(selectedPlayerId)) : undefined;
  const teammates = ownSide?.filter((id) => id !== selectedPlayerId) ?? [];
  const eligibleContests = (['kp', 'blue-plate', 'long-drive'] satisfies readonly DotsContest['kind'][]).filter((kind) =>
    (enabled(kind) || kind !== 'long-drive' && enabled('assassin')) && par === (kind === 'kp' ? 3 : 5));
  const hasSelections = (value: DotsHoleRecord | undefined) => value !== undefined
    && (value.contests.length > 0 || value.players.some((player) => player.calls.length > 0
      || Object.values(player.counts).some((count) => count !== 0)));
  const clearable = hasSelections(record);
  if (groupOnly && !selectedPlayerId && (game.mode !== 'rotating' || !showRotation) && game.mode !== 'linked'
    && eligibleContests.length === 0 && !clearable && !hasSelections(saved)) return null;
  // Edits that end where the saved record started restore it exactly, so the hole stays unchanged.
  function emit(next: DotsHoleRecord) {
    onChange(savedIfUnchanged(next, saved));
  }
  function changePlayer(player: DotsPlayerDeclaration) {
    emit({ ...record, gameEtag: etag, players: playersAfterEdit(record.players, player, saved?.players ?? []) });
  }
  /** Records a contest decision, or removes it when the picker takes the contest back to pending. */
  function changeContest(kind: DotsContest['kind'], contest: DotsContest | undefined) {
    const others = record.contests.filter((entry) => entry.kind !== kind);
    emit({ ...record, gameEtag: etag, contests: contest ? [...others, contest] : others });
  }
  // Seconds only decide an Assassin, so they are hidden in individual, solo and pending-partner play.
  const assassinSides = enabled('assassin') && partnered ? sides : undefined;
  const contestHint = assassinSides && eligibleContests.length > 0 ? assassinHint(par, enabled('long-drive')) : undefined;
  function contestIssues(playerId: string, contest: DotsContest) {
    if (!coexistenceRules) return [];
    const declaration = counted.players.find((player) => player.playerId === playerId) ?? { playerId, counts: {}, calls: [] };
    return dotsCoexistenceWriteIssues(declaration, {
      score: playerScores?.find((player) => player.playerId === playerId)?.score,
      par: playerPars?.find((player) => player.playerId === playerId)?.par ?? par,
      categoryPar: par,
      contests: [...counted.contests.filter((entry) => entry.kind !== contest.kind), contest],
    }).conflicts.filter((issue) => issue.kinds.includes(contest.kind));
  }
  return <fieldset disabled={disabled}><legend>{game.name} specials · Hole {holeNumber}</legend>
    {!selectedPlayerId && showRotation && game.mode === 'rotating' && rotation && <DotsRotationControls game={game} holeNumber={holeNumber}
      record={record} rotation={rotation} scoresExist={scoresExist} locked={rotationLocked} players={players}
      onChange={(value) => { onChange({ ...value, gameEtag: etag }); }} />}
    {selectedPlayerId && game.mode === 'rotating' && <p className="dots-entry-partner">{context?.status === 'ready'
      ? `Partner: ${context.sides.find((side) => side.includes(selectedPlayerId))
        ?.filter((id) => id !== selectedPlayerId).map(name).join(' + ') ?? 'Pending'}${rotationLocked ? '' : ' · Preview'}`
      : 'Partner order pending. Choose P1–P4 above the score fields.'}</p>}
    {selectedPlayerId && game.mode === 'fixed' && <p className="dots-entry-partner">
      Fixed partner: {teammates.map(name).join(' + ')} · All round
    </p>}
    {selectedPlayerId && game.mode === 'linked' && <p className="dots-entry-partner">
      {linkedPartnerText(context, teammates, name, contextLabel, contextPreview)}</p>}
    {!selectedPlayerId && game.mode === 'linked' && <p>{linkedSidesText(context, name, contextLabel, contextPreview)}</p>}
    {!groupOnly && game.playerIds.filter((playerId) => !selectedPlayerId || selectedPlayerId === playerId).map((playerId) => {
      const declaration = record.players.find((entry) => entry.playerId === playerId) ?? { playerId, counts: {}, calls: [] };
      const controls = <DotsPlayerControls game={game} declaration={declaration} name={name(playerId)}
        par={playerPars?.find((entry) => entry.playerId === playerId)?.par ?? par}
        saved={saved?.players.find((entry) => entry.playerId === playerId)} onChange={changePlayer} specialLabels={specialLabels}
        allowMurphyPresses={allowMurphyPresses} scoreDerivedMurphy={scoreDerivedMurphy} scoreDerivedParee={scoreDerivedParee}
        scoreDerivedPullyMurphy={scoreDerivedPullyMurphy}
        coexistenceRules={coexistenceRules} hoganBirdieMurphy={hoganBirdieMurphy} contests={counted.contests} categoryPar={par}
        score={playerScores?.find((entry) => entry.playerId === playerId)?.score} />;
      return selectedPlayerId ? <div key={playerId}>{controls}</div>
        : <details key={playerId}><summary>{name(playerId)} · Specials and calls</summary>{controls}</details>;
    })}
    {!selectedPlayerId && eligibleContests.map((kind) => {
      const contest = record.contests.find((entry) => entry.kind === kind);
      const label = dotsSpecialCatalog.find((special) => special.kind === kind)?.label;
      return <div key={kind}>
        <ContestPicker kind={kind} contest={contest} playerIds={game.playerIds} name={name} counted={enabled(kind)}
          assassinSides={assassinSides} conflicts={contestIssues} onChange={(next) => { changeContest(kind, next); }} />
        {coexistenceRules && contest?.status === 'awarded' && [...new Set([contest.winnerId, contest.secondId])]
          .filter((id): id is string => id !== undefined).flatMap((id) => contestIssues(id, contest).map((issue) =>
            <p role="alert" key={`${id}:${issue.kinds.join(':')}`}>{name(id)}: {coexistenceMessage(issue, (kind) =>
              dotsSpecialCatalog.find((special) => special.kind === kind)?.label ?? kind)} Correct the conflicting claim or change this category selection.</p>))}
        {coexistenceRules && (kind === 'kp' || kind === 'long-drive') && counted.players.some((player) =>
          (player.counts.seve ?? 0) > 0 || kind === 'kp' && (player.counts.sandy ?? 0) > 0)
          && <small>{label} skips a golfer with {kind === 'kp' ? 'Seve or Sandy' : 'Seve'} here.</small>}
      </div>;
    })}
    {!selectedPlayerId && contestHint && <p className="contest-hint">{contestHint}</p>}
    {!selectedPlayerId && <button type="button" disabled={!clearable} onClick={() => {
      if (clearable) onChange({ ...record, gameEtag: etag, players: [], contests: [] });
    }}>
      Clear {game.name} hole specials</button>}
  </fieldset>;
}
