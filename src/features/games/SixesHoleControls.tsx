import type { RoundScores, Scorecard } from '../../domain/scoring';
import type { SixesGameDefinition, SixesHoleRecord, SixesRotation } from '../../domain/sixes';
import { sixesAnchorPlayerId, sixesRecordsFor, sixesRotation } from '../../domain/sixes';
import { sixesGameName } from './game-draft';

interface SixesHoleControlsProps {
  readonly round: RoundScores;
  readonly game: SixesGameDefinition;
  readonly holeNumber: number;
  /** The scorer's unsaved order for this hole, if any. */
  readonly staged: SixesHoleRecord | undefined;
  readonly etag: string;
  readonly disabled: boolean;
  readonly onChange: (record: SixesHoleRecord) => void;
}

const positionLabels = {
  'tee-flip': ['First in tee flip', 'Second in tee flip', 'Third in tee flip', 'Fourth in tee flip'],
  approach: ['Closest approach', 'Next closest approach', 'Next farthest approach', 'Farthest approach'],
} as const;

function orderHint(orderMode: SixesGameDefinition['orderMode']): string {
  if (orderMode === 'approach') {
    return 'Rank your first-hole approaches from closest to farthest: closest + farthest play the middle two.';
  }
  return 'Choose your first-tee flip order: first + second play third + fourth.';
}

/** The round's cards with the staged order placed on the group-first card, to preview the teams. */
function withStagedOrder(round: RoundScores, game: SixesGameDefinition,
  staged: SixesHoleRecord | undefined): readonly Scorecard[] {
  const anchor = sixesAnchorPlayerId(game, round.groups);
  if (!staged || !anchor) return round.cards;
  return round.cards.map((card) => card.playerId !== anchor ? card : { ...card, holes: card.holes.map((hole) =>
    hole.number !== staged.number ? hole : { ...hole, score: { ...hole.score, sixes: [staged] } }) });
}

function previewRotation(round: RoundScores, game: SixesGameDefinition,
  staged: SixesHoleRecord | undefined): SixesRotation {
  const layoutNumbers = round.layout.map((hole) => hole.number);
  return sixesRotation(game, { layoutNumbers, groups: round.groups, cards: withStagedOrder(round, game, staged) });
}

function isCompleteOrder(order: readonly string[], game: SixesGameDefinition): boolean {
  return order.length === 4 && new Set(order).size === 4 && order.every((id) => game.playerIds.includes(id));
}

/** For example "Golfer A + Golfer B vs Golfer C + Golfer D". */
function teamsText(sides: readonly (readonly string[])[], name: (id: string) => string): string {
  return sides.map((side) => side.map(name).join(' + ')).join(' vs ');
}

/** Puts a golfer into one order position, swapping with wherever that golfer was before. */
function placeGolfer(order: readonly string[], index: number, playerId: string): readonly string[] {
  const next = [...order];
  const other = next.indexOf(playerId);
  if (playerId && other >= 0) next[other] = next[index] ?? '';
  next[index] = playerId;
  return next;
}

/**
 * Score-entry controls for one Sixes or 3s game, shown above the score fields. Before the order is
 * saved, the scorer chooses P1-P4 on the group's first played hole; it saves with that hole and then
 * locks. Afterwards only the current hole's teams are shown, never a future schedule.
 */
export function SixesHoleControls(props: SixesHoleControlsProps) {
  const { round, game, holeNumber, staged, etag, disabled, onChange } = props;
  const name = (id: string) => round.cards.find((card) => card.playerId === id)?.displayName ?? 'Golfer unavailable';
  const saved = sixesRecordsFor(game, round.groups, round.cards)[0];
  const rotation = previewRotation(round, game, saved ? undefined : staged);
  const current = rotation.holes.find((hole) => hole.number === holeNumber);
  const teams = current?.status === 'ready' ? teamsText(current.sides, name) : null;
  const title = `${game.name} · ${sixesGameName(game.rotationHoles)}`;

  if (saved) {
    return <section aria-label={`${game.name} current teams`}>
      <h4>{title} · Current teams</h4>
      {teams ? <p>{teams}{saved.order.recordedLate && <small> · Order recovered late, marked by the server</small>}</p>
        : <p role="alert">Current teams are unavailable. Refresh and review saved inputs.</p>}
    </section>;
  }

  // Where the order belongs and whether scores exist come from saved cards only; the staged
  // order would otherwise make this hole look already played.
  const savedFirstHole = previewRotation(round, game, undefined).firstHole;
  const eligible = savedFirstHole === null || savedFirstHole === holeNumber;
  if (!eligible) {
    return <section aria-label={`${game.name} partner order`}>
      <h4>{title} · Set initial order</h4>
      <p>Partner order is missing. Return to first played hole {savedFirstHole} to recover it; no partners are inferred.</p>
    </section>;
  }
  const order = staged?.order.playerIds ?? ['', '', '', ''];
  const labels = positionLabels[game.orderMode];
  const scoresExist = savedFirstHole !== null;
  function choose(index: number, playerId: string) {
    const playerIds = placeGolfer(order, index, playerId);
    onChange({ number: holeNumber, gameId: game.id, gameEtag: etag, order: { playerIds } });
  }
  // An order with no golfer chosen is not sent, so raw scores save and the order stays pending.
  function clearOrder() {
    onChange({ number: holeNumber, gameId: game.id, gameEtag: etag, order: { playerIds: ['', '', '', ''] } });
  }
  return <fieldset disabled={disabled} aria-label={`${game.name} partner order`}>
    <legend>{title} · Set initial order</legend>
    <p>{orderHint(game.orderMode)} Save &amp; Next saves it with this hole; the order then locks.</p>
    {scoresExist && <p role="note">Scores already exist. Saving the recovered order is marked late by the server.</p>}
    <div className="dots-rotation-order">{labels.map((label, index) => <label key={label}>
      {label}<select value={order[index] ?? ''} onChange={(event) => { choose(index, event.target.value); }}>
        <option value="">Choose golfer</option>
        {game.playerIds.map((id) => <option key={id} value={id}>{name(id)}</option>)}
      </select></label>)}</div>
    {teams && <p>Partner preview · {teams}</p>}
    {!isCompleteOrder(order, game) && <p>Results are pending until all four positions are chosen and saved.</p>}
    {order.some((id) => id !== '') && !isCompleteOrder(order, game) && <>
      <p>Not ready to choose all four? Clear the order to save scores now and set it on this hole later.</p>
      <button type="button" onClick={clearOrder}>Clear order</button></>}
  </fieldset>;
}
