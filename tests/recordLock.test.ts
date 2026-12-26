// Ticket #546 (record edit lock): two real PCs of one sync group on this machine (real LanLink over 127.0.0.1, as tests/syncTestNetwork.ts does).
// Requirement numbers are the ticket's Given/When/Then.
//   L1  (1, 3)  A opens customer John to edit: A is granted. B opens John: B is told it is being edited on "Shop PC" and is not granted
//   L2  (4)     after A leaves John, B presses Try again and is granted
//   L3  (6)     B opens Mary while A edits John: granted. John open twice on A (two tabs) is ONE claim: freed only when both have left
//   L4  (2)     after A has edited John and left, B's claim first refreshes B from A, so B starts from A's newest data
//   L5  (11)    PC A is switched off (nobody to ask): B may edit, with a note that the other PCs could not be asked
//   L6  (11)    a PC that is in no sync group edits with no note and no claim
//   L7  (12)    a record that does not exist here is not claimed; business settings and other unknown kinds are refused
//   L8  (3)     the question never reaches the screen as an "edit anyway": the only answers are granted or busy
import { afterEach, describe, expect, it } from 'vitest';
import { customerInput } from './helpers';
import { loopbackNetwork, pull, syncPc, whileWaiting } from './syncTestNetwork';

const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });
type Pc = ReturnType<typeof syncPc>;

/** A "Shop PC" and a "Laptop" in one group, both holding customers John and Mary (copied to the laptop). */
async function shop() {
  const net = loopbackNetwork();
  const a = syncPc(net, 'Shop PC'), b = syncPc(net, 'Laptop');
  stops.push(() => a.sync.stop(), () => b.sync.stop());
  const john = a.app.customerService.create(customerInput({ name: 'John', email: 'john@example.com' }));
  const mary = a.app.customerService.create(customerInput({ name: 'Mary', email: 'mary@example.com' }));
  const code = (await a.sync.startGroup()).code!;
  const answer = await whileWaiting(b.sync.join(code, true), () => a.sync.syncNow());
  expect(answer.outcome).toBe('joined');
  for (let i = 0; i < 2; i++) { await pull(a, b); await pull(b, a); }
  const onB = (p: Pc, n: string) => p.app.customerService.search(n)[0];
  return { a, b, john, mary, johnB: onB(b, 'John'), maryB: onB(b, 'Mary') };
}

describe('L1 a record being edited on another PC is refused (spec 1, 3)', () => {
  it('A is granted; B is told "Shop PC" has it', async () => {
    const { a, b, john, johnB } = await shop();
    expect(await a.app.recordLockService.acquire('customer', john.id)).toEqual({ status: 'granted', note: null });
    expect(await b.app.recordLockService.acquire('customer', johnB.id)).toEqual({ status: 'busy', holder: 'Shop PC' });
  });
});

describe('L2 Try again after A has left (spec 4)', () => {
  it('B is granted once A released', async () => {
    const { a, b, john, johnB } = await shop();
    await a.app.recordLockService.acquire('customer', john.id);
    expect((await b.app.recordLockService.acquire('customer', johnB.id)).status).toBe('busy');
    await a.app.recordLockService.release('customer', john.id);
    expect(await b.app.recordLockService.acquire('customer', johnB.id)).toEqual({ status: 'granted', note: null });
  });
});

describe('L3 the lock is per record, and one claim per PC (spec 6)', () => {
  it('Mary opens normally while John is being edited', async () => {
    const { a, b, john, maryB } = await shop();
    await a.app.recordLockService.acquire('customer', john.id);
    expect(await b.app.recordLockService.acquire('customer', maryB.id)).toEqual({ status: 'granted', note: null });
  });
  it('John open in two screens of A is one claim: still held after one closes, free after both close', async () => {
    const { a, b, john, johnB } = await shop();
    await a.app.recordLockService.acquire('customer', john.id);
    await a.app.recordLockService.acquire('customer', john.id);
    await a.app.recordLockService.release('customer', john.id);
    expect((await b.app.recordLockService.acquire('customer', johnB.id)).status).toBe('busy');
    await a.app.recordLockService.release('customer', john.id);
    expect((await b.app.recordLockService.acquire('customer', johnB.id)).status).toBe('granted');
  });
});

describe('L4 a granted claim first refreshes the record from the other PCs (spec 2)', () => {
  it('B sees A\'s newest phone number for John without any other sync step', async () => {
    const { a, b, john, johnB } = await shop();
    await new Promise(r => setTimeout(r, 10));
    a.app.customerService.update(john.id, { ...customerInput({ name: 'John', email: 'john@example.com' }), phone: '083 111 2222' });
    await a.sync.syncNow();   // A announces itself so that B can pull
    expect((await b.app.recordLockService.acquire('customer', johnB.id)).status).toBe('granted');
    expect(b.app.customerService.search('John')[0].phone).toBe('083 111 2222');
  });
});

describe('L5 other PCs cannot be asked (spec 11)', () => {
  it('B may edit, with a note, when A is switched off', async () => {
    const { a, b, johnB } = await shop();
    await a.sync.stop();
    const r = await b.app.recordLockService.acquire('customer', johnB.id);
    expect(r.status).toBe('granted');
    expect((r as { note: string | null }).note).toMatch(/could not be asked/);
  });
});

describe('L6 a PC in no sync group (spec 11)', () => {
  it('edits with no note', async () => {
    const solo = syncPc(loopbackNetwork(), 'Solo');
    const c = solo.app.customerService.create(customerInput());
    expect(await solo.app.recordLockService.acquire('customer', c.id)).toEqual({ status: 'granted', note: null });
  });
});

describe('L7 what is not claimed (spec 12)', () => {
  it('a record that is not there is granted without a claim; settings and unknown kinds are refused', async () => {
    const { a, b } = await shop();
    expect(await a.app.recordLockService.acquire('customer', 99999)).toEqual({ status: 'granted', note: null });
    expect(await b.app.recordLockService.acquire('customer', 1234567)).toEqual({ status: 'granted', note: null });
    await expect(a.app.recordLockService.acquire('seller_settings', 1)).rejects.toThrow();
    await expect(a.app.recordLockService.acquire('sync_pc', 1)).rejects.toThrow();
    await expect(a.app.recordLockService.acquire('nonsense', 1)).rejects.toThrow();
  });
});

describe('L8 the answers have no "edit anyway"', () => {
  it('a busy answer carries only the holder', async () => {
    const { a, b, john, johnB } = await shop();
    await a.app.recordLockService.acquire('customer', john.id);
    expect(Object.keys(await b.app.recordLockService.acquire('customer', johnB.id)).sort()).toEqual(['holder', 'status']);
  });
});
