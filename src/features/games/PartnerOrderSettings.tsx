import { withGolferAt } from './partner-order';

interface PartnerOrderSettingsProps {
  /** One label per position, first to last. */
  readonly labels: readonly string[];
  readonly order: readonly string[];
  readonly roster: readonly { readonly playerId: string; readonly displayName: string }[];
  readonly onChange: (order: readonly string[]) => void;
}

/**
 * Picks a partner order after scoring starts (earned Wolf rotation, Sixes P1-P4). Records that no longer fit
 * the new order stay on the cards for review; results recalculate for every played hole.
 */
export function PartnerOrderSettings({ labels, order, roster, onChange }: PartnerOrderSettingsProps) {
  const displayName = (playerId: string) => roster.find((entry) => entry.playerId === playerId)?.displayName ?? 'Golfer unavailable';
  return <div className="dots-rotation-order">{labels.map((label, position) => <label key={label}>{label}
    <select value={order[position] ?? ''} onChange={(event) => { onChange(withGolferAt(order, position, event.target.value)); }}>
      {order.map((playerId) => <option key={playerId} value={playerId}>{displayName(playerId)}</option>)}
    </select>
  </label>)}</div>;
}
