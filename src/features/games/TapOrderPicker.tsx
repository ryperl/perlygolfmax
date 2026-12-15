import './tap-order-picker.css';
import type { TapOrderGolfer, TapOrderSlot } from './partner-order';

interface TapOrderPickerProps {
  /** Names the group for screen readers and tests, for example "Dots partner order". */
  readonly label: string;
  /** Every position, in tap order. The last one fills itself once a single golfer is left. */
  readonly slots: readonly TapOrderSlot[];
  readonly players: readonly TapOrderGolfer[];
  /** The order by position; an empty string marks a position not chosen yet. */
  readonly value: readonly string[];
  readonly disabled?: boolean;
  readonly onChange: (order: readonly string[]) => void;
  /**
   * Runs when the order becomes empty: "Clear order", or undoing the first golfer. Without it the picker sends an
   * order with every position empty. Games whose saves refuse an empty order drop it here instead.
   */
  readonly onClear?: () => void;
}

/** Copies the order so it has one entry per slot, with empty strings where nobody is chosen. */
function fullOrder(value: readonly string[], slotCount: number): string[] {
  return Array.from({ length: slotCount }, (_, position) => value[position] ?? '');
}

/** The first slot, in tap order, that has nobody in it yet. */
function nextOpenSlot(order: readonly string[], slots: readonly TapOrderSlot[]): TapOrderSlot | undefined {
  return slots.find((slot) => order[slot.position] === '');
}

/**
 * Puts the golfer in the next open slot. When that leaves one open slot and one golfer, the golfer goes in it:
 * there is no choice left to make, so the scorer taps three times for four golfers.
 */
function placeNext(order: readonly string[], slots: readonly TapOrderSlot[], players: readonly TapOrderGolfer[],
  playerId: string): string[] {
  const next = [...order];
  const open = nextOpenSlot(next, slots);
  if (!open) return next;
  next[open.position] = playerId;

  const openSlots = slots.filter((slot) => next[slot.position] === '');
  const unplaced = players.filter((player) => !next.includes(player.playerId));
  const lastSlot = openSlots[0];
  const lastGolfer = unplaced[0];
  if (openSlots.length === 1 && unplaced.length === 1 && lastSlot && lastGolfer) {
    next[lastSlot.position] = lastGolfer.playerId;
  }
  return next;
}

/** Empties the golfer's slot and every slot after it in tap order, so the scorer redoes the order from there. */
function clearFrom(order: readonly string[], slots: readonly TapOrderSlot[], playerId: string): string[] {
  const next = [...order];
  const tapIndex = slots.findIndex((slot) => next[slot.position] === playerId);
  for (const slot of slots.slice(tapIndex)) next[slot.position] = '';
  return next;
}

/** "Hank, Closest approach" once chosen, so a screen reader hears the position as well as the name. */
function golferButtonName(displayName: string, slot: TapOrderSlot | undefined): string {
  if (!slot) return displayName;
  return `${displayName}, ${slot.label}`;
}

function promptText(open: TapOrderSlot | undefined): string {
  if (open) return `Tap: ${open.label}`;
  return 'Order set. Tap a golfer to redo the order from there.';
}

/**
 * Chooses a partner order by tapping golfers one after another, in place of one dropdown per position.
 * Each chosen golfer shows its number and position name; tapping a chosen golfer undoes the order from there.
 */
export function TapOrderPicker({ label, slots, players, value, disabled = false, onChange, onClear }: TapOrderPickerProps) {
  const order = fullOrder(value, slots.length);
  const open = nextOpenSlot(order, slots);
  const anyChosen = order.some((playerId) => playerId !== '');

  function clear() {
    if (onClear) onClear();
    else onChange(fullOrder([], slots.length));
  }

  function tap(playerId: string) {
    if (!order.includes(playerId)) {
      onChange(placeNext(order, slots, players, playerId));
      return;
    }
    const next = clearFrom(order, slots, playerId);
    // Undoing the first golfer empties the order: that is a clear, so games that drop an empty order get the chance.
    if (next.every((id) => id === '')) clear();
    else onChange(next);
  }

  return <div className="tap-order" role="group" aria-label={label}>
    <p className="tap-order-prompt" aria-live="polite">{promptText(open)}</p>
    <div className="tap-order-grid">{players.map((player) => {
      const tapIndex = slots.findIndex((slot) => order[slot.position] === player.playerId);
      const slot = slots[tapIndex];
      return <button type="button" key={player.playerId} className="tap-order-golfer" disabled={disabled}
        aria-label={golferButtonName(player.displayName, slot)} aria-pressed={slot !== undefined} onClick={() => { tap(player.playerId); }}>
        <span className="tap-order-name">{player.displayName}</span>
        {slot && <span className="tap-order-slot">
          <span className="tap-order-number" aria-hidden="true">{tapIndex + 1}</span>
          <span className="tap-order-slot-label">{slot.label}</span>
        </span>}
      </button>;
    })}</div>
    {anyChosen && <button type="button" className="button-ghost tap-order-clear" disabled={disabled} onClick={clear}>
      Clear order</button>}
  </div>;
}
