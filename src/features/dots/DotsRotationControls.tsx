import { TapOrderPicker } from '../games/TapOrderPicker';
import { slotsInPositionOrder } from '../games/partner-order';
import type { DotsGameDefinition, DotsHoleRecord, DotsRotationContext } from '../../domain/dots';

/** The record with its unsaved order removed: an empty order would block the save, raw scores included. */
function withoutRotation(record: DotsHoleRecord): DotsHoleRecord {
  const { rotation: removed, ...rest } = record;
  void removed;
  return rest;
}

export function DotsRotationControls({ game, holeNumber, record, rotation, scoresExist, locked, players, onChange }: {
  readonly game: Extract<DotsGameDefinition, { readonly mode: 'rotating' }>;
  readonly holeNumber: number;
  readonly record: DotsHoleRecord;
  readonly rotation: DotsRotationContext;
  /**
   * Whether the group has saved scores, so the server will mark a new order late. It can't come from
   * `rotation.firstHole`, which an unsaved order also fills in.
   */
  readonly scoresExist: boolean;
  readonly locked: boolean;
  readonly players: readonly { readonly playerId: string; readonly displayName: string }[];
  readonly onChange: (record: DotsHoleRecord) => void;
}) {
  const name = (id: string) => players.find((player) => player.playerId === id)?.displayName ?? 'Golfer unavailable';
  const eligible = rotation.firstHole === null || rotation.firstHole === holeNumber;
  const order = rotation.rotation?.playerIds ?? ['', '', '', ''];
  const complete = order.length === 4 && new Set(order).size === 4 && order.every((id) => game.playerIds.includes(id));
  const current = rotation.contexts.find((context) => context.number === holeNumber);
  const approach = game.version === 3 && game.orderMode === 'approach';
  const labels = approach ? ['Closest approach', 'Next closest approach', 'Next farthest approach', 'Farthest approach']
    : game.version === 3 ? ['First in tee flip', 'Second in tee flip', 'Third in tee flip', 'Fourth in tee flip']
      : ['Dots P1', 'Dots P2', 'Dots P3', 'Dots P4'];
  return <section aria-label={`${game.name} partner rotation`}>
    <h4>{game.rotationHoles === 3 ? '3s' : 'Sixes'} · {locked ? 'Current teams' : 'Set initial order'}</h4>
    {current?.status === 'ready' && <p>{locked ? 'Saved teams' : 'Partner preview'} · {current.sides.map((side) =>
      side.map(name).join(' + ')).join(' vs ')}
      {locked && rotation.rotation?.recordedLate && <small> · Order recovered late, marked by the server</small>}</p>}
    {locked ? current?.status !== 'ready' && <p role="alert">Current teams are unavailable. Refresh and review saved inputs.</p>
      : eligible ? <>
        <p>{approach ? 'Rank your first-hole approaches from closest to farthest: closest + farthest play the middle two.'
          : game.version === 3 ? 'Choose your first-tee flip order: first + second play third + fourth.'
            : 'Choose the first played hole’s order.'} Save &amp; Next saves it with this hole; the order then locks.</p>
        {scoresExist && <p role="note">Scores already exist. Saving the recovered order is marked late by the server.</p>}
        <TapOrderPicker label={`Golfers in ${game.name} order`} slots={slotsInPositionOrder(labels)}
          players={game.playerIds.map((id) => ({ playerId: id, displayName: name(id) }))} value={order}
          onChange={(playerIds) => { onChange({ ...record, rotation: { playerIds } }); }}
          onClear={() => { onChange(withoutRotation(record)); }} />
        {!complete && <p>Sharing is pending until all four positions are chosen and saved.</p>}
      </> : <p>Partner order is missing. Return to first played hole {rotation.firstHole} to recover it; no partners are inferred.</p>}
  </section>;
}
