// Ticket #420 (review of v0.7.0, posted on PR #413), service side. Two PCs of a group on this machine (127.0.0.1).
//   S1  a second Join while one runs is refused, so the group hands out one letter only (owner decision #385: the first PC keeps its
//       numbers, the PC that joins gets B)
//   S2  Start while a Join runs is refused; once the Join has ended, Start and Join can run again
//   S3  an error answer repeats the question's tag when the question has one
//   S4  a PC that got the question but could not answer shows "The other PC could not answer..."; a PC that cannot be reached still shows
//       "Could not reach this PC..."
//   S5  records that wait for 3 pulls in a row show "N records are waiting for other records that have not arrived yet."; a clean pull clears it
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ValidationError } from '../src/domain/errors';
import { LanLink } from '../src/infra/LanLink';
import { isLanPeer } from '../src/infra/lanAddresses';
import { keyFromCode } from '../src/infra/SyncCrypto';
import type { SyncNetwork } from '../src/main/SyncService';
import { acceptedQuote } from './helpers';
import { loopbackNetwork, pull, syncPc, whileWaiting } from './syncTestNetwork';

const stops: (() => unknown)[] = [];
beforeEach(() => { vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); });   // no background rounds: only the pulls a test makes
afterEach(async () => { while (stops.length) await stops.pop()!(); vi.useRealTimers(); });

/** What the shop PC's answering side does wrong in a test: hide its customers, or fail every question. */
const fault = { hideCustomers: false, broken: false };

/**
 * A shop PC (with an accepted 10 x R450 quote, group started) and a laptop, on one loopback network; the shop PC answers through `fault`.
 * @returns both PCs and the group code
 */
async function shopAndLaptop() {
  fault.hideCustomers = false; fault.broken = false;
  const net = loopbackNetwork();
  const faulty = (): SyncNetwork => {
    const n = net();
    return { discovery: n.discovery, link: (key, answer) => n.link(key, q => {
      if (fault.broken) throw new Error('disk I/O error');
      const a = answer(q) as Record<string, unknown>;
      return fault.hideCustomers && (q as { op?: string; kind?: string }).kind === 'customer' ? { ...a, rows: [] } : a;
    }) };
  };
  const a = syncPc(faulty, 'Shop PC'), b = syncPc(net, 'Laptop');
  stops.push(() => a.sync.stop(), () => b.sync.stop());
  const { quote } = acceptedQuote(a.app);
  const code = (await a.sync.startGroup()).code!;
  return { a, b, code, quote };
}

/** @param pc a PC @returns the letters of the PCs in its group list */
const letters = (pc: { app: { database: { raw: { prepare: (s: string) => { all: () => unknown[] } } } } }) =>
  (pc.app.database.raw.prepare('SELECT letter FROM sync_pc ORDER BY letter').all() as { letter: string }[]).map(r => r.letter);

/** @param pc a PC @returns the problem shown on its line for the shop PC */
const problemOf = (pc: { sync: { status: () => { peers: { name: string; problem: string | null }[] } } }) => pc.sync.status().peers.find(p => p.name === 'Shop PC')?.problem;

describe('Sync screen fixes (#420)', () => {
  it('S1 a second Join while one runs is refused, and the group hands out one letter', async () => {
    const { a, b, code } = await shopAndLaptop();
    const first = b.sync.join(code, false), second = b.sync.join(code, false);   // the second click
    const [one, two] = await whileWaiting(Promise.allSettled([first, second]), () => a.sync.syncNow());
    expect(one).toEqual({ status: 'fulfilled', value: { outcome: 'joined', backup: null } });
    expect(two.status).toBe('rejected');
    expect((two as PromiseRejectedResult).reason).toBeInstanceOf(ValidationError);
    expect(letters(a), 'the shop PC keeps its numbers (no letter); the laptop gets B').toEqual(['', 'B']);
  });

  it('S2 Start while a Join runs is refused; afterwards both can run again', async () => {
    const { a, b, code } = await shopAndLaptop();
    const joining = b.sync.join(code, false);
    await expect(b.sync.startGroup()).rejects.toBeInstanceOf(ValidationError);
    expect(await whileWaiting(joining, () => a.sync.syncNow())).toEqual({ outcome: 'joined', backup: null });
    expect(b.sync.status().code, 'still the group it joined').toBe(code);
    await b.sync.leave();
    expect((await b.sync.startGroup()).setUp).toBe(true);
  });

  it('S3 an error answer repeats the question\'s tag when it has one', async () => {
    const key = await keyFromCode('K7QM-3XRD-9PWA'), isLan = (x: string) => isLanPeer(x, []);
    const server = new LanLink({ key, isLan, answer: () => { throw new Error('disk I/O error'); } });
    const port = await server.start();
    stops.push(() => server.stop());
    const asker = new LanLink({ key, isLan, answer: () => ({}) });
    expect(await asker.ask('127.0.0.1', port, { c: 'a1b2c3', op: 'summary' })).toEqual({ c: 'a1b2c3', error: 'failed' });
    expect(await asker.ask('127.0.0.1', port, { op: 'summary' })).toEqual({ error: 'failed' });
  });

  it('S4 a PC that could not answer is told apart from one that cannot be reached', async () => {
    const { a, b, code } = await shopAndLaptop();
    await whileWaiting(b.sync.join(code, false), () => a.sync.syncNow());
    await pull(a, b);
    expect(problemOf(b)).toBeNull();
    fault.broken = true;
    await pull(a, b);
    expect(problemOf(b)).toBe('The other PC could not answer. Restart Quote.ED on it, and if it keeps happening, save the diagnostics file there.');
    await a.sync.stop();
    await b.sync.syncNow();
    expect(problemOf(b)).toBe('Could not reach this PC. Check that Quote.ED is open on it and that Windows Firewall allows Quote.ED on private networks.');
  });

  it('S5 records that wait for 3 pulls in a row are shown; a clean pull clears it', async () => {
    const { a, b, code, quote } = await shopAndLaptop();
    await whileWaiting(b.sync.join(code, false), () => a.sync.syncNow());
    fault.hideCustomers = true;                           // the quote points at a customer that never arrives: it waits
    await pull(a, b); expect(problemOf(b), 'pull 1').toBeNull();
    await pull(a, b); expect(problemOf(b), 'pull 2').toBeNull();
    await pull(a, b); expect(problemOf(b), 'pull 3').toBe('1 record is waiting for other records that have not arrived yet.');
    a.app.invoiceService.convertFromQuote(quote.id);      // its invoice points at the quote that waits: 2 records now
    await pull(a, b); expect(problemOf(b), 'pull 4').toBe('2 records are waiting for other records that have not arrived yet.');
    fault.hideCustomers = false;
    await pull(a, b); expect(problemOf(b), 'clean pull').toBeNull();
    expect(b.app.quoteService.search('').find(q => q.quoteNumber === quote.quoteNumber)?.finalTotal, '10 x R450').toBe('4500.00');
  });
});
