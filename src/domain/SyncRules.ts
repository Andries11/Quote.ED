/**
 * The decisions of live sync (#383), as pure functions. Owner decision on #380: newest edit wins. Times are ISO strings in one format
 * (YYYY-MM-DDTHH:MM:SS.sssZ, or '' for "older than anything"), so comparing them as text compares them as times.
 */

/** One record's id and its last-changed (or deleted) time, as [syncId, time]. */
export type Stamp = [string, string];

/** What one PC holds of one kind of record: the records it has and the deletions it remembers, each by syncId. */
export interface Holdings { rows: Map<string, string>; tombs: Map<string, string> }

/**
 * Whether a change made at `incoming` replaces what is held from `held` (newest edit wins; an equal time is the same version).
 * @param held the time of the version this PC has, or undefined when it has none
 * @param incoming the time of the other PC's version
 * @returns true when the other PC's version is newer
 */
export function isNewer(held: string | undefined, incoming: string): boolean {
  return held === undefined || incoming > held;
}

/**
 * Whether a time from another PC has the one format sync uses (#417), as SQLite's strftime('%Y-%m-%dT%H:%M:%fZ') writes it. Only then does
 * comparing times as text compare them as times. '' stays allowed: it is older than anything, and the group's list of PCs travels with it.
 * @param at the time as received
 * @returns true for YYYY-MM-DDTHH:MM:SS.sssZ or ''
 */
export function isSyncTime(at: unknown): at is string {
  if (typeof at !== 'string' || !/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/.test(at)) return false;
  if (at === '') return true;
  const t = Date.parse(at);   // an impossible time such as month 13 or hour 25 would sort after every real edit and win for ever
  return Number.isFinite(t);
}

/**
 * How far another PC's clock is from this PC's, in plain words, when more than 5 minutes (#417): "newest" is judged by each PC's own clock.
 * @param theirs the other PC's clock as it sent it
 * @param mine this PC's clock, in ms since 1970
 * @returns about how far, such as "12 minutes", "3 hours" or "2 days"; null for 5 minutes or less, or when no time was sent
 */
export function clockGap(theirs: unknown, mine: number): string | null {
  const ms = isSyncTime(theirs) ? Math.abs(Date.parse(theirs) - mine) : NaN;
  if (!(ms > 5 * 60_000)) return null;   // also when the time cannot be read
  const m = Math.round(ms / 60_000);
  return m < 120 ? `${m} minutes` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`;
}

/**
 * The records to fetch from another PC: those it has in a newer version than this PC, unless this PC deleted them later than that version.
 * @param theirs the other PC's records as [syncId, time]
 * @param mine what this PC holds of the same kind
 * @returns the syncIds to fetch, in the other PC's order
 */
export function idsToFetch(theirs: Stamp[], mine: Holdings): string[] {
  return theirs.filter(([id, at]) => isNewer(mine.rows.get(id), at) && isNewer(mine.tombs.get(id), at)).map(([id]) => id);
}

/**
 * The other PC's deletions to apply here: each one newer than this PC's version of the record and than any deletion it already remembers.
 * @param theirs the other PC's deletions as [syncId, deleted time]
 * @param mine what this PC holds of the same kind
 * @returns the deletions to apply
 */
export function deletionsToApply(theirs: Stamp[], mine: Holdings): Stamp[] {
  return theirs.filter(([id, at]) => isNewer(mine.tombs.get(id), at) && isNewer(mine.rows.get(id), at));
}

/**
 * Splits a list into parts of at most `size`, so no single message grows too large.
 * @param items the list
 * @param size the most items per part
 * @returns the parts, in order
 */
export function inParts<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
