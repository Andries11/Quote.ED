// Sweep #509 (area a): sync under hostile or broken conditions. Requirements: docs/SYNC.md (encrypted with the group code; a PC with another code
// can neither read nor change anything; question <= 64 KB whole within 5 s; answers <= 16 MB; each answer repeats the tag; newest edit wins; deleted
// units stay deleted; a record with a bad time is not copied; nothing corrupts local data or hangs the app; only private LAN addresses are used).
import { describe, expect, it } from 'vitest';
import { connect } from 'node:net';
import { randomBytes } from 'node:crypto';
import { LanLink, LinkError, MAX_QUESTION } from '../src/infra/LanLink';
import { normaliseCode, newPairingCode, seal, unseal, keyFromCode } from '../src/infra/SyncCrypto';
import { isLanPeer, isPrivateIpv4 } from '../src/infra/lanAddresses';
import { clockGap, isSyncTime, deletionsToApply, idsToFetch } from '../src/domain/SyncRules';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { SyncRepository, SYNC_KINDS } from '../src/repositories/SyncRepository';
import { SyncExchange } from '../src/services/SyncExchange';
import { acceptedQuote, memoryApp } from './helpers';

const key = randomBytes(32);
const otherKey = randomBytes(32);
const local = (a: string) => a.startsWith('127.') || a.startsWith('::ffff:127.');

/** Opens a link whose answer echoes the tag. */
async function server(over: Partial<ConstructorParameters<typeof LanLink>[0]> = {}) {
  const link = new LanLink({ key, isLan: local, answer: q => ({ c: (q as { c?: string }).c, ok: true }), questionMs: 400, ...over });
  const port = await link.start(0);
  return { link, port, stop: () => link.stop() };
}
/** Sends raw bytes to a port and resolves with what came back until the server closes (or 1.5 s). */
function raw(port: number, bytes: Buffer, endAfter = true): Promise<Buffer> {
  return new Promise(resolve => {
    const got: Buffer[] = []; const s = connect({ port, host: '127.0.0.1' });
    s.on('data', (d: Buffer) => got.push(d)); s.on('error', () => undefined); s.on('close', () => resolve(Buffer.concat(got)));
    s.on('connect', () => { s.write(bytes); if (endAfter) s.end(); });
    setTimeout(() => { s.destroy(); resolve(Buffer.concat(got)); }, 1500);
  });
}
const framed = (b: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, b]); };

describe('sync link under garbage (#509, docs/SYNC.md Exchange, #419)', () => {
  it('answers nothing to random bytes, a zero length, a 4 GB length, a wrong-key message and a truncated message, and still answers a good question afterwards', async () => {
    const s = await server();
    try {
      for (const bad of [randomBytes(100), Buffer.alloc(4), Buffer.from([0xff, 0xff, 0xff, 0xff]), framed(seal(otherKey, { c: 'x', schema: 1 })),
        framed(seal(key, { c: 'x' })).subarray(0, 20), Buffer.alloc(0), framed(Buffer.alloc(MAX_QUESTION + 1, 1))]) {
        expect((await raw(s.port, bad)).length, 'no answer to a bad question').toBe(0);
      }
      const ok = await new LanLink({ key, isLan: local, answer: () => ({}) }).ask('127.0.0.1', s.port, { c: 'tag1' }, 2000);
      expect(ok).toEqual({ c: 'tag1', ok: true });
    } finally { await s.stop(); }
  });

  it('a question that is valid but replayed is answered with the new tag only when asked (replay of an old ANSWER is refused by the tag check)', async () => {
    const app = memoryApp(); const repo = new SyncRepository(app.database);
    const ex = new SyncExchange(repo, LATEST_SCHEMA_VERSION, '0.7.0');
    const old = ex.answer({ op: 'summary', c: 'old-tag', schema: LATEST_SCHEMA_VERSION });
    await expect(ex.pullFrom(async () => JSON.parse(JSON.stringify(old)))).rejects.toThrow(/does not match/);
  });

  it('a peer that sends part of its answer and then goes away makes ask() fail with a LinkError (not a hang, not a plain Error)', async () => {
    const { createServer } = await import('node:net');
    const srv = createServer(sock => { sock.on('error', () => undefined); sock.once('data', () => { const full = framed(seal(key, { c: 'a' })); sock.write(full.subarray(0, full.length - 5)); sock.destroy(); }); });
    await new Promise<void>(r => srv.listen(0, '127.0.0.1', () => r()));
    const port = (srv.address() as { port: number }).port;
    try {
      const err = await new LanLink({ key, isLan: local, answer: () => ({}) }).ask('127.0.0.1', port, { c: 'a' }, 3000).catch(e => e);
      expect(err).toBeInstanceOf(LinkError);
    } finally { srv.close(); }
  });

  it('a peer that sends an oversize length (17 MB) or garbage back is refused promptly with a LinkError', async () => {
    const { createServer } = await import('node:net');
    for (const reply of [() => { const l = Buffer.alloc(4); l.writeUInt32BE(17 * 1024 * 1024); return l; }, () => framed(randomBytes(64)), () => framed(seal(otherKey, { c: 'a' }))]) {
      const srv = createServer(sock => { sock.on('error', () => undefined); sock.once('data', () => sock.write(reply())); });
      await new Promise<void>(r => srv.listen(0, '127.0.0.1', () => r()));
      try {
        const err = await new LanLink({ key, isLan: local, answer: () => ({}) }).ask('127.0.0.1', (srv.address() as { port: number }).port, { c: 'a' }, 3000).catch(e => e);
        expect(err).toBeInstanceOf(LinkError);
      } finally { srv.close(); }
    }
  });

  it('nothing is listening (peer closed the app): ask() rejects with a LinkError quickly; an address outside the LAN is refused before any connection', async () => {
    const l = new LanLink({ key, isLan: local, answer: () => ({}) });
    expect(await l.ask('127.0.0.1', 1, { c: 'a' }, 2000).catch(e => e)).toBeInstanceOf(LinkError);
    expect(await l.ask('8.8.8.8', 47826, { c: 'a' }).catch(e => e)).toBeInstanceOf(LinkError);
  });

  it('a question whose answer function throws gets the tagged error answer, and the server keeps working', async () => {
    const s = await server({ answer: () => { throw new Error('boom'); } });
    try {
      const a = await new LanLink({ key, isLan: local, answer: () => ({}) }).ask('127.0.0.1', s.port, { c: 'zz' }, 2000);
      expect(a).toEqual({ c: 'zz', error: 'failed' });
    } finally { await s.stop(); }
  });

  it('ten questions at once from legitimate PCs never leave the app stuck: every one resolves or fails within 5 s', async () => {
    const s = await server({ questionMs: 2000 });
    try {
      const asker = new LanLink({ key, isLan: local, answer: () => ({}) });
      const res = await Promise.all(Array.from({ length: 10 }, (_, i) => asker.ask('127.0.0.1', s.port, { c: `t${i}` }, 4000).then(() => 'ok', () => 'fail')));
      expect(res.filter(r => r === 'ok').length).toBeGreaterThanOrEqual(1);
    } finally { await s.stop(); }
  });
});

describe('pairing code and crypto edges (#384)', () => {
  it('a wrong code derives a key that cannot open messages; a code typed with O for 0, spaces and lower case is accepted', async () => {
    const a = newPairingCode(); const b = newPairingCode();
    const ka = await keyFromCode(a); const kb = await keyFromCode(b);
    expect(unseal(kb, seal(ka, { x: 1 }))).toBeUndefined();
    expect(unseal(ka, seal(ka, { x: 1 }))).toEqual({ x: 1 });
    expect(normaliseCode(' k7qm 3xrd-9pwa ')).toBe('K7QM-3XRD-9PWA');
    expect(normaliseCode('K7QM-3XRD-9PW')).toBeNull();
    expect(normaliseCode('K7QM-3XRD-9PWAA')).toBeNull();
    expect(normaliseCode('')).toBeNull();
    expect(normaliseCode('UUUU-UUUU-UUUU')).toBeNull();   // no U in the alphabet
    expect(normaliseCode(undefined as never)).toBeNull();
  });
  it('a flipped bit anywhere in a sealed message makes it unopenable, and short or empty buffers never throw', () => {
    const m = seal(key, { hello: 'world' });
    for (let i = 0; i < m.length; i += 5) { const c = Buffer.from(m); c[i] ^= 1; expect(unseal(key, c)).toBeUndefined(); }
    for (const n of [0, 1, 27, 28]) expect(unseal(key, Buffer.alloc(n))).toBeUndefined();
  });
});

describe('LAN address edge cases (docs/SYNC.md: only private addresses on this PC\'s own networks; never the internet; CLAUDE.md)', () => {
  const lans = [{ address: '192.168.1.10', netmask: '255.255.255.0', broadcast: '192.168.1.255' }];
  it('accepts the shop network and refuses public, other-subnet, IPv6, hostname, empty and out-of-range text', () => {
    expect(isLanPeer('192.168.1.20', lans)).toBe(true);
    expect(isLanPeer('::ffff:192.168.1.20', lans)).toBe(true);
    for (const bad of ['192.168.2.20', '8.8.8.8', '172.32.0.1', '172.15.255.255', '256.1.1.1', '192.168.1', 'localhost', '', 'fe80::1', '192.168.1.20.5', '192.168.1.20 ', '-1.0.0.1', '1e2.0.0.1']) expect(isLanPeer(bad, lans), bad).toBe(false);
    expect(isPrivateIpv4('172.31.255.255')).toBe(true);
    expect(isPrivateIpv4('172.16.0.0')).toBe(true);
  });
});

describe('clock skew and time format (#417)', () => {
  it('clock gaps are reported in words and never throw on junk', () => {
    const now = Date.parse('2026-12-26T10:00:00.000Z');
    expect(clockGap('2026-12-26T10:04:59.000Z', now)).toBeNull();
    expect(clockGap('2026-12-26T10:12:00.000Z', now)).toBe('12 minutes');
    expect(clockGap('2026-12-26T13:00:00.000Z', now)).toBe('3 hours');
    expect(clockGap('2026-12-29T10:00:00.000Z', now)).toBe('3 days');
    for (const junk of [undefined, null, 5, {}, 'yesterday', '9999-99-99T99:99:99.999Z', '2026-12-26']) expect(clockGap(junk, now)).toBeNull();
    expect(isSyncTime('2026-02-30T10:00:00.000Z')).toBe(true);   // format only; the date is not checked
  });
});

describe('tombstones and conflicts at rule level (docs/SYNC.md: newest wins; a later deletion wins; deleted units stay deleted)', () => {
  const held = (rows: [string, string][], tombs: [string, string][]) => ({ rows: new Map(rows), tombs: new Map(tombs) });
  it('an edit made after the deletion brings the record back; an edit before it does not; equal times are the same version', () => {
    expect(idsToFetch([['a', '2026-12-26T10:00:00.001Z']], held([], [['a', '2026-12-26T10:00:00.000Z']]))).toEqual(['a']);
    expect(idsToFetch([['a', '2026-12-26T09:59:59.999Z']], held([], [['a', '2026-12-26T10:00:00.000Z']]))).toEqual([]);
    expect(idsToFetch([['a', '2026-12-26T10:00:00.000Z']], held([], [['a', '2026-12-26T10:00:00.000Z']]))).toEqual([]);
    expect(deletionsToApply([['a', '2026-12-26T10:00:00.000Z']], held([['a', '2026-12-26T10:00:00.000Z']], []))).toEqual([]);
    expect(deletionsToApply([['a', '2026-12-26T10:00:00.001Z']], held([['a', '2026-12-26T10:00:00.000Z']], []))).toHaveLength(1);
  });
});

describe('hostile or damaged exchange content never corrupts local data (docs/SYNC.md Applying)', () => {
  function pcs() {
    const mk = () => { const app = memoryApp(); const repo = new SyncRepository(app.database); return { app, repo, ex: new SyncExchange(repo, LATEST_SCHEMA_VERSION, '0.7.0') }; };
    return { a: mk(), b: mk() };
  }
  const kind = (n: string) => SYNC_KINDS.find(k => k.name === n)!;

  it('answer() copes with null, strings, arrays, numbers, prototype names and 100,000-character fields without throwing, and writes nothing', () => {
    const { a } = pcs();
    acceptedQuote(a.app);
    const before = JSON.stringify(a.repo.digests());
    for (const q of [null, undefined, 'x', 5, [], [1, 2], { op: 'records', kind: '__proto__', ids: [] }, { op: 'records', kind: 'constructor' }, { op: 'records', kind: 'quote', ids: 'abc', schema: LATEST_SCHEMA_VERSION },
      { op: 'records', kind: 'quote', ids: [1, 2], schema: LATEST_SCHEMA_VERSION }, { op: 'records', kind: 'quote', ids: Array(201).fill('a'), schema: LATEST_SCHEMA_VERSION },
      { op: 'join', pc: 'x'.repeat(100000), name: 5, schema: LATEST_SCHEMA_VERSION }, { op: 'logo', have: 'x'.repeat(100000), schema: LATEST_SCHEMA_VERSION }, { c: 'c'.repeat(100000), schema: LATEST_SCHEMA_VERSION, op: 'nope' },
      { op: 'records', kind: 'quote', ids: ["x' OR 1=1 --"], schema: LATEST_SCHEMA_VERSION }]) {
      expect(() => a.ex.answer(q)).not.toThrow();
    }
    expect(JSON.stringify(a.repo.digests())).toBe(before);
  });

  it('records with a wrong type, an SQL-looking column name, a bad id, bad row or a bad time are refused one by one; the good record beside them is still applied; extra columns are ignored', () => {
    const { a, b } = pcs();
    acceptedQuote(a.app);
    const good = a.repo.records(kind('customer'), a.repo.versions(kind('customer')).rows.map(r => r[0]))[0];
    const bad: unknown[] = [null, 5, 'x', [], { id: 5, at: '', row: {} }, { ...good, id: 'x'.repeat(65) }, { ...good, id: 'n1', at: 'now' }, { ...good, id: 'n2', row: { ...good.row, name: { a: 1 } } },
      { ...good, id: 'n3', row: { ...good.row, name: ['x'] } }, { ...good, id: 'n5', row: null }, { ...good, id: 'n6', row: 'x' }];
    const extra = { ...good, id: 'n4', row: { ...good.row, 'name; DROP TABLE customer; --': 'x' } };
    const res = b.repo.apply(kind('customer'), [...bad, good, extra]);
    expect(res.applied, 'the good record and the one with an ignored extra column').toBe(2);
    expect(res.problems.length, 'one plain problem per refused record').toBe(bad.length);
    expect(b.app.customerService.search('').length).toBe(2);
    expect(b.app.database.raw.prepare("SELECT count(*) c FROM sqlite_master WHERE name = 'customer'").get()).toEqual({ c: 1 });
  });

  it('a quote with lines in a wrong shape is refused whole: no half quote, the old version stays', () => {
    const { a, b } = pcs();
    acceptedQuote(a.app);
    const all = (n: string, p: typeof a) => p.repo.records(kind(n), p.repo.versions(kind(n)).rows.map(r => r[0]));
    for (const n of ['customer', 'material', 'product']) b.repo.apply(kind(n), all(n, a));
    const q = all('quote', a)[0];
    for (const lines of [undefined, 'x', [null], [5], [{ productId: 'does-not-exist' }], [{ ...q.lines![0], quantity: { x: 1 } }]]) {
      const r = b.repo.apply(kind('quote'), [{ ...q, lines }]);
      expect(r.applied, JSON.stringify(lines)).toBe(0);
      expect(b.app.quoteService.search('').length, 'no half-written quote').toBe(0);
      expect(b.app.database.raw.prepare('SELECT count(*) c FROM quote_item').get()).toEqual({ c: 0 });
    }
  });

  it('a record dated far in the future wins for ever (known, documented in SYNC.md Limits: owner decision not made) - recorded here so a change is noticed', () => {
    const { a, b } = pcs();
    acceptedQuote(a.app);
    const rec = a.repo.records(kind('customer'), a.repo.versions(kind('customer')).rows.map(r => r[0]))[0];
    b.repo.apply(kind('customer'), [{ ...rec, at: '2999-01-01T00:00:00.000Z', row: { ...rec.row, name: 'Future' } }]);
    expect(b.app.customerService.search('Future').length).toBe(1);
  });
});
