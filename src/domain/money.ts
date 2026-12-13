import type { PurseCurrency } from './purse.js';

export function parseMoney(text: string): number | null {
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(text)) return null;
  const [whole = '', fraction = ''] = text.split('.');
  const digits = whole.replace(/^0+/, '') || '0';
  if (digits.length > 14) return null;
  const minor = BigInt(digits) * 100n + BigInt(fraction.padEnd(2, '0'));
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
}

export function moneyText(minor: number): string {
  const exact = BigInt(minor);
  return `${String(exact / 100n)}.${String(exact % 100n).padStart(2, '0')}`;
}

/**
 * Formats exact cents for players with the currency symbol, such as `$1.00`.
 * en-US symbols keep the other purse currencies distinct: `CA$1.00`, `A$1.00`, `€1.00`, `£1.00`.
 */
export function formatMoney(minor: number | null, currency: PurseCurrency): string {
  if (minor === null || !Number.isSafeInteger(minor) || minor < 0) return 'Unavailable';
  const exact = BigInt(minor);
  const fraction = String(exact % 100n).padStart(2, '0');
  const formatter = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'symbol',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  // Format the whole units as a BigInt and splice in the exact cents, so no amount passes through floating point.
  return formatter.formatToParts(exact / 100n).map((part) => part.type === 'fraction' ? fraction : part.value).join('');
}

/**
 * Which way a golfer's net amount goes: 'due' when they collect, 'owes' when they pay, and nothing when even
 * or unknown. Pages color amounts by it.
 */
export function moneyDirection(minor: number | null): 'due' | 'owes' | undefined {
  if (minor === null || minor === 0) return undefined;
  return minor > 0 ? 'due' : 'owes';
}

/**
 * A golfer's net amount with its sign in front of the dollar sign: "+$24.00" when collecting, "−$25.50" (a true
 * minus, as wide as the plus) when paying, and "$0.00" when even.
 */
export function signedMoney(minor: number): string {
  if (minor > 0) return `+${formatMoney(minor, 'USD')}`;
  if (minor < 0) return `\u2212${formatMoney(-minor, 'USD')}`;
  return formatMoney(0, 'USD');
}
