// The same rule as src/ui/js/core/FinishDate.ts (the UI and the main program are built separately and cannot share a file).
// tests/promisedDate.test.ts (W2) checks that the two always give the same answer.
/** The most a production time may be: stops a typing slip (99999 weeks) from producing a date in the year 3000. */
const MAX_DAYS = 3650;

/**
 * Works out the day a job should be finished: the day it was started plus the production time on the quote (ticket #199).
 * Units understood: days, weeks, months (singular or plural, any letter case). Days and weeks may be decimals and a part of a day rounds UP;
 * months are calendar months and must be whole numbers (31 Jan + 1 month = the last day of February).
 * New times are whole numbers from 1 to 999 (ProductionRules), but v0.5.0 and older saved any text, so quotes from then can hold a decimal
 * such as "1.5": that is the only reason the decimal path and the 3650-day cap stay (#209).
 * @param startDate the day the job was moved to In production, as yyyy-mm-dd
 * @param value the production time as typed on the quote (a number)
 * @param unit the production unit on the quote (days, weeks or months)
 * @returns the finish day as yyyy-mm-dd, or null when it cannot be worked out (never a guess)
 */
export function finishBy(startDate: string, value: string, unit: string): string | null {
  const start = parseDay(startDate);
  const amount = /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value.trim()) : NaN;
  if (!start || !(amount > 0)) return null;
  const kind = unit.trim().toLowerCase().replace(/s$/, '');
  if (kind === 'month') {
    if (!Number.isInteger(amount) || amount > 120) return null;
    const month = start.getUTCMonth() + amount;
    const lastDay = new Date(Date.UTC(start.getUTCFullYear(), month + 1, 0)).getUTCDate();
    return format(new Date(Date.UTC(start.getUTCFullYear(), month, Math.min(start.getUTCDate(), lastDay))));
  }
  const days = kind === 'day' ? amount : kind === 'week' ? amount * 7 : NaN;
  if (!(days > 0) || days > MAX_DAYS) return null;
  return format(new Date(start.getTime() + Math.ceil(days - 1e-9) * 86_400_000));
}

/**
 * Reads a yyyy-mm-dd day (UTC midnight, so daylight saving can never shift it); null if it is not a real calendar day.
 * @param iso the text to read
 * @returns the day, or null
 */
function parseDay(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? d : null;
}

/**
 * @param d a day (UTC)
 * @returns it as yyyy-mm-dd
 */
function format(d: Date): string { return d.toISOString().slice(0, 10); }
