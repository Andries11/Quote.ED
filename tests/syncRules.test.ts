// Ticket #383 (sync part 2), owner decision on #380 (19 Dec 2026): newest edit wins. Pure rules, no database and no network.
//   R1  a newer time wins; the same time is the same version and is not fetched again; anything beats "no version" ('' is older than all)
//   R2  records to fetch: missing here, or newer there; not when this PC deleted the record later than that version
//   R3  deletions to apply: newer than this PC's version and than any deletion it remembers
//   R4  big lists are asked for in parts (200 records per message keeps every message small)
import { describe, expect, it } from 'vitest';
import { deletionsToApply, idsToFetch, inParts, isNewer, type Holdings } from '../src/domain/SyncRules';

const T1 = '2026-12-19T08:00:00.000Z', T2 = '2026-12-19T08:00:00.001Z', EPOCH = '1970-01-01T00:00:00.000Z';
const holds = (rows: [string, string][], tombs: [string, string][] = []): Holdings => ({ rows: new Map(rows), tombs: new Map(tombs) });

describe('sync rules (#383, newest edit wins #380)', () => {
  it('R1 newer wins, same time is the same version, and every time beats an empty one', () => {
    expect(isNewer(T1, T2)).toBe(true);
    expect(isNewer(T2, T1)).toBe(false);
    expect(isNewer(T1, T1)).toBe(false);
    expect(isNewer(undefined, EPOCH)).toBe(true);
    expect(isNewer('', EPOCH)).toBe(true);
  });
  it('R1b (#536) on an equal time the larger content hash wins, the same on every PC; the same content is the same version; no hashes means the same version', () => {
    expect(isNewer(T1, T1, 'aaaa', 'bbbb')).toBe(true);
    expect(isNewer(T1, T1, 'bbbb', 'aaaa')).toBe(false);
    expect(isNewer(T1, T1, 'aaaa', 'aaaa')).toBe(false);
    expect(isNewer(T1, T1, undefined, 'bbbb')).toBe(false);
    expect(isNewer(T2, T1, 'aaaa', 'bbbb'), 'a hash never beats a newer time').toBe(false);
  });
  it('R2b (#536) an equal-time record with the larger hash is fetched, one with the smaller is not, and a record is not fetched back over a deletion of the same time', () => {
    const mine = { ...holds([['a', T1], ['b', T1]], [['d', T1]]), hashes: new Map([['a', '1111'], ['b', '9999']]) };
    expect(idsToFetch([['a', T1], ['b', T1], ['d', T1]], mine, new Map([['a', '2222'], ['b', '2222'], ['d', 'ffff']]))).toEqual(['a']);
  });
  it('R2 fetches what is missing or newer, never what this PC deleted later', () => {
    const mine = holds([['a', T2], ['b', T1]], [['d', T2]]);
    expect(idsToFetch([['a', T1], ['b', T2], ['c', EPOCH], ['d', T1]], mine)).toEqual(['b', 'c']);
    expect(idsToFetch([['d', '2026-12-19T09:00:00.000Z']], mine), 'an edit made after the deletion comes back').toEqual(['d']);
  });
  it('R3 applies a deletion only when it is newer than what this PC has', () => {
    const mine = holds([['a', T1], ['b', T2]], [['c', T2]]);
    expect(deletionsToApply([['a', T2], ['b', T1], ['c', T1], ['x', T1]], mine)).toEqual([['a', T2], ['x', T1]]);
  });
  it('R4 splits 450 ids into parts of 200, 200 and 50', () => {
    const ids = Array.from({ length: 450 }, (_, i) => `id${i}`);
    expect(inParts(ids, 200).map(p => p.length)).toEqual([200, 200, 50]);
    expect(inParts(ids, 200).flat()).toEqual(ids);
    expect(inParts([], 200)).toEqual([]);
  });
});
