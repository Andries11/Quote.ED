// Ticket #497, owner decision of 26 Dec 2026 (Andries): joining a sync group is additive. A PC that joins with data of its own keeps it and
// shares it; nothing is wiped. A backup is still saved first. Real backup files, so this file runs in the database-file pool (#311).
//   M1  after joining and two sync rounds, both PCs hold both PCs' customers (even two customers with the same name) and quotes
//   M2  two different quotes with the same number: the older document keeps it, the other becomes <number>-2, on both PCs, and no line is lost
//   M3  the same when the older document is the one that arrives (the joiner's)
//   M4  two different invoices with the same number are both kept, the second as <number>-2
//   M6  both PCs end with the same unit lists, each name once, although both had the default lists
//   M5  nothing is listed as a problem on the Sync screen of either PC, and a further round changes nothing
import { afterEach, describe, expect, it } from 'vitest';
import { acceptedQuote } from './helpers';
import { loopbackNetwork, pull, syncPc, whileWaiting } from './syncTestNetwork';

const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

type Pc = ReturnType<typeof syncPc>;
/** The numbers of a PC's quotes with their totals, sorted. */
const quotes = (p: Pc) => p.app.quoteService.search('').map(q => `${q.quoteNumber}=${q.finalTotal}`).sort();
/** The numbers of a PC's invoices, sorted. */
const invoices = (p: Pc) => p.app.invoiceService.search('').map(i => i.invoiceNumber).sort();
/** The customer names of a PC, sorted. */
const names = (p: Pc) => p.app.customerService.search('').map(c => c.name).sort();

/**
 * A shop PC with a started group and a laptop that joins it after both made their own data, then two sync rounds each way.
 * @param shop the shop PC's own data: what its quote is dated, and its customer's name
 * @param laptop the laptop's own data, the same
 * @returns both PCs
 */
async function joined(shop: { date: string; name: string }, laptop: { date: string; name: string }) {
  const net = loopbackNetwork();
  const a = syncPc(net, 'Shop PC'), b = syncPc(net, 'Laptop');
  stops.push(() => a.sync.stop(), () => b.sync.stop());
  acceptedQuote(a.app, { quoteDate: shop.date }, { name: shop.name, email: 'a@example.com' });
  acceptedQuote(b.app, { quoteDate: laptop.date }, { name: laptop.name, email: 'b@example.com' });
  const code = (await a.sync.startGroup()).code!;
  const answer = await whileWaiting(b.sync.join(code, true), () => a.sync.syncNow());
  if (answer.outcome !== 'joined') throw new Error(`expected joined, got ${answer.outcome}`);
  for (let i = 0; i < 2; i++) { await pull(a, b); await pull(b, a); }
  return { a, b, backup: answer.backup };
}

describe('joining keeps the PC\'s own data (#497)', () => {
  it('M1 both PCs end with both PCs\' customers and quotes, same-named customers included; the backup is still saved', async () => {
    const { a, b, backup } = await joined({ date: '2026-02-01', name: 'Thandi Nkosi' }, { date: '2026-03-01', name: 'Thandi Nkosi' });
    expect(backup).not.toBeNull();
    expect(names(a)).toEqual(['Thandi Nkosi', 'Thandi Nkosi']);   // not matched by name: two customers, so nobody's data is merged away
    expect(names(b)).toEqual(['Thandi Nkosi', 'Thandi Nkosi']);
    expect(a.app.quoteService.search('')).toHaveLength(2);
    expect(b.app.quoteService.search('')).toHaveLength(2);
  });

  it('M2 same quote number: the older document keeps it, the laptop\'s becomes QT-000001-2, on both PCs', async () => {
    const { a, b } = await joined({ date: '2026-02-01', name: 'Thandi Nkosi' }, { date: '2026-03-01', name: 'Sipho Dlamini' });
    const want = ['QT-000001-2=4500.00', 'QT-000001=4500.00'].sort();   // 10 x R450 = R4,500 on both
    expect(quotes(a)).toEqual(want);
    expect(quotes(b)).toEqual(want);
    const older = a.app.quoteService.search('').find(q => q.quoteNumber === 'QT-000001')!;
    expect(older.quoteDate).toBe('2026-02-01');
  });

  it('M3 the same when the older document is the one that arrives (the laptop\'s)', async () => {
    const { a, b } = await joined({ date: '2026-03-01', name: 'Thandi Nkosi' }, { date: '2026-02-01', name: 'Sipho Dlamini' });
    const want = ['QT-000001-2=4500.00', 'QT-000001=4500.00'].sort();
    expect(quotes(a)).toEqual(want);
    expect(quotes(b)).toEqual(want);
    for (const pc of [a, b]) expect(pc.app.quoteService.search('').find(q => q.quoteNumber === 'QT-000001')!.quoteDate).toBe('2026-02-01');
  });

  it('M4 two different invoices numbered INV-000001 are both kept', async () => {
    const net = loopbackNetwork();
    const a = syncPc(net, 'Shop PC'), b = syncPc(net, 'Laptop');
    stops.push(() => a.sync.stop(), () => b.sync.stop());
    const qa = acceptedQuote(a.app, { quoteDate: '2026-02-01' }, { name: 'Thandi Nkosi' });
    const qb = acceptedQuote(b.app, { quoteDate: '2026-03-01' }, { name: 'Sipho Dlamini' });
    a.app.invoiceService.convertFromQuote(qa.quote.id);
    b.app.invoiceService.convertFromQuote(qb.quote.id);
    const code = (await a.sync.startGroup()).code!;
    await whileWaiting(b.sync.join(code, true), () => a.sync.syncNow());
    for (let i = 0; i < 3; i++) { await pull(a, b); await pull(b, a); }
    expect(invoices(a)).toEqual(['INV-000001', 'INV-000001-2']);
    expect(invoices(b)).toEqual(['INV-000001', 'INV-000001-2']);
  });

  it('M5 no problems are listed, and another round changes nothing', async () => {
    const { a, b } = await joined({ date: '2026-02-01', name: 'Thandi Nkosi' }, { date: '2026-03-01', name: 'Sipho Dlamini' });
    expect(a.sync.status().problems).toEqual([]);
    expect(b.sync.status().problems).toEqual([]);
    const before = quotes(a);
    await pull(a, b); await pull(b, a);
    expect(quotes(a)).toEqual(before);
    expect(quotes(b)).toEqual(before);
  });

  it('M6 the unit lists both PCs started with end the same on both, each name once', async () => {
    const { a, b } = await joined({ date: '2026-02-01', name: 'Thandi Nkosi' }, { date: '2026-03-01', name: 'Sipho Dlamini' });
    for (const pc of [a, b]) {
      await pull(a, b); await pull(b, a);
      expect(pc.app.productionUnitService.list().map(u => u.name).sort()).toEqual(a.app.productionUnitService.list().map(u => u.name).sort());
      expect(pc.app.materialUnitService.list().map(u => u.name).sort()).toEqual(a.app.materialUnitService.list().map(u => u.name).sort());
    }
    const prod = a.app.productionUnitService.list().map(u => u.name);
    expect(new Set(prod).size).toBe(prod.length);
    expect(b.app.productionUnitService.list().map(u => u.name).sort()).toEqual([...prod].sort());
  });
});
