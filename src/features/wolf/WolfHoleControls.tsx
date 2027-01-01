import type { WolfComebackState, WolfGameDefinition, WolfHoleChoice, WolfHoleRecord, WolfHoleResult, WolfOrderReceipt } from '../../domain/wolf';
import { slotsInPositionOrder, wolfPositionLabels } from '../games/partner-order';
import { TapOrderPicker } from '../games/TapOrderPicker';
import { wolfOrderVersion } from '../../domain/wolf';
import { WolfSoloProgress } from './WolfSoloProgress';
import { WolfDeclarationPicker, type WolfDeclarationPick } from './WolfDeclarationPicker';

/** The chips show a partner, declined partner, Blind or PIG choice; an order-only draft has no declaration yet. */
function pickedDeclaration(choice: WolfHoleChoice | undefined): WolfDeclarationPick | undefined {
  if (!choice) return undefined;
  if (choice.mode === 'partner' || choice.mode === 'declined') return { mode: choice.mode, partnerId: choice.partnerId };
  if (choice.mode === 'order') return undefined;
  return { mode: choice.mode };
}

export function WolfHoleControls({ game, wolfId, holeNumber, etag, saved, draft, players, disabled, comeback, onChange, holes, reviewMessages = [],
  firstHole, savedOrder, orderSupported = false, declineSupported = false, onClearOrder }: {
  readonly game: WolfGameDefinition;
  readonly wolfId: string | null;
  readonly holeNumber: number;
  readonly etag: string;
  readonly saved: WolfHoleRecord | undefined;
  readonly draft: WolfHoleRecord | undefined;
  readonly players: readonly { readonly playerId: string; readonly displayName: string }[];
  readonly disabled: boolean;
  readonly comeback?: WolfComebackState | undefined;
  readonly holes?: readonly WolfHoleResult[] | undefined;
  readonly reviewMessages?: readonly string[];
  readonly onChange: (record: WolfHoleRecord) => void;
  readonly firstHole?: number | undefined;
  readonly savedOrder?: WolfOrderReceipt | undefined;
  readonly orderSupported?: boolean;
  /** The API can record a picked partner who declined the Wolf (`wolfPartnerDecline` on the round). */
  readonly declineSupported?: boolean;
  /**
   * Drops this hole's unsaved Wolf record when the scorer clears the first-tee order. An empty order would block
   * the save, raw scores included, and a declaration made under it has no Wolf any more.
   */
  readonly onClearOrder?: () => void;
}) {
  const record = draft ?? saved;
  const name = (id: string) => players.find((player) => player.playerId === id)?.displayName ?? 'Golfer unavailable';
  // A choice made for a different Wolf under an earlier order no longer counts, so the hole is declared again.
  const earlierOrderChoice = holes?.find((hole) => hole.number === holeNumber)?.earlierOrderChoice === true;
  const savedChoice = saved?.choice.mode !== 'order' && !earlierOrderChoice ? saved?.choice : undefined;
  const choice = savedChoice ?? (draft ?? (earlierOrderChoice ? undefined : saved))?.choice;
  const declarationLocked = savedChoice !== undefined;
  const order = savedOrder ?? record?.order;
  const orderMissing = game.orderMode !== undefined && !savedOrder;
  const orderVersion = wolfOrderVersion(game);
  // Once the order changed after scoring it lives in the game settings, so a declaration never carries one.
  const commonOrder = record?.order && orderVersion === 0 ? { order: record.order } : {};
  const receipt = game.version === 2 && comeback?.status === 'available' && comeback.receipt ? { comeback: comeback.receipt } : {};
  const allowDecline = declineSupported && game.version === 2;
  const partners = game.playerIds.filter((id) => id !== wolfId).map((id) => ({ playerId: id, displayName: name(id) }));

  /** Stages the hole's declaration, keeping a drafted outcome and the receipts this hole carries. */
  function declare(pick: WolfDeclarationPick) {
    const namesPartner = pick.mode === 'partner' || pick.mode === 'declined';
    if (namesPartner && !partners.some((golfer) => golfer.playerId === pick.partnerId)) return;
    if (pick.mode === 'declined' && !allowDecline) return;
    if (pick.mode === 'pig' && !game.allowPig) return;
    const common = { gameId: game.id, gameEtag: etag, ...(orderVersion > 0 ? { orderVersion } : {}) };
    const outcome = record?.outcome ? { outcome: record.outcome } : {};
    onChange({ number: holeNumber, ...receipt, ...commonOrder, choice: { ...common, ...pick }, ...outcome });
  }
  /**
   * The first-tee order is chosen in score entry on the group's first hole, so the picker stays there. Once the
   * order is saved it shows on the Games view instead of on every hole; before then, other holes get one line
   * saying where to choose it.
   */
  function orderStep() {
    if (!game.orderMode || savedOrder) return null;
    const unsupported = !orderSupported && <p>First-tee Wolf order is temporarily unavailable.</p>;
    if (firstHole !== holeNumber) {
      return <>
        <p className="game-hint">Wolf order: choose it on hole {firstHole}. Raw scores can still be saved.</p>
        {unsupported}
      </>;
    }
    return <fieldset disabled={disabled || !orderSupported}><legend>{game.name} · Wolf order</legend>
      <TapOrderPicker label={`Golfers in ${game.name} Wolf order`} slots={slotsInPositionOrder(wolfPositionLabels)}
        players={game.playerIds.map((id) => ({ playerId: id, displayName: name(id) }))}
        value={order?.playerIds ?? []} onChange={chooseOrder} {...(onClearOrder ? { onClear: onClearOrder } : {})} />
      <small>Save &amp; Next locks this order with the hole. Raw scores can be saved without an order.</small>
      {unsupported}
    </fieldset>;
  }

  /** Stages the tapped order, keeping a declaration already drafted for this hole. */
  function chooseOrder(playerIds: readonly string[]) {
    const keptChoice = choice && choice.mode !== 'order' ? choice : undefined;
    const orderOnly: WolfHoleChoice = { gameId: game.id, gameEtag: etag, mode: 'order' };
    onChange({ number: holeNumber, choice: keptChoice ?? orderOnly, order: { playerIds } });
  }

  return <>
    {orderStep()}
    <fieldset disabled={disabled || wolfId === null}><legend>{game.name} · Hole {holeNumber}</legend>
    <p>Wolf: {wolfId ? name(wolfId) : comeback?.status === 'pending' ? 'Pending earlier entries' : 'Unavailable'} · Tees last</p>
    <WolfDeclarationPicker wolf={wolfId ? { playerId: wolfId, displayName: name(wolfId) } : null}
      partners={partners} allowPig={game.allowPig} allowDecline={allowDecline} value={pickedDeclaration(choice)}
      locked={declarationLocked} onPick={declare} />
    {earlierOrderChoice && !draft && <p role="status">The saved declaration was made for a different Wolf before the order
      changed. It is kept but no longer counts; record this hole&apos;s declaration again.</p>}
    {declarationLocked && <p>Saved mode and partner are locked.{game.version === 1 && ' Explicit match outcomes may still be corrected.'}</p>}
    {game.version === 1 && <label>Wolf match outcome<select disabled={!choice} value={record?.outcome ?? 'scores'} onChange={(event) => {
      const outcome = event.target.value;
      if (choice && choice.mode !== 'order' && (outcome === 'scores' || outcome === 'wolf' || outcome === 'opponents' || outcome === 'halved'))
        onChange({ number: holeNumber, ...commonOrder, choice: { ...choice, gameEtag: etag }, outcome });
    }}><option value="scores">Use actual saved strokes</option><option value="wolf">Wolf side wins · conceded</option>
      <option value="opponents">Opponents win · conceded</option><option value="halved">Explicitly halved</option></select></label>}
    {game.version === 2 && wolfId === null && !orderMissing && <p>Wolf selection is pending authoritative saved prefix scores and linked specials. Save or refresh earlier holes before declaring.</p>}
    {game.version === 2 && wolfId === null && !orderMissing && reviewMessages.length > 0 && <div role="alert">
      <p>Review earlier holes before choosing the final-two-hole Wolf:</p>
      <ul>{reviewMessages.map((message) => <li key={message}>{message}</li>)}</ul>
    </div>}
    <WolfSoloProgress game={game} holes={holes} players={players} />
    {comeback?.status === 'available' && <p>Comeback Wolf: {comeback.receipt ? name(comeback.receipt.wolfId) : 'Pending'} · Lowest saved combined dots.
      Selection freezes with the first final-two-hole declaration.</p>}
    {comeback?.changed && <p role="status">Earlier saved results changed after comeback selection. The chosen Wolf remains unchanged.</p>}
    {saved?.recordedLate && <p>Choice recorded after scores were saved. Tee-shot timing was not verified.</p>}
  </fieldset></>;
}
