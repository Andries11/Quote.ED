// Ticket #417 (review of release v0.7.0): "newest edit wins" (#380) compares each record's time as text, as the other PC sent it. A PC whose
// clock is ahead silently wins every conflict, one that is behind loses them, and times from other PCs were checked only for length.
//   C1  the ticket's case: B's clock is a day fast. Its edit of a customer's phone is stamped a day ahead and still wins on both PCs over A's
//       later correction (the rule itself is unchanged: refusing future-stamped records is an owner decision); each PC's pull finds the
//       clocks about 24 hours apart (a day = 1440 minutes = 24 hours)
//   C2  the Sync screen shows it on that PC's line: "The clocks of this PC and Laptop differ by about 24 hours. Set the right time in Windows:
//       Settings > Time & language > Date & time > Set time automatically." The pull still runs; a later pull that ends without other
//       problems keeps the message; it goes once the clocks agree
//   C3  clocks at most 5 minutes apart show nothing; a bigger gap is told in minutes, from 2 hours in hours and from 2 days in days
//   C4  a received time must have the one format sync uses (YYYY-MM-DDTHH:MM:SS.sssZ, or '' for "older than anything"): a record with any
//       other time is not copied, changes nothing and is listed in plain words
//   C5  a deletion with any other time is ignored; with a proper time it is still applied
//   C6  '' stays accepted: the group's list of PCs and their letters travels with the time '', and must still reach a PC that joined (#385)
import { afterEach, describe, expect, it } from 'vitest';
import { clockGap, isSyncTime } from '../src/domain/SyncRules';
import type { Beacon } from '../src/infra/LanDiscovery';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import type { SyncNetwork } from '../src/main/SyncService';
import { SyncRepository, SYNC_KINDS } from '../src/repositories/SyncRepository';
import { SyncExchange } from '../src/services/SyncExchange';
import { acceptedQuote, customerInput, memoryApp } from './helpers';
import { syncPc } from './syncTestNetwork';

const DAY = 24 * 60 * 60 * 1000;
const CLOCK_TEXT = 'The clocks of this PC and Laptop differ by about 24 hours. Set the right time in Windows: Settings > Time & language > Date & time > Set time automatically.';
const BAD_TIME = 'was not copied: its time of last change is not a valid date and time.';
const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

/** One PC whose clock is `off.ms` ahead: its app, its sync data and its side of the exchange. */
function pc(off = { ms: 0 }) {
  const app = memoryApp();
  const repo = new SyncRepository(app.database);
  return { app, repo, ex: new SyncExchange(repo, LATEST_SCHEMA_VERSION, '0.7.0', () => Date.now() + off.ms) };
}
type Pc = ReturnType<typeof pc>;
/** Asks `to` as over the wire: only JSON travels. */
const via = (to: Pc) => async (q: object) => JSON.parse(JSON.stringify(to.ex.answer(q)));
const kind = (name: string) => SYNC_KINDS.find(k => k.name === name)!;
/** Writes a stored time directly, as a wrong clock or a damaged database would have written it. */
const setTime = (p: Pc, table: string, id: number, at: string) => p.app.database.raw.prepare(`UPDATE ${table} SET syncUpdatedAt = ? WHERE id = ?`).run(at, id);

/** A network with one other PC on it, "Laptop": heard as soon as this PC listens, and answering through `other` as over the wire. */
function withLaptop(other: SyncExchange): () => SyncNetwork {
  const beacon: Beacon = { pc: 'b'.repeat(16), name: 'Laptop', port: 1, schema: LATEST_SCHEMA_VERSION, app: '0.7.0' };
  return () => ({
    discovery: (_key, onBeacon) => ({ start: async () => { onBeacon(beacon, '192.168.1.20'); return 0; }, announce: () => undefined, stop: async () => undefined }),
    link: () => ({ start: async () => 0, ask: async (_address, _port, q) => JSON.parse(JSON.stringify(other.answer(q))), stop: async () => undefined }),
  });
}

describe('wrong clocks and malformed times in sync (#417)', () => {
  it('C1 a PC whose clock is a day fast still wins over a later correction, and both pulls find the clocks about 24 hours apart', async () => {
    const a = pc(), b = pc({ ms: DAY });
    const customer = a.app.customerService.create(customerInput());
    b.repo.prepareForJoin();
    await b.ex.pullFrom(via(a));
    const onB = b.app.customerService.search('Thandi')[0];
    b.app.customerService.update(onB.id, { ...onB, phone: '082 555 0002' });
    setTime(b, 'customer', onB.id, new Date(Date.now() + DAY).toISOString());   // B's clock is a day fast, so B stamps its edit a day ahead
    a.app.customerService.update(customer.id, { ...customer, phone: '082 555 0001' });   // later, the number is corrected on A
    const pulledByA = await a.ex.pullFrom(via(b)), pulledByB = await b.ex.pullFrom(via(a));
    expect(a.app.customerService.get(customer.id).phone, 'newest by each PC\'s own clock still wins (#380); refusing future times is the owner\'s decision').toBe('082 555 0002');
    expect(b.app.customerService.get(onB.id).phone).toBe('082 555 0002');
    expect([pulledByA.clockGap, pulledByB.clockGap], 'a day = 1440 minutes = 24 hours').toEqual(['24 hours', '24 hours']);
  });

  it('C2 the Sync screen names the PC and how to set the time; the pull still runs, a later pull keeps the message, and it goes once the clocks agree', async () => {
    const off = { ms: DAY };
    const laptop = pc(off);
    laptop.app.customerService.create(customerInput({ name: 'Sipho Dlamini', email: 'sipho@example.com' }));
    const shop = syncPc(withLaptop(laptop.ex), 'Shop PC');
    stops.push(() => shop.sync.stop());
    await shop.sync.startGroup();
    await shop.sync.syncNow();
    const line = () => shop.sync.status().peers.find(p => p.name === 'Laptop');
    expect(line()?.problem).toBe(CLOCK_TEXT);
    expect(shop.app.customerService.search('Sipho').map(c => c.name), 'the pull still ran').toEqual(['Sipho Dlamini']);
    await shop.sync.syncNow();
    expect(line()?.problem, 'a pull that ends without other problems keeps the message').toBe(CLOCK_TEXT);
    off.ms = 0;   // the Laptop's clock is set right
    await shop.sync.syncNow();
    expect(line()?.problem).toBeNull();
  });

  it('C3 clocks up to 5 minutes apart show nothing; a bigger gap is told in minutes, then in hours from 2 hours, then in days from 2 days', () => {
    const mine = Date.parse('2026-12-19T08:00:00.000Z');
    const gap = (theirs: unknown) => clockGap(theirs, mine);
    expect(gap('2026-12-19T08:04:59.000Z'), '4 min 59 s').toBeNull();
    expect(gap('2026-12-19T07:55:00.000Z'), 'exactly 5 minutes is not more than 5').toBeNull();
    expect(gap('2026-12-19T08:12:00.000Z')).toBe('12 minutes');
    expect(gap('2026-12-19T07:48:00.000Z'), 'behind counts as much as ahead').toBe('12 minutes');
    expect(gap('2026-12-19T09:59:00.000Z')).toBe('119 minutes');
    expect(gap('2026-12-19T10:00:00.000Z'), '120 minutes').toBe('2 hours');
    expect(gap('2026-12-20T08:00:00.000Z'), 'a day ahead').toBe('24 hours');
    expect(gap('2026-12-21T08:00:00.000Z'), '48 hours').toBe('2 days');
    expect(gap('2026-12-16T08:00:00.000Z'), '72 hours behind').toBe('3 days');
    for (const none of [undefined, null, '', 'soon', 1766131200000]) expect(gap(none), `${none} is no time`).toBeNull();
  });

  it('C4 only sync\'s one time format is accepted; a record with another time is not copied, changes nothing and is listed in plain words', async () => {
    for (const t of ['2026-12-19T08:00:00.000Z', '1970-01-01T00:00:00.000Z', '']) expect(isSyncTime(t), t).toBe(true);
    for (const t of ['9999', 'zzz', '2026-12-19 08:00:00', '2026-12-19T08:00:00Z', '2026-12-19T10:00:00.000+02:00', '2026-12-19T08:00:00.000Z ', 20261219, null]) expect(isSyncTime(t), String(t)).toBe(false);
    const a = pc(), b = pc();
    const { customer, quote } = acceptedQuote(a.app);
    b.repo.prepareForJoin();
    await b.ex.pullFrom(via(a));
    a.app.customerService.update(customer.id, { ...customer, phone: '082 555 0001' });
    setTime(a, 'customer', customer.id, '9999');   // damaged: as text, '9999' sorts after every real time, so it would win every conflict
    expect((await b.ex.pullFrom(via(a))).problems).toEqual([`A customer ${BAD_TIME}`]);
    expect(b.app.customerService.search('Thandi')[0].phone, 'unchanged').toBe('082 555 0100');
    const [sent] = a.repo.records(kind('quote'), a.repo.versions(kind('quote')).rows.map(r => r[0]));
    expect(b.repo.apply(kind('quote'), [{ ...sent, at: '2026-12-19 08:00:00' }])).toEqual({ applied: 0, waiting: 0, problems: [`Quote ${quote.quoteNumber} ${BAD_TIME}`] });
  });

  it('C5 a deletion with another time is ignored; with a proper time it is applied', async () => {
    const a = pc(), b = pc();
    const hours = a.app.productionUnitService.add('Hours');
    b.repo.prepareForJoin();
    await b.ex.pullFrom(via(a));
    const onB = () => b.app.productionUnitService.list().map(u => u.name);
    expect(onB()).toContain('Hours');
    const { syncId } = a.app.database.raw.prepare('SELECT syncId FROM production_unit WHERE id = ?').get(hours.id) as { syncId: string };
    a.app.productionUnitService.remove(hours.id);
    const deletedAt = (at: string) => a.app.database.raw.prepare("UPDATE sync_tombstone SET deletedAt = ? WHERE tableName = 'production_unit' AND syncId = ?").run(at, syncId);
    deletedAt('zzz');   // damaged: as text, 'zzz' sorts after every real time
    expect((await b.ex.pullFrom(via(a))).problems, 'ignored, not listed').toEqual([]);
    expect(onB()).toContain('Hours');
    deletedAt(new Date().toISOString());
    await b.ex.pullFrom(via(a));
    expect(onB()).not.toContain('Hours');
  });

  it('C6 \'\' stays accepted: the group\'s list of PCs, whose times are \'\', reaches a PC that joined (#385)', async () => {
    const a = pc(), b = pc();
    a.repo.register('a'.repeat(16), '', 'Shop PC');
    expect(a.repo.letterFor('b'.repeat(16), 'Laptop')).toBe('B');
    const listed = (p: Pc) => p.repo.versions(kind('sync_pc')).rows;
    expect(listed(a).map(r => r[1]), 'the list of PCs is written with the time \'\' (older than anything)').toEqual(['', '']);
    b.repo.prepareForJoin();
    expect((await b.ex.pullFrom(via(a))).problems).toEqual([]);
    expect(listed(b).map(r => r[0]).sort(), 'so the PC that joined knows which letters are taken').toEqual(['a'.repeat(16), 'b'.repeat(16)]);
  });
});
