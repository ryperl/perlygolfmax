import type { GameDraft } from './game-draft';
import { withWolfAt } from './wolf-order-draft';

interface WolfOrderSettingsProps {
  readonly draft: GameDraft;
  readonly roster: readonly { readonly playerId: string; readonly displayName: string }[];
  readonly onChange: (draft: GameDraft) => void;
}

const positions = ['First Wolf', 'Second Wolf', 'Third Wolf', 'Fourth Wolf'];

/**
 * Picks the earned Wolf rotation after scoring starts. Choices saved for a different Wolf stay on the cards for
 * review, and those holes can be declared again in score entry.
 */
export function WolfOrderSettings({ draft, roster, onChange }: WolfOrderSettingsProps) {
  const order = draft.wolfPlayers ?? [];
  const displayName = (playerId: string) => roster.find((entry) => entry.playerId === playerId)?.displayName ?? 'Golfer unavailable';
  return <div className="dots-rotation-order">{positions.map((label, position) => <label key={label}>{label}
    <select value={order[position] ?? ''} onChange={(event) => {
      onChange({ ...draft, wolfPlayers: withWolfAt(order, position, event.target.value) });
    }}>{order.map((playerId) => <option key={playerId} value={playerId}>{displayName(playerId)}</option>)}</select>
  </label>)}</div>;
}
