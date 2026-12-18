/** Currency symbols for the currencies the app knows; anything else is shown as its code. Kept apart from dom.ts so it can be used (and tested) without a browser. */
const SYMBOLS: Record<string, string> = { ZAR: 'R', USD: '$', EUR: '€', GBP: '£' };
/**
 * Formats an amount the way every screen shows money, e.g. R4,500.00.
 * @param amount the amount as a decimal string
 * @param currency the currency code (ZAR by default)
 * @returns the formatted text
 */
export function money(amount: string | undefined, currency = 'ZAR'): string {
  const n = Number(amount ?? 0);
  const [whole, cents] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '-' : ''}${SYMBOLS[currency] ?? currency + ' '}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`;
}
