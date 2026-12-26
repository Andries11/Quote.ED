// Ticket #546, the screen side of the lock: while an edit screen is open it renews the claim every 30 s, and after 10 minutes with no
// typing or clicking it lets the claim go (spec 7, 8). The timing is kept in one class with no screen in it, so it is tested here.
//   K1 (7)  renews every 30,000 ms while the screen is open; stops when released
//   K2 (8)  10 minutes (600,000 ms) without activity: the claim is released and renewals stop
//   K3 (8)  activity keeps it alive: activity at 9 minutes pushes the idle release to 19 minutes
//   K4 (8)  activity after an idle release asks to claim the record again
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_MS, LeaseKeeper, RENEW_MS } from '../src/ui/js/core/LeaseKeeper';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** A keeper whose three actions are counted. */
function keeper() {
  const calls = { renew: 0, idle: 0, resume: 0 };
  const k = new LeaseKeeper({ renew: () => { calls.renew++; }, idle: () => { calls.idle++; }, resume: () => { calls.resume++; } });
  return { k, calls };
}

describe('K1 renews every 30 seconds (spec 7)', () => {
  it('the constant is 30,000 ms', () => { expect(RENEW_MS).toBe(30_000); });
  it('renews at 30 s, 60 s and 90 s; nothing after stop()', () => {
    const { k, calls } = keeper();
    k.start();
    vi.advanceTimersByTime(29_999); expect(calls.renew).toBe(0);
    vi.advanceTimersByTime(1); expect(calls.renew).toBe(1);
    vi.advanceTimersByTime(60_000); expect(calls.renew).toBe(3);
    k.stop();
    vi.advanceTimersByTime(10 * 60_000); expect(calls.renew).toBe(3);
  });
});

describe('K2 idle for 10 minutes releases (spec 8)', () => {
  it('the constant is 600,000 ms', () => { expect(IDLE_MS).toBe(10 * 60 * 1000); });
  it('releases once at 10 minutes and stops renewing', () => {
    const { k, calls } = keeper();
    k.start();
    vi.advanceTimersByTime(IDLE_MS - 1); expect(calls.idle).toBe(0);
    vi.advanceTimersByTime(1);
    expect(calls.idle).toBe(1);
    const renewed = calls.renew;
    vi.advanceTimersByTime(5 * 60_000);
    expect([calls.idle, calls.renew]).toEqual([1, renewed]);
  });
});

describe('K3 activity keeps the claim (spec 8)', () => {
  it('activity at 9 minutes moves the idle release to 19 minutes', () => {
    const { k, calls } = keeper();
    k.start();
    vi.advanceTimersByTime(9 * 60_000); k.activity();
    vi.advanceTimersByTime(9 * 60_000 + 59_000); expect(calls.idle).toBe(0);
    vi.advanceTimersByTime(1_000); expect(calls.idle).toBe(1);
  });
});

describe('K4 activity after an idle release claims again (spec 8)', () => {
  it('asks to resume once, and then renews and idles again', () => {
    const { k, calls } = keeper();
    k.start();
    vi.advanceTimersByTime(IDLE_MS);
    k.activity(); k.activity();
    expect(calls.resume).toBe(1);
    vi.advanceTimersByTime(IDLE_MS);
    expect(calls.idle).toBe(2);
  });
});
