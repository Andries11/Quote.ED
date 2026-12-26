// Sweep (Maeve): docs/SYNC.md #497 "that PC's data is saved in a backup ...; then it KEEPS everything": if the safety copy cannot be made, joining must stop
// BEFORE anything on this PC changes (no group saved, data, numbers and unit lists untouched). Real files (a blocked Backups folder), so this file runs in the
// database-file pool (tests/db-file-tests.json, #311).
import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { acceptedQuote, seedQuote } from './helpers';
import { loopbackNetwork, syncPc, whileWaiting } from './syncTestNetwork';

const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

describe('joining when the safety copy cannot be made (docs/SYNC.md #497)', () => {
  it('SJ1 a blocked Backups folder stops the join with an error; the laptop keeps its customer, its R4,500.00 quote and its number, and is not in any group', async () => {
    const net = loopbackNetwork();
    const a = syncPc(net, 'Shop PC'), b = syncPc(net, 'Laptop');
    stops.push(() => a.sync.stop(), () => b.sync.stop());
    acceptedQuote(a.app);
    const mine = seedQuote(b.app, {}, { name: 'Sipho Dlamini', email: 'sipho@example.com' });
    const number = b.app.quoteService.get(mine.quote.id).quoteNumber;
    writeFileSync(join(b.dir, 'Backups'), 'a file where the folder should be');
    const code = (await a.sync.startGroup()).code!;
    const res = await whileWaiting(b.sync.join(code, true).then(v => v, (e: Error) => e), () => a.sync.syncNow());
    expect(res).toBeInstanceOf(Error);
    expect(b.sync.status().setUp, 'not in a group').toBe(false);
    expect(existsSync(join(b.dir, 'sync.json'))).toBe(false);
    expect(b.app.customerService.search('').map(c => c.name)).toEqual(['Sipho Dlamini']);
    expect(b.app.quoteService.get(mine.quote.id).finalTotal).toBe('4500.00');
    expect(b.app.quoteService.get(mine.quote.id).quoteNumber).toBe(number);
  });
});
