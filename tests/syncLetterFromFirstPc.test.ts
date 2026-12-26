// Ticket #416 with the owner decision in the chat (19 Dec 2026): only the first PC hands out letters. Number letters (owner decision #385: the
// first PC keeps QT-000124, each PC that joins gets its own letter, QT-B000001) come ONLY from the PC where sync was started. That PC must be
// on when a new PC joins, so two PCs can never get the same letter.
// The ticket's scenario: A starts the group; B joins through A and gets B; before A and B sync again, X joins and Y joins.
//   F1  B refuses the join question and lists no one, so Y cannot get a letter from B; A gives X and Y two different letters, C and D
//       (before this fix B handed out C a second time: letters go B, C, D... and B did not know that A had given C to X)
//   F2  over the network, X and Y join at the same time while A and B are both on: X and Y get C and D, in whichever order A answers them
//   F3  a join while A is off and only B is on ends as "starter-away" and changes nothing on the joining PC: no group, no letter, its own
//       data kept, no backup made
//   F4  B, a PC that joined, refuses the join question over the network too
//   F5  a sync.json saved before this fix (no flag) is still read; the PC in it with no letter is the one that started the group
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { keyFromCode } from '../src/infra/SyncCrypto';
import { LATEST_SCHEMA_VERSION } from '../src/infra/migrations';
import { SyncSettings } from '../src/main/SyncSettings';
import { SyncRepository, SYNC_KINDS } from '../src/repositories/SyncRepository';
import { SyncExchange } from '../src/services/SyncExchange';
import { memoryApp, seedQuote, tempDir } from './helpers';
import { loopbackNetwork, pull, syncPc, until, whileWaiting } from './syncTestNetwork';

const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

/**
 * One PC without a network: its data and its side of the exchange.
 * @param starter true for the PC where sync was started
 * @returns the PC
 */
function pc(starter = false) {
  const repo = new SyncRepository(memoryApp().database);
  return { repo, ex: new SyncExchange(repo, LATEST_SCHEMA_VERSION, '0.7.0', Date.now, () => starter) };
}
type Pc = ReturnType<typeof pc>;
/** Asks `to` as over the wire: only JSON travels. */
const via = (to: Pc) => async (q: object) => JSON.parse(JSON.stringify(to.ex.answer(q)));
/** The ids of the PCs a PC lists in the group (sync_pc), sorted. */
const listed = (p: Pc) => p.repo.versions(SYNC_KINDS.find(k => k.name === 'sync_pc')!).rows.map(r => r[0]).sort();

/** PC A starts a group; empty PC B joins through A (letter B) and copies A's data once, as in the ticket. Both stay on. */
async function groupOfTwo() {
  const net = loopbackNetwork();
  const a = syncPc(net, 'Shop PC'), b = syncPc(net, 'Laptop');
  stops.push(() => a.sync.stop(), () => b.sync.stop());
  const code = (await a.sync.startGroup()).code!;
  expect((await whileWaiting(b.sync.join(code, false), () => a.sync.syncNow())).outcome).toBe('joined');
  expect(b.sync.letter()).toBe('B');
  await pull(a, b);
  return { net, a, b, code };
}

describe('only the PC where sync was started hands out number letters (#416, owner decision 19 Dec 2026)', () => {
  it('F1 B refuses the join question, so Y cannot get a letter from B; A gives X and Y C and D', async () => {
    const a = pc(true);
    a.repo.register('aaaaaaaaaaaaaaaa', '', 'Shop PC');                                   // A started the group: no letter (QT-000124)
    const b = pc();
    b.repo.prepareForJoin();
    expect(await b.ex.letterFrom(via(a), 'bbbbbbbbbbbbbbbb', 'Laptop')).toBe('B');
    await b.ex.pullFrom(via(a));                                                          // B now lists A and B
    const x = pc(), y = pc();
    expect(await x.ex.letterFrom(via(a), 'cccccccccccccccc', 'Office PC')).toBe('C');     // B has not synced since
    const asked = b.ex.answer({ op: 'join', pc: 'dddddddddddddddd', name: 'Workshop PC', c: 'tag-1', schema: LATEST_SCHEMA_VERSION });
    expect(asked, 'B answers the join question with an error, never a letter').toEqual({ c: 'tag-1', error: expect.any(String) });
    await expect(y.ex.letterFrom(via(b), 'dddddddddddddddd', 'Workshop PC')).rejects.toThrow();
    expect(listed(b), 'B lists no one new').toEqual(['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb']);
    expect(await y.ex.letterFrom(via(a), 'dddddddddddddddd', 'Workshop PC')).toBe('D');
    expect(listed(a)).toEqual(['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'cccccccccccccccc', 'dddddddddddddddd']);
  });

  it('F2 X and Y join at the same time while A and B are both on: they get C and D', async () => {
    const { net, a, b, code } = await groupOfTwo();
    const x = syncPc(net, 'Office PC'), y = syncPc(net, 'Workshop PC');
    stops.push(() => x.sync.stop(), () => y.sync.stop());
    const answers = await whileWaiting(Promise.all([x.sync.join(code, false), y.sync.join(code, false)]), async () => { await b.sync.syncNow(); await a.sync.syncNow(); });
    expect(answers.map(r => r.outcome)).toEqual(['joined', 'joined']);
    expect([x.sync.letter(), y.sync.letter()].sort()).toEqual(['C', 'D']);
  });

  it('F3 a join while A is off and only B is on ends as starter-away and changes nothing on the joining PC', async () => {
    const { net, a, b, code } = await groupOfTwo();
    await a.sync.stop();                                                                  // A is switched off
    const y = syncPc(net, 'Workshop PC');
    stops.push(() => y.sync.stop());
    seedQuote(y.app, {}, { name: 'Sipho Dlamini', email: 'sipho@example.com' });
    const answer = await whileWaiting(y.sync.join(code, true), () => b.sync.syncNow());   // true: as if the person had agreed to replace its data
    expect(answer).toEqual({ outcome: 'starter-away' });
    expect(y.sync.status()).toMatchObject({ setUp: false, on: false, letter: '' });
    expect(y.app.customerService.search('').map(c => c.name)).toEqual(['Sipho Dlamini']);
    expect(existsSync(join(y.dir, 'Backups')), 'no backup was made').toBe(false);
  });

  it('F4 B, which joined, refuses the join question over the network', async () => {
    const { net, b, code } = await groupOfTwo();
    const key = await keyFromCode(code), visitor = net();
    let port = 0;
    const listen = visitor.discovery(key, beacon => { if (beacon.name === 'Laptop') port = beacon.port; });
    await listen.start();
    stops.push(() => listen.stop());
    await b.sync.syncNow();
    await until(() => port > 0);
    const link = visitor.link(key, () => ({}));
    await expect(pc().ex.letterFrom(q => link.ask('127.0.0.1', port, q), 'eeeeeeeeeeeeeeee', 'Visitor PC')).rejects.toThrow();
    expect(listed({ repo: new SyncRepository(b.app.database) } as Pc)).not.toContain('eeeeeeeeeeeeeeee');
  });

  it('F5 a sync.json saved before this fix is still read; the PC in it with no letter started the group', () => {
    const file = join(tempDir(), 'sync.json');
    const before = { code: 'K7QM-3XRD-9PWA', pcId: 'aaaaaaaaaaaaaaaa', on: true };
    writeFileSync(file, JSON.stringify({ ...before, letter: '' }));
    expect(new SyncSettings(file).get()).toEqual({ ...before, letter: '', starter: true, restored: false });
    writeFileSync(file, JSON.stringify({ ...before, letter: 'B' }));
    expect(new SyncSettings(file).get()).toEqual({ ...before, letter: 'B', starter: false, restored: false });
  });
});
