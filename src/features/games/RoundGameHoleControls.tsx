import { Fragment } from 'react';
import type { NassauHoleRecord } from '../../domain/nassau';
import type { HoleScore, RoundScores } from '../../domain/scoring';
import { supportsDotsSpecials, supportsIndividualDotsPlayerCount, supportsRoundGame, supportsDotsGameRules } from '../../domain/scoring';
import type { WolfHoleRecord } from '../../domain/wolf';
import { wolfForHole, wolfOrder } from '../../domain/wolf';
import { NassauHoleControls } from '../nassau';
import { WolfHoleControls } from '../wolf';
import type { DotsGameDefinition, DotsHoleRecord } from '../../domain/dots';
import type { DotHoleContext } from '../../domain/dot-context';
import { linkedNinesGame, linkedSixesGame, ninesDotsContexts, sixesDotsContexts } from '../../domain/linked-dots';
import { linkedNassauGame, nassauDotsContexts } from '../../domain/nassau-dots';
import { dotsFirstPlayedHole, dotsRotationContext } from '../../domain/dots';
import { DotsEntryButton, DotsHoleControls, DotsRotationControls, DotsHighLowPreview } from '../dots';
import { groupStartingHole } from '../../domain/round-navigation';
import type { ChurchieSpecials, ChurchieSpecialsV3 } from '../../domain/churchie';
import { ChurchieEntryControls } from '../churchie';
import type { SixesGameDefinition, SixesHoleRecord } from '../../domain/sixes';
import { sixesAnchorPlayerId, sixesGameName, sixesRecordsFor } from '../../domain/sixes';
import { SixesHoleControls } from './SixesHoleControls';

export interface RoundGameHoleControlsProps {
  readonly round: RoundScores;
  readonly groupNumber: number;
  readonly holeNumber: number;
  readonly playerId?: string;
  readonly playerScore?: HoleScore | null | undefined;
  readonly playerScores?: readonly { readonly playerId: string; readonly score: HoleScore | undefined }[] | undefined;
  /**
   * Where the controls sit in hole entry: 'before' the score fields (partner orders), 'preview' beside them (the
   * Dots High/Low net comparison, which follows the scores as they are typed) or 'other', after the scores.
   */
  readonly placement?: 'before' | 'preview' | 'other';
  readonly saved: HoleScore;
  readonly draft?: { readonly nassau?: readonly NassauHoleRecord[]; readonly wolf?: readonly WolfHoleRecord[]; readonly dots?: readonly DotsHoleRecord[];
    readonly sixes?: readonly SixesHoleRecord[]; readonly churchie?: ChurchieSpecials } | undefined;
  readonly disabled: boolean;
  readonly onNassauChange: (records: readonly NassauHoleRecord[]) => void;
  readonly onWolfChange: (records: readonly WolfHoleRecord[]) => void;
  readonly onSpecialDotsChange?: (records: readonly DotsHoleRecord[]) => void;
  readonly onChurchieChange?: (record: ChurchieSpecialsV3) => void;
  /** Stages a Sixes order; only the controls shown before the score fields offer it. */
  readonly onSixesChange?: (records: readonly SixesHoleRecord[]) => void;
}

/**
 * The round's cards with any staged (unsaved) Sixes order placed on this hole of the group's first
 * card. A saved order is immutable, so once one exists (perhaps from another scorer, after Refresh)
 * a retained draft is ignored, as the Sixes order controls do.
 */
function cardsWithStagedOrder(round: RoundScores, sixes: SixesGameDefinition, holeNumber: number,
  staged: readonly SixesHoleRecord[]): RoundScores['cards'] {
  const anchor = sixesAnchorPlayerId(sixes, round.groups);
  const records = staged.filter((record) => record.gameId === sixes.id && record.number === holeNumber);
  if (records.length === 0 || sixesRecordsFor(sixes, round.groups, round.cards).length > 0) return round.cards;
  return round.cards.map((card) => card.playerId !== anchor ? card : { ...card, holes: card.holes.map((hole) =>
    hole.number === holeNumber ? { ...hole, score: { ...hole.score, sixes: records } } : hole) });
}

interface LinkedDotsSides {
  readonly context: DotHoleContext | undefined;
  /** True when the sides come from a Sixes order that is staged but not saved yet. */
  readonly preview: boolean;
}

/**
 * Sides for linked Dots on one hole: Nines golfers each play alone; Sixes partners come from the
 * saved (or just staged) P1-P4 order; a Nassau's come from its current sides; Wolf sides come from saved
 * Wolf results.
 */
function linkedDotsSides(round: RoundScores, game: DotsGameDefinition, holeNumber: number,
  stagedSixes: readonly SixesHoleRecord[]): LinkedDotsSides {
  const games = round.games?.configuration.games ?? [];
  const nines = linkedNinesGame(game, games, round.groups);
  if (nines) return { context: ninesDotsContexts(nines, [holeNumber])[0], preview: false };
  const nassau = linkedNassauGame(game, games, round.groups);
  if (nassau) return { context: nassauDotsContexts(nassau, [holeNumber])[0], preview: false };
  const sixes = linkedSixesGame(game, games, round.groups);
  if (sixes) {
    const cards = cardsWithStagedOrder(round, sixes, holeNumber, stagedSixes);
    const layoutNumbers = round.layout.map((hole) => hole.number);
    const context = sixesDotsContexts(sixes, { layoutNumbers, groups: round.groups, cards })
      .find((entry) => entry.number === holeNumber);
    return { context, preview: cards !== round.cards };
  }
  const context = round.games?.results.find((result) => result.gameId === game.linkedGameId)?.wolf?.contexts
    ?.find((entry) => entry.number === holeNumber);
  return { context, preview: false };
}

/** The base game a linked Dots game points at, named for score-entry text. */
function linkedBaseLabel(round: RoundScores, game: DotsGameDefinition): string {
  const base = round.games?.configuration.games.find((entry) => entry.id === game.linkedGameId);
  if (base?.kind === 'nines') return 'Nines';
  if (base?.kind === 'sixes') return sixesGameName(base.rotationHoles);
  if (base?.kind === 'nassau') return 'Nassau';
  return 'Wolf';
}

export function RoundGameHoleControls({ round, groupNumber, holeNumber, saved, draft, disabled, onNassauChange, onWolfChange, onSpecialDotsChange, onChurchieChange, onSixesChange, playerId, playerScore, playerScores, placement }: RoundGameHoleControlsProps) {
  const games = round.games?.configuration.games.filter((game) =>
    (game.kind === 'nassau' || game.kind === 'match-play' || game.kind === 'wolf' || game.kind === 'dots'
      || game.kind === 'sixes' && placement === 'before'
      || game.kind === 'churchy' && round.churchyEnabled === true) && game.groupNumber === groupNumber
    && (placement !== 'before' || game.kind === 'wolf' || game.kind === 'churchy' || game.kind === 'sixes'
      || game.kind === 'dots' && game.mode === 'rotating')
    && (placement !== 'other' || game.kind !== 'wolf')
    && (placement !== 'preview' || game.kind === 'dots' && game.highLow !== undefined)
    && (!playerId || (game.kind === 'dots' || game.kind === 'churchy') && game.playerIds.includes(playerId))) ?? [];
  const etag = round.games?.configuration.etag;
  if (games.length === 0) return null;
  return <div className="round-game-hole-controls">{games.map((game) => {
    const locked = disabled || round.eventStatus === 'archived' || !etag || !supportsRoundGame(round, game.kind ?? 'stableford');
    if (game.kind === 'churchy') {
      return <ChurchieEntryControls key={game.id} round={round} game={game} holeNumber={holeNumber}
        saved={saved.churchy?.version === 3 && saved.churchy.gameId === game.id ? saved.churchy : undefined}
        draft={draft?.churchie?.version === 3 && draft.churchie.gameId === game.id ? draft.churchie : undefined}
        playerId={playerId} playerScore={playerScore} orderOnly={placement === 'before'} disabled={locked || !onChurchieChange}
        playerScores={playerScores}
        onChange={(record) => { onChurchieChange?.(record); }} />;
    }
    if (game.kind === 'sixes') {
      return <div key={game.id}>
        {!supportsRoundGame(round, 'sixes') && <p>Sixes and 3s choices are temporarily unavailable in this app version.</p>}
        <SixesHoleControls round={round} game={game} holeNumber={holeNumber} etag={etag ?? ''}
          disabled={locked || !onSixesChange}
          staged={draft?.sixes?.find((record) => record.gameId === game.id && record.number === holeNumber)}
          onChange={(record) => { onSixesChange?.([...(draft?.sixes ?? []).filter((entry) => entry.gameId !== game.id), record]); }} />
      </div>;
    }
    if (game.kind === 'nassau' || game.kind === 'match-play') return <div key={game.id}>
      {!supportsRoundGame(round, game.kind) && <p>{game.kind === 'match-play' ? 'Match Play' : 'Nassau'} choices are temporarily unavailable in this app version.</p>}
      <NassauHoleControls game={game} result={round.games?.results.find((result) => result.gameId === game.id)?.nassau}
        players={round.cards} holeNumber={holeNumber} etag={etag ?? ''} disabled={locked}
        turnPressSupported={round.nassauTurnPress === true}
        saved={saved.nassau?.find((record) => record.gameId === game.id && record.number === holeNumber)}
        draft={draft?.nassau?.find((record) => record.gameId === game.id && record.number === holeNumber)}
        onChange={(record) => { onNassauChange([...(draft?.nassau ?? []).filter((entry) => entry.gameId !== game.id), record]); }} />
    </div>;
    if (game.kind === 'wolf') {
      const group = round.groups.find((entry) => entry.number === groupNumber);
      const records = round.cards.find((card) => card.playerId === group?.playerIds[0])?.holes
        .flatMap((hole) => hole.score.wolf?.filter((record) => record.choice.gameId === game.id) ?? []) ?? [];
      const orderReceipt = game.orderMode ? wolfOrder(game, round, records) : null;
      const staged = draft?.wolf?.find((record) => record.choice.gameId === game.id && record.number === holeNumber);
      const previewRecords = staged ? [...records.filter((record) => record.number !== holeNumber), staged] : records;
      const result = round.games?.results.find((result) => result.gameId === game.id)?.wolf;
      const layout = [...round.layout].sort((a, b) => a.number - b.number);
      const start = layout.findIndex((hole) => hole.number === groupStartingHole(round.groups.find((group) => group.number === groupNumber), layout));
      const prefix = [...layout.slice(start), ...layout.slice(0, start)].slice(0, -2);
      const reviewMessages = prefix.flatMap((hole) => {
        const saved = result?.holes.find((entry) => entry.number === hole.number);
        if (saved?.status === 'pending' && saved.mode === null && saved.wolfId) return [`Hole ${String(hole.number)}: record ${round.cards.find((card) => card.playerId === saved.wolfId)?.displayName ?? 'the golfer'}'s Wolf declaration.`];
        if (saved?.status === 'pending') return [`Hole ${String(hole.number)}: save all group scores.`];
        if (saved?.status === 'unavailable') return [`Hole ${String(hole.number)}: review Wolf scores and captured inputs.`];
        return [];
      });
      for (const linked of round.games?.configuration.games.filter((entry) => entry.kind === 'dots'
        && entry.mode === 'linked' && entry.linkedGameId === game.id) ?? []) {
        const dots = round.games?.results.find((entry) => entry.gameId === linked.id)?.dots;
        if (dots?.holes.some((hole) => prefix.some((entry) => entry.number === hole.number) && hole.status !== 'complete')) {
          reviewMessages.push(`${linked.name}: review pending or unavailable specials on earlier holes.`);
        }
      }
      return <div key={game.id}>
      {!supportsRoundGame(round, 'wolf') && <p>Wolf choices are temporarily unavailable in this app version.</p>}
      {game.version === 2 && game.highLowSweep === true && round.wolfHighLowSweep !== true
        && <p>Wolf High/Low Sweep is temporarily unavailable in this app version.</p>}
      <WolfHoleControls game={game} wolfId={game.orderMode && (staged?.order || game.version === 1)
        ? wolfForHole(game, round, holeNumber, previewRecords) : game.version === 2
        ? result?.holes.find((hole) => hole.number === holeNumber)?.wolfId ?? null
        : wolfForHole(game, round, holeNumber)} players={round.cards}
        firstHole={groupStartingHole(group, round.layout)} savedOrder={orderReceipt ?? undefined}
        orderSupported={round.wolfOrderVersion === 1} declineSupported={round.wolfPartnerDecline === true}
        comeback={result?.comeback} holes={result?.holes} reviewMessages={reviewMessages}
        holeNumber={holeNumber} etag={etag ?? ''} disabled={locked || game.orderMode !== undefined && round.wolfOrderVersion !== 1 || game.version === 2
          && (!round.wolfRulesVersions?.includes(2) || game.highLowSweep === true && round.wolfHighLowSweep !== true)}
        saved={saved.wolf?.find((record) => record.choice.gameId === game.id && record.number === holeNumber)}
        draft={draft?.wolf?.find((record) => record.choice.gameId === game.id && record.number === holeNumber)}
        onChange={(record) => { onWolfChange([...(draft?.wolf ?? []).filter((entry) => entry.choice.gameId !== game.id), record]); }}
        onClearOrder={() => { onWolfChange((draft?.wolf ?? []).filter((entry) => entry.choice.gameId !== game.id)); }} />
    </div>;
    }
    if (game.kind === 'dots') {
      const anchor = round.groups.find((group) => group.number === groupNumber)?.playerIds[0];
      const records = round.cards.find((card) => card.playerId === anchor)?.holes.flatMap((hole) => hole.score.dots ?? [])
        .filter((record) => record.gameId === game.id) ?? [];
      const staged = draft?.dots?.find((record) => record.gameId === game.id && record.number === holeNumber);
      const rotation = game.mode === 'rotating' ? dotsRotationContext(game, round, staged
        ? [...records.filter((record) => record.number !== holeNumber), staged] : records) : undefined;
      // Saved cards only, as the server decides it: a staged order must not make the hole look already played.
      const scoresExist = dotsFirstPlayedHole(round, game.groupNumber) !== null;
      const rotationLocked = records.some((record) => record.rotation !== undefined);
      const linkedToNines = game.mode === 'linked' && linkedBaseLabel(round, game) === 'Nines';
      const ninesLinkUnsupported = linkedToNines && round.ninesLinkedDots !== true;
      const linkedBase = game.mode === 'linked' ? round.games?.configuration.games.find((entry) => entry.id === game.linkedGameId) : undefined;
      const sixesLinkUnsupported = linkedBase?.kind === 'sixes' && round.sixesLinkedDots !== true;
      const nassauLinkUnsupported = linkedBase?.kind === 'nassau' && round.nassauDots !== true;
      const linkedSides = game.mode === 'linked' ? linkedDotsSides(round, game, holeNumber, draft?.sixes ?? []) : undefined;
      const individualUnsupported = game.mode === 'individual' && !supportsIndividualDotsPlayerCount(round, game.playerIds.length);
      const dotsLocked = locked || !onSpecialDotsChange || individualUnsupported || !supportsDotsSpecials(round, game.specials)
        || !supportsDotsGameRules(round, game)
        || game.sweepRule === 'manual-v1' && round.dotsManualSweep !== true
        || ninesLinkUnsupported || sixesLinkUnsupported || nassauLinkUnsupported;
      if (placement === 'before' && game.mode === 'rotating' && rotation) {
        const record = staged ?? saved.dots?.find((record) => record.gameId === game.id && record.number === holeNumber)
          ?? { number: holeNumber, gameId: game.id, gameEtag: etag ?? '', players: [], contests: [] };
        return <fieldset key={game.id} disabled={dotsLocked}><legend>{game.name}</legend>
          {!supportsDotsGameRules(round, game) && <p>Rotating Dots edits are temporarily unavailable in this app version.</p>}
          <DotsRotationControls game={game} holeNumber={holeNumber} record={record} rotation={rotation}
            scoresExist={scoresExist} locked={rotationLocked} players={round.cards}
            onChange={(record) => { onSpecialDotsChange?.([...(draft?.dots ?? []).filter((entry) => entry.gameId !== game.id),
              { ...record, gameEtag: etag ?? '' }]); }} />
        </fieldset>;
      }
      if (placement === 'preview') {
        return <DotsHighLowPreview key={game.id} round={round} game={game} number={holeNumber}
          playerScores={playerScores} record={staged} />;
      }
      const controls = <DotsHoleControls game={game} holeNumber={holeNumber}
      par={round.layout.find((hole) => hole.number === holeNumber)?.par ?? 0} etag={etag ?? ''} players={round.cards}
      playerPars={game.playerIds.map((playerId) => ({ playerId,
        par: round.playerTees?.find((entry) => entry.playerId === playerId)?.profile.holes.find((hole) => hole.number === holeNumber)?.par
          ?? round.layout.find((hole) => hole.number === holeNumber)?.par ?? 0 }))}
      scoreDerivedMurphy={round.dotsCallTargets === true} scoreDerivedParee={round.dotsCallTargets === true}
      scoreDerivedPullyMurphy={round.pullyMurphyTargets === true}
      coexistenceRules={round.dotsCoexistenceRulesVersion === 2}
      hoganBirdieMurphy={round.hoganBirdieMurphy === true}
      allowMurphyPresses={round.dotsCallTargets === true}
      playerScores={playerScores ?? round.cards.map((card) => ({ playerId: card.playerId,
        score: (card.playerId === playerId && playerScore !== undefined
          ? playerScore : card.holes.find((hole) => hole.number === holeNumber)?.score) ?? undefined }))}
      saved={saved.dots?.find((record) => record.gameId === game.id && record.number === holeNumber)}
      draft={draft?.dots?.find((record) => record.gameId === game.id && record.number === holeNumber)}
      context={linkedSides ? linkedSides.context : rotation?.contexts.find((context) => context.number === holeNumber)}
      contextLabel={game.mode === 'linked' ? linkedBaseLabel(round, game) : 'Wolf'}
      contextPreview={linkedSides?.preview === true}
      playerId={playerId} groupOnly={!playerId} rotation={rotation} scoresExist={scoresExist}
      rotationLocked={rotationLocked}
      showRotation={placement !== 'other'}
      disabled={dotsLocked}
      onChange={(record) => { onSpecialDotsChange?.([...(draft?.dots ?? []).filter((entry) => entry.gameId !== game.id), record]); }} />;
      return playerId ? <DotsEntryButton key={game.id} name={round.cards.find((card) => card.playerId === playerId)?.displayName ?? 'Golfer unavailable'}
        gameName={game.name} holeNumber={holeNumber} showGameName={games.filter((entry) => entry.kind === 'dots').length > 1}
        disabled={dotsLocked} staged={staged?.players.some((player) => player.playerId === playerId) === true}>
        {controls}
      </DotsEntryButton> : <Fragment key={game.id}>
        {individualUnsupported && <p>Individual Dots edits for this group size are temporarily unavailable in this app version.</p>}
        {!supportsDotsGameRules(round, game) && <p>Rotating Dots edits are temporarily unavailable in this app version.</p>}
        {game.sweepRule === 'manual-v1' && round.dotsManualSweep !== true && <p>Manual Sweep edits are temporarily unavailable in this app version.</p>}
        {ninesLinkUnsupported && <p>Dots linked to Nines edits are temporarily unavailable in this app version.</p>}
        {(sixesLinkUnsupported || nassauLinkUnsupported)
          && <p>Dots linked to {linkedBaseLabel(round, game)} edits are temporarily unavailable in this app version.</p>}
        {controls}
      </Fragment>;
    }
    return null;
  })}</div>;
}
