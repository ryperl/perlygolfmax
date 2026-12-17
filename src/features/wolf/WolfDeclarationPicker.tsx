import './wolf-declaration.css';

/** A Wolf declaration the scorer can pick: a partner by id, or one of the solo modes. */
export type WolfDeclarationPick =
  | { readonly mode: 'partner'; readonly partnerId: string }
  | { readonly mode: 'blind' | 'pig' };

interface Golfer {
  readonly playerId: string;
  readonly displayName: string;
}

interface WolfDeclarationPickerProps {
  /** The Wolf, or null while the Wolf is still pending; the read-back needs the name. */
  readonly wolf: Golfer | null;
  /** The other golfers in the game, in game order. Partner chips show names only. */
  readonly partners: readonly Golfer[];
  readonly allowPig: boolean;
  /** The declaration shown as chosen, saved or drafted. */
  readonly value: WolfDeclarationPick | undefined;
  /** A saved declaration cannot change, so every chip is disabled. */
  readonly locked: boolean;
  readonly onPick: (pick: WolfDeclarationPick) => void;
}

function isPicked(value: WolfDeclarationPick | undefined, pick: WolfDeclarationPick): boolean {
  if (!value || value.mode !== pick.mode) return false;
  if (value.mode === 'partner' && pick.mode === 'partner') return value.partnerId === pick.partnerId;
  return true;
}

function joinNames(golfers: readonly Golfer[], separator: string): string {
  return golfers.map((golfer) => golfer.displayName).join(separator);
}

/** "Hank + Moe vs Lou + Sal", so the group can check the teams before Save & Next. */
function readBack(wolf: Golfer | null, partners: readonly Golfer[], value: WolfDeclarationPick | undefined): string | null {
  if (!wolf || !value) return null;
  if (value.mode !== 'partner') {
    const everyoneElse = joinNames(partners, ', ');
    if (value.mode === 'pig') return `PIG: ${wolf.displayName} alone vs ${everyoneElse} · ×3`;
    return `${wolf.displayName} alone vs ${everyoneElse} · ×2`;
  }

  const partnerId = value.partnerId;
  const partner = partners.find((golfer) => golfer.playerId === partnerId);
  if (!partner) return null;
  const opponents = partners.filter((golfer) => golfer.playerId !== partnerId);
  return `${wolf.displayName} + ${partner.displayName} vs ${joinNames(opponents, ' + ')}`;
}

/**
 * Records the hole's Wolf declaration with one tap: a partner chip per golfer, then Blind Wolf and PIG under
 * "Go alone". Every chip is the same size. The chosen chip carries a check mark, so the state never depends on
 * color alone. A saved declaration locks every chip; a disabled fieldset around the picker does the same.
 */
export function WolfDeclarationPicker({ wolf, partners, allowPig, value, locked, onPick }: WolfDeclarationPickerProps) {
  const teams = readBack(wolf, partners, value);

  function chip(pick: WolfDeclarationPick, label: string, detail?: string) {
    const picked = isPicked(value, pick);
    const key = pick.mode === 'partner' ? pick.partnerId : pick.mode;
    // "PIG ×3, before drives": the two lines would otherwise run together for a screen reader.
    const accessibleName = detail ? `${label}, ${detail}` : undefined;
    return <button key={key} type="button" className="chip wolf-declaration-chip" aria-pressed={picked}
      aria-label={accessibleName} disabled={locked}
      onClick={() => {
        if (!picked) onPick(pick);
      }}>
      <span className="wolf-declaration-label">{label}</span>
      {detail && <span className="wolf-declaration-detail">{detail}</span>}
    </button>;
  }

  // A plain group, not a nested fieldset: the hole's own fieldset already names the game and hole, and a second
  // bordered box with its own legend made the card too tall on a phone.
  return <div role="group" aria-label="Wolf declaration" className="wolf-declaration">
    <div role="group" aria-label="Partner" className="wolf-declaration-row">
      <span className="wolf-declaration-heading" aria-hidden="true">Partner</span>
      <div className="chip-grid">
        {partners.map((golfer) => chip({ mode: 'partner', partnerId: golfer.playerId }, golfer.displayName))}
      </div>
    </div>
    <div role="group" aria-label="Go alone" className="wolf-declaration-row">
      <span className="wolf-declaration-heading" aria-hidden="true">Go alone</span>
      <div className="chip-grid">
        {chip({ mode: 'blind' }, 'Blind ×2', 'after drives')}
        {allowPig && chip({ mode: 'pig' }, 'PIG ×3', 'before drives')}
      </div>
    </div>
    {teams && <p className="wolf-declaration-teams">{teams}</p>}
  </div>;
}
