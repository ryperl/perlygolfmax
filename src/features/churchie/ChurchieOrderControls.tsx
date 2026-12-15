import './churchie-order.css';
import type { TapOrderSlot } from '../games/partner-order';
import { slotsInPositionOrder } from '../games/partner-order';
import { TapOrderPicker } from '../games/TapOrderPicker';

/**
 * Tap order for each way of choosing partners. Approach ranking asks for closest, farthest and next farthest
 * (P1, P4, P3); the golfer left over is P2 and fills in by itself.
 */
const orderSlots: Readonly<Record<'tee' | 'approach', readonly TapOrderSlot[]>> = {
  tee: slotsInPositionOrder(['Churchie P1', 'Churchie P2', 'Churchie P3', 'Churchie P4']),
  approach: [
    { label: 'Closest approach', position: 0 },
    { label: 'Farthest approach', position: 3 },
    { label: 'Next farthest approach', position: 2 },
    { label: 'Remaining golfer', position: 1 },
  ],
};

export function ChurchieOrderControls({ mode, value, players, circuit, disabled, onChange }: {
  readonly mode: 'tee' | 'approach';
  readonly value: readonly string[];
  readonly players: readonly { readonly playerId: string; readonly displayName: string }[];
  readonly circuit: readonly number[];
  readonly disabled: boolean;
  readonly onChange: (playerIds: readonly string[]) => void;
}) {
  const name = (id: string | undefined) => players.find((player) => player.playerId === id)?.displayName ?? 'Not chosen';
  const complete = value.length === 4 && new Set(value).size === 4
    && players.length === 4 && value.every((id) => players.some((player) => player.playerId === id));
  const preview = complete ? [
    [[value[0], value[3]], [value[1], value[2]]],
    [[value[0], value[2]], [value[1], value[3]]],
    [[value[0], value[1]], [value[2], value[3]]],
  ] : [];
  const pairings = <ol className="churchie-pair-preview" aria-label="Churchie partner rotation">
    {preview.map((pairs, index) => <li key={index}>
      <span>Holes {circuit.slice(index * 3, index * 3 + 3).join(', ')}</span>
      <span>{pairs.map((pair) => pair.map(name).join(' + ')).join(' vs ')}</span>
    </li>)}
  </ol>;
  return <section className="churchie-order" aria-label="Churchie partner order">
    <h3>{mode === 'approach' ? `Choose partners after approaches on hole ${String(circuit[0] ?? '—')}` : 'Set the order at the tee'}</h3>
    <TapOrderPicker label="Golfers in Churchie order" slots={orderSlots[mode]} players={players} value={value}
      disabled={disabled} onChange={onChange} onClear={() => { onChange([]); }} />
    {complete ? <details><summary>Preview partner rotation</summary>{pairings}
      {circuit.length > 9 && <p>Repeats for the next nine played holes.</p>}</details>
      : <p>{value.some(Boolean) ? mode === 'approach' ? 'Complete all three approach choices, or clear the order before saving.'
        : 'Choose all four tee positions before saving.'
        : 'Partners pending. Raw scores can still be saved without choosing an order.'}</p>}
  </section>;
}
