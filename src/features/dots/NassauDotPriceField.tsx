import { useId } from 'react';
import { parseMoney } from '../../domain/money';
import type { NassauDotPriceDraft } from './nassau-dot-price';
import { halfFrontPriceText, perDotText } from './nassau-dot-price';

interface NassauDotPriceFieldProps {
  readonly price: NassauDotPriceDraft;
  /** The linked Nassau's Front stake in cents, or null when it is not a valid amount. */
  readonly frontMinor: number | null;
  readonly onChange: (price: NassauDotPriceDraft) => void;
}

/** What the set price comes to, or how to fix it. */
function setPriceHint(amount: string): string {
  const text = amount.trim();
  if (!text) return 'Enter dollars, like 1 or .50. 0 plays for dots only.';
  const minor = parseMoney(text);
  if (minor === null) return 'Enter the price as dollars and cents, like 1 or .50.';
  return perDotText(minor);
}

/**
 * What one dot is worth in Dots linked to a Nassau: half the Front stake (the default, the same all round) or a
 * set price. It stays editable after scoring, so it is never disabled by the setup lock.
 */
export function NassauDotPriceField({ price, frontMinor, onChange }: NassauDotPriceFieldProps) {
  const name = useId();
  const hintId = useId();
  const half = halfFrontPriceText(frontMinor) ?? 'Set the Nassau Front stake first';
  const amount = price.kind === 'set' ? price.amount : '';
  return <fieldset className="nassau-dot-price">
    <legend>Price per dot</legend>
    <div className="game-basis nassau-dot-price-choice" role="radiogroup" aria-label="Price per dot"
      aria-describedby={hintId}>
      <label className="game-basis-option">
        <input type="radio" name={name} value="half-front" checked={price.kind === 'half-front'}
          onChange={() => { onChange({ kind: 'half-front' }); }} />
        <span>50% of the front stake</span>
      </label>
      <label className="game-basis-option">
        <input type="radio" name={name} value="set" checked={price.kind === 'set'}
          onChange={() => { onChange({ kind: 'set', amount }); }} />
        <span>Set price</span>
      </label>
    </div>
    {price.kind === 'half-front' ? <p id={hintId} className="nassau-dot-price-amount">{half}</p> : <>
      <label className="dots-stake">$ per dot<span className="dots-stake-field">
        <span aria-hidden="true">$</span>
        <input aria-label="$ per dot" inputMode="decimal" value={amount} aria-describedby={hintId}
          onChange={(event) => { onChange({ kind: 'set', amount: event.target.value }); }} /></span></label>
      <p id={hintId} className="nassau-dot-price-amount">{setPriceHint(amount)}</p>
    </>}
    <small>Dots settle on their own line, not inside the Nassau bets. The price can change after scoring.</small>
  </fieldset>;
}
