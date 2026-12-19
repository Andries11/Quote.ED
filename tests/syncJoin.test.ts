// Ticket #383 with the owner decision on #380 (19 Dec 2026): when a PC that already has its own data joins a group, that data is first
// saved in a backup and then replaced by the group's data. The person is asked before anything changes. Real backup files, so this file
// runs in the database-file pool (tests/db-file-tests.json, #311).
//   J1  a PC with its own customer and quote is asked first, with both PCs' counts; nothing changes and it does not join yet
//   J2  after "yes": a backup holding its old data is in its Backups folder, and after one sync its data is the group's
//   J3  switching sync off keeps the group; leaving forgets the code but keeps the data
import Sqlite from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { acceptedQuote, seedQuote } from './helpers';
import { loopbackNetwork, syncPc } from './syncTestNetwork';

const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

/** Runs `step` every 100 ms until `p` settles (a group member announcing itself while another PC joins). */
async function whileWaiting<T>(p: Promise<T>, step: () => Promise<void>): Promise<T> {
  let done = false;
  void p.finally(() => { done = true; }).catch(() => undefined);
  while (!done) { await step(); await new Promise(r => setTimeout(r, 100)); }
  return p;
}

/** A shop PC with a group started and an accepted quote for Thandi Nkosi, and a laptop with its own customer Sipho Dlamini and a draft. */
async function twoPcs() {
  const net = loopbackNetwork();
  const a = syncPc(net, 'Shop PC'), b = syncPc(net, 'Laptop');
  stops.push(() => a.sync.stop(), () => b.sync.stop());
  acceptedQuote(a.app);
  seedQuote(b.app, {}, { name: 'Sipho Dlamini', email: 'sipho@example.com' });
  const code = (await a.sync.startGroup()).code!;
  return { a, b, code };
}

describe('joining with data of its own (#383, owner decision #380)', () => {
  it('J1 asks first and changes nothing', async () => {
    const { a, b, code } = await twoPcs();
    const answer = await whileWaiting(b.sync.join(code, false), () => a.sync.syncNow());
    expect(answer).toEqual({ outcome: 'confirm', peer: 'Shop PC',
      here: { customers: 1, products: 1, materials: 0, quotes: 1, invoices: 0 },
      there: { customers: 1, products: 1, materials: 0, quotes: 1, invoices: 0 } });
    expect(b.sync.status().setUp).toBe(false);
    expect(b.app.customerService.search('').map(c => c.name)).toEqual(['Sipho Dlamini']);
  });

  it('J2 after yes: the old data is in a backup, and the group\'s data replaces it', async () => {
    const { a, b, code } = await twoPcs();
    const answer = await whileWaiting(b.sync.join(code, true), () => a.sync.syncNow());
    if (answer.outcome !== 'joined') throw new Error(`expected joined, got ${answer.outcome}`);
    expect(answer.backup).not.toBeNull();
    expect(dirname(answer.backup!)).toBe(join(b.dir, 'Backups'));
    expect(answer.backup!).toMatch(/QuoteED-backup-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-before-sync\.sqlite$/);
    expect(existsSync(answer.backup!)).toBe(true);
    const saved = new Sqlite(answer.backup!, { readonly: true });
    expect(saved.prepare('SELECT name FROM customer').all()).toEqual([{ name: 'Sipho Dlamini' }]);
    saved.close();
    await a.sync.syncNow();
    await b.sync.syncNow();
    expect(b.app.customerService.search('').map(c => c.name)).toEqual(['Thandi Nkosi']);
    expect(b.sync.status()).toMatchObject({ setUp: true, on: true, code });
  });

  it('J3 off keeps the group; leaving forgets the code and keeps the data', async () => {
    const { a } = await twoPcs();
    expect((await a.sync.setOn(false))).toMatchObject({ setUp: true, on: false });
    expect((await a.sync.setOn(true))).toMatchObject({ setUp: true, on: true });
    expect((await a.sync.leave())).toMatchObject({ setUp: false, on: false, code: null });
    expect(a.app.customerService.search('').map(c => c.name)).toEqual(['Thandi Nkosi']);
  });
});
