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
