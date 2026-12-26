// Sweep #509 (area a) BUGS. Requirements: #506 (the Sync screen says "Could not reach this PC" for every real connection failure, a LinkError);
// CLAUDE.md / docs/SYNC.md (sync never talks to the internet: only private addresses on this PC's own networks); #417 (a time with a bad
// format is not copied; "newest" is judged by comparing times).
import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { LanLink, LinkError } from '../src/infra/LanLink';
import { ipv4, isLanPeer } from '../src/infra/lanAddresses';
import { isSyncTime } from '../src/domain/SyncRules';

describe('sync bugs (#509)', () => {
  it('an announced port outside 0-65535 is a connection failure (LinkError), not a thrown RangeError that shows "not a network problem"', async () => {
    const l = new LanLink({ key: randomBytes(32), isLan: a => a.startsWith('127.'), answer: () => ({}) });
    for (const port of [70000, -1]) expect(await l.ask('127.0.0.1', port, { c: 'a' }, 1000).catch(e => e), `port ${port}`).toBeInstanceOf(LinkError);
  });
  it('an address with leading zeros (010.1.1.1) is refused: Windows reads leading zeros as octal (010 = 8), which would be a public address', () => {
    expect(ipv4('010.1.1.1')).toBeNull();
    expect(isLanPeer('010.1.1.1', [{ address: '10.1.1.5', netmask: '255.0.0.0', broadcast: '10.255.255.255' }])).toBe(false);
  });
  it('a time such as 2026-13-45T25:61:61.000Z is not a real date, so it is not accepted as a sync time (it would sort as newer than every real edit for ever)', () => {
    expect(isSyncTime('2026-13-45T25:61:61.000Z')).toBe(false);
  });
});
