// Ticket #546 (record edit lock), the claim table that every PC keeps in memory. Requirements are the ticket's Given/When/Then numbers.
// Times are worked out by hand: a lease is 2 minutes = 120,000 ms, renewed every 30 s = 30,000 ms.
//   C1  (7)  a claim is a lease of 2 minutes; renewed every 30 s it stays; another PC is refused until it ends
//   C2  (9)  a PC that crashes (no renewal) loses the claim after 2 minutes; then another PC can edit
//   C3  (10) two claims at the same moment: the earlier one wins, on whichever PC the questions arrive first; equal times: the smaller PC id
//   C4  (10) a claim that has settled is never taken by a claim with an earlier clock time (a PC whose clock runs behind)
//   C5  (6)  the lock is per record: another record is free
//   C6  (8)  a released claim is free at once; a release by a PC that does not hold it changes nothing
//   C7       memory stays bounded: the table never holds more than MAX_CLAIMS claims
import { describe, expect, it } from 'vitest';
import { LEASE_MS, MAX_CLAIMS, RecordClaims, SETTLE_MS } from '../src/services/RecordClaims';

const A = { pc: 'aaaaaaaaaaaaaaaa', name: 'Shop PC' };
const B = { pc: 'bbbbbbbbbbbbbbbb', name: 'Laptop' };
/** A claims table with a clock the test moves. */
function table(start = 1_000_000) {
  const t = { now: start };
  return { t, claims: new RecordClaims(() => t.now) };
}

describe('C1 a claim is a lease of 2 minutes, renewed every 30 seconds (spec 7)', () => {
  it('the lease is 2 minutes', () => { expect(LEASE_MS).toBe(2 * 60 * 1000); });
  it('another PC is refused until 120,000 ms after the last renewal, and gets the record at 120,000 ms', () => {
    const { t, claims } = table();
    expect(claims.decide('customer:j', { ...A, at: t.now })).toEqual({ ok: true });
    t.now += LEASE_MS - 1;
    expect(claims.decide('customer:j', { ...B, at: t.now })).toEqual({ ok: false, holder: 'Shop PC' });
    t.now += 1;
    expect(claims.decide('customer:j', { ...B, at: t.now })).toEqual({ ok: true });
  });
  it('renewing every 30 s keeps the claim for as long as the screen stays open', () => {
    const { t, claims } = table();
    claims.decide('customer:j', { ...A, at: t.now });
    for (let i = 0; i < 10; i++) { t.now += 30_000; expect(claims.decide('customer:j', { ...A, at: 0 })).toEqual({ ok: true }); }   // 5 minutes
    expect(claims.decide('customer:j', { ...B, at: t.now })).toEqual({ ok: false, holder: 'Shop PC' });
  });
});

describe('C2 a claim whose PC crashed expires (spec 9)', () => {
  it('after 2 minutes without renewal the other PC can edit', () => {
    const { t, claims } = table();
    claims.decide('invoice:x', { ...A, at: t.now });
    t.now += 2 * 60 * 1000;
    expect(claims.decide('invoice:x', { ...B, at: t.now }).ok).toBe(true);
    expect(claims.holder('invoice:x')?.name).toBe('Laptop');
  });
});

describe('C3 two PCs claim at the same moment: both agree on the winner (spec 10)', () => {
  it('the earlier claim wins whichever arrives first', () => {
    const first = table(), second = table();
    first.claims.decide('k', { ...A, at: 1000 });  first.claims.decide('k', { ...B, at: 1005 });
    second.claims.decide('k', { ...B, at: 1005 }); second.claims.decide('k', { ...A, at: 1000 });
    expect(first.claims.holder('k')?.pc).toBe(A.pc);
    expect(second.claims.holder('k')?.pc).toBe(A.pc);
  });
  it('at identical times the smaller PC id wins', () => {
    const first = table(), second = table();
    first.claims.decide('k', { ...B, at: 1000 });  first.claims.decide('k', { ...A, at: 1000 });
    second.claims.decide('k', { ...A, at: 1000 }); second.claims.decide('k', { ...B, at: 1000 });
    expect(first.claims.holder('k')?.pc, '"aaaa..." < "bbbb..."').toBe(A.pc);
    expect(second.claims.holder('k')?.pc).toBe(A.pc);
  });
});

describe('C4 a settled claim is not taken by an earlier clock time (spec 10)', () => {
  it('B at an earlier time is refused once A has held the record for the settling time', () => {
    const { t, claims } = table();
    claims.decide('k', { ...A, at: t.now });
    t.now += SETTLE_MS;
    expect(claims.decide('k', { ...B, at: t.now - 60_000 })).toEqual({ ok: false, holder: 'Shop PC' });
  });
});

describe('C5 the lock is per record (spec 6)', () => {
  it('John claimed, Mary free', () => {
    const { t, claims } = table();
    claims.decide('customer:john', { ...A, at: t.now });
    expect(claims.decide('customer:mary', { ...B, at: t.now })).toEqual({ ok: true });
  });
});

describe('C6 releasing (spec 8)', () => {
  it('a released claim is free at once', () => {
    const { t, claims } = table();
    claims.decide('k', { ...A, at: t.now });
    claims.release('k', A.pc);
    expect(claims.decide('k', { ...B, at: t.now })).toEqual({ ok: true });
  });
  it('a PC that does not hold the claim cannot release it', () => {
    const { t, claims } = table();
    claims.decide('k', { ...A, at: t.now });
    claims.release('k', B.pc);
    expect(claims.holder('k')?.pc).toBe(A.pc);
  });
});

describe('C7 the table is bounded', () => {
  it('never holds more than MAX_CLAIMS live claims', () => {
    const { t, claims } = table();
    for (let i = 0; i < MAX_CLAIMS + 50; i++) claims.decide(`k${i}`, { ...A, at: t.now });
    expect(claims.size).toBe(MAX_CLAIMS);
  });
});
