// Ticket #385, owner decision in the chat (19 Dec 2026): a letter per PC. The first PC keeps QT-000124 as now; each PC that joins gets its
// own letter: QT-B000001, INV-B000001. Two PCs must never hand out the same number, also while one is away from the shop.
//   P1  a PC that never joined a group numbers QT-000001 and INV-000001, as before
//   P2  the first PC keeps its series; a PC that joins gets B: its first quote is QT-B000001 and its first invoice INV-B000001
//   P3  a third PC gets C while B is away (the list of the group's PCs and their letters travels with the data)
//   P4  a letter a number in the data already uses is skipped: with B listed and an old QT-C000004, the next PC gets D
//   P5  a number already in the data is never handed out again: counter at 5 and QT-000007 back from another PC, so the next is QT-000008
//   P6  a PC that leaves the group keeps its letter: its next quote is QT-B000002
import { afterEach, describe, expect, it } from 'vitest';
import { SyncRepository } from '../src/repositories/SyncRepository';
import { acceptedQuote, memoryApp, seedQuote } from './helpers';
import { loopbackNetwork, syncPc, whileWaiting } from './syncTestNetwork';

const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

/** A shop PC A with one accepted quote and a started group, and a way to join further PCs to it. */
async function group() {
  const net = loopbackNetwork();
  const a = syncPc(net, 'Shop PC');
  stops.push(() => a.sync.stop());
  acceptedQuote(a.app);
  const code = (await a.sync.startGroup()).code!;
  const join = async (name: string, via = a) => {
    const pc = syncPc(net, name);
    stops.push(() => pc.sync.stop());
    expect((await whileWaiting(pc.sync.join(code, false), () => via.sync.syncNow())).outcome).toBe('joined');
    await via.sync.syncNow(); await pc.sync.syncNow();
    return pc;
  };
  return { a, join };
}

describe('a letter per PC in quote and invoice numbers (#385)', () => {
  it('P1 a PC on its own numbers as before', () => {
    const app = memoryApp();
    const { quote } = acceptedQuote(app);
    expect(quote.quoteNumber).toBe('QT-000001');
    expect(app.invoiceService.convertFromQuote(quote.id).invoiceNumber).toBe('INV-000001');
  });

  it('P2 the first PC keeps its series; the PC that joins numbers QT-B000001 and INV-B000001', async () => {
    const { a, join } = await group();
    const b = await join('Laptop');
    expect(b.sync.status().letter).toBe('B');
    expect(a.sync.status().letter).toBe('');
    const onB = seedQuote(b.app, {}, { name: 'Sipho Dlamini', email: 'sipho@example.com' }).quote;
    expect(onB.quoteNumber).toBe('QT-B000001');
    b.app.quoteService.issue(onB.id); b.app.quoteService.changeStatus(onB.id, 'ACCEPTED');
    expect(b.app.invoiceService.convertFromQuote(onB.id).invoiceNumber).toBe('INV-B000001');
    expect(seedQuote(a.app, {}, { name: 'Lerato Mokoena', email: 'lerato@example.com' }).quote.quoteNumber).toBe('QT-000002');
  });

  it('P3 a third PC gets C while B is away', async () => {
    const { join } = await group();
    const b = await join('Laptop');
    await b.sync.stop();
    const c = await join('Office PC');
    expect(c.sync.status().letter).toBe('C');
  });

  it('P4 a letter used by a number in the data is skipped', () => {
    const app = memoryApp();
    const repo = new SyncRepository(app.database);
    const { quote } = seedQuote(app);
    app.database.raw.prepare("UPDATE quote SET quoteNumber = 'QT-C000004' WHERE id = ?").run(quote.id);
    repo.register('aaaaaaaaaaaaaaaa', '', 'Shop PC');
    expect(repo.letterFor('bbbbbbbbbbbbbbbb', 'Laptop')).toBe('B');
    expect(repo.letterFor('dddddddddddddddd', 'Office PC')).toBe('D');
    expect(repo.letterFor('bbbbbbbbbbbbbbbb', 'Laptop'), 'asking again gives the same letter').toBe('B');
  });

  it('P5 a number already in the data is never handed out again', () => {
    const app = memoryApp();
    for (let i = 0; i < 5; i++) seedQuote(app, {}, { name: `Client ${i}`, email: `c${i}@example.com` });
    const { quote } = seedQuote(app, {}, { name: 'Client 6', email: 'c6@example.com' });
    expect(quote.quoteNumber).toBe('QT-000006');
    app.database.raw.prepare("UPDATE quote SET quoteNumber = 'QT-000007' WHERE id = ?").run(quote.id);   // as if QT-000007 came back from another PC
    app.database.raw.prepare("UPDATE sequence SET value = 5 WHERE name = 'quote'").run();               // and this PC's counter is behind
    expect(seedQuote(app, {}, { name: 'Client 8', email: 'c8@example.com' }).quote.quoteNumber).toBe('QT-000008');
  });

  it('P6 leaving keeps the letter', async () => {
    const { join } = await group();
    const b = await join('Laptop');
    expect(seedQuote(b.app, {}, { name: 'Sipho Dlamini', email: 'sipho@example.com' }).quote.quoteNumber).toBe('QT-B000001');
    await b.sync.leave();
    expect(b.sync.status()).toMatchObject({ setUp: false, letter: 'B' });
    expect(seedQuote(b.app, {}, { name: 'Ayanda Zulu', email: 'ayanda@example.com' }).quote.quoteNumber).toBe('QT-B000002');
  });
});
