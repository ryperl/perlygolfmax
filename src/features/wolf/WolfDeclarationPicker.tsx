import './wolf-declaration.css';

/** A Wolf declaration the scorer can pick: a partner, a partner who declined and plays alone, or a solo mode. */
export type WolfDeclarationPick =
  | { readonly mode: 'partner' | 'declined'; readonly partnerId: string }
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
  /** The game and API can record a picked partner who declined the Wolf. */
  readonly allowDecline?: boolean;
  /** The declaration shown as chosen, saved or drafted. */
  readonly value: WolfDeclarationPick | undefined;
  /** A saved declaration cannot change, so every chip is disabled. */
  readonly locked: boolean;
  readonly onPick: (pick: WolfDeclarationPick) => void;
}

function pickedPartnerId(value: WolfDeclarationPick | undefined): string | undefined {
  return value?.mode === 'partner' || value?.mode === 'declined' ? value.partnerId : undefined;
}

function isPicked(value: WolfDeclarationPick | undefined, pick: WolfDeclarationPick): boolean {
  if (!value || value.mode !== pick.mode) return false;
  return pickedPartnerId(value) === pickedPartnerId(pick);
}

function joinNames(golfers: readonly Golfer[], separator: string): string {
  return golfers.map((golfer) => golfer.displayName).join(separator);
}

/** "Hank + Moe vs Lou + Sal", so the group can check the teams before Save & Next. */
function readBack(wolf: Golfer | null, partners: readonly Golfer[], value: WolfDeclarationPick | undefined): string | null {
  if (!wolf || !value) return null;
  if (value.mode === 'blind' || value.mode === 'pig') {
    const everyoneElse = joinNames(partners, ', ');
    if (value.mode === 'pig') return `PIG: ${wolf.displayName} alone vs ${everyoneElse} · ×3`;
    return `${wolf.displayName} alone vs ${everyoneElse} · ×2`;
  }

  const partnerId = pickedPartnerId(value);
  const partner = partners.find((golfer) => golfer.playerId === partnerId);
  if (!partner) return null;
  const opponents = partners.filter((golfer) => golfer.playerId !== partnerId);
  if (value.mode === 'declined') return `${partner.displayName} alone vs ${joinNames([wolf, ...opponents], ', ')} · ×2`;
  return `${wolf.displayName} + ${partner.displayName} vs ${joinNames(opponents, ' + ')}`;
}

/**
 * Records the hole's Wolf declaration with one tap: a partner chip per golfer, then Blind Wolf and PIG under
 * "Go alone". Once a partner is picked, one more chip records that they turned the Wolf down and play alone.
 * Every chip is the same size. The chosen chip carries a check mark, so the state never depends on color alone.
 * A saved declaration locks every chip; a disabled fieldset around the picker does the same.
 */
export function WolfDeclarationPicker({ wolf, partners, allowPig, allowDecline = false, value, locked,
  onPick }: WolfDeclarationPickerProps) {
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

  /** Only a picked partner can decline; a saved choice shows the chip only when that is what was saved. */
  function declineRow() {
    const picked = partners.find((golfer) => golfer.playerId === pickedPartnerId(value));
    if (!picked) return null;
    if (value?.mode !== 'declined' && (!allowDecline || locked)) return null;
    const heading = `${picked.displayName} says no?`;
    return <div role="group" aria-label={heading} className="wolf-declaration-row">
      <span className="wolf-declaration-heading" aria-hidden="true">{heading}</span>
      <div className="chip-grid">
        {chip({ mode: 'declined', partnerId: picked.playerId }, 'Solo ×2', 'declined')}
      </div>
    </div>;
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
    {declineRow()}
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
