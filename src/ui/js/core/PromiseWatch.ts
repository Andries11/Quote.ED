/** How close a started job is to the date promised to the customer (ticket #248). OK = nothing to say; HALF = half the promised time has passed; SOON = 3 days or less left (or due today); OVERDUE = past the date. */
export type PromiseStage = 'OK' | 'HALF' | 'SOON' | 'OVERDUE';

/** What to tell the user about one started job. */
export interface PromiseState { stage: PromiseStage; text: string; daysLeft: number }

/** The parts of a quote the promise check needs. */
export interface Watched { id: number; quoteNumber: string; status: string; startedAt: string | null; promisedDate: string | null; customerSnapshot: { name: string } | null; customerId: number | null }

/**
 * Turns a yyyy-mm-dd day into a whole number of days, so two days can be subtracted without time zones or daylight saving.
 * @param iso the day
 * @returns days since 1970-01-01
 */
function dayNumber(iso: string): number { return Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000); }

/**
 * Works out how a started job stands against the date promised to the customer: HALF once half of the promised time has passed,
 * SOON from 3 days before (including the day itself), OVERDUE after it.
 * @param startedAt the day production started, as yyyy-mm-dd
 * @param promisedDate the promised completion day, as yyyy-mm-dd
 * @param today today, as yyyy-mm-dd
 * @returns the stage, the sentence to show, and the days left (negative when overdue)
 */
export function promiseState(startedAt: string, promisedDate: string, today: string): PromiseState {
  const left = dayNumber(promisedDate) - dayNumber(today);
  const total = dayNumber(promisedDate) - dayNumber(startedAt);
  const stage: PromiseStage = left < 0 ? 'OVERDUE' : left <= 3 ? 'SOON' : (dayNumber(today) - dayNumber(startedAt)) * 2 >= total ? 'HALF' : 'OK';
  const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
  const text = stage === 'OVERDUE' ? `OVERDUE by ${days(-left)} (promised ${promisedDate})`
    : left === 0 ? `Due today (promised ${promisedDate})`
    : stage === 'SOON' ? `Nearing the promised date: ${days(left)} left (promised ${promisedDate})`
    : stage === 'HALF' ? `Half the promised time has passed: ${days(left)} left (promised ${promisedDate})`
    : `Promised completion: ${promisedDate}`;
  return { stage, text, daysLeft: left };
}

/**
 * The jobs that need a warning today: in production, with a promised date, and past the half-way mark. Most urgent (fewest days left) first.
 * @param quotes the quotes to look through
 * @param today today, as yyyy-mm-dd
 * @returns each warned job with its state
 */
export function warningsFor<T extends Watched>(quotes: T[], today: string): { quote: T; state: PromiseState }[] {
  return quotes.filter(q => q.status === 'IN_PRODUCTION' && q.startedAt && q.promisedDate)
    .map(q => ({ quote: q, state: promiseState(q.startedAt!, q.promisedDate!, today) }))
    .filter(w => w.state.stage !== 'OK').sort((a, b) => a.state.daysLeft - b.state.daysLeft);
}
