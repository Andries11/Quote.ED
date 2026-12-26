// Ticket #448 (design survey #447): SyncPeers, the list of other PCs and the polling loop, tested on its own. The exchange is a fake whose
// answers are chosen here; expected values are worked out by hand from the rules in src/main/SyncPeers.ts and the Sync screen tickets.
//   P1  an announcement from this PC itself is ignored (the other PCs list is empty)
//   P2  PCs show by name; a PC is online while heard less than 20 s ago (19.999 s yes, 20 s no)
//   P3  the list never passes 25 PCs: the 26th pushes out the one heard longest ago
//   P4  a round announces this PC (id, name, port, schema, app, starter) before pulling
//   P5  a PC is pulled at most every 10 s; syncNow (all = true) pulls it at once
//   P6  a PC on another database version is not pulled and shows "This PC runs Quote.ED <its version>. Update every PC ..." (#383)
//   P7  records waiting 3 pulls in a row show "N record(s) is/are waiting ..." (#420); a clean pull clears it
//   P8  a clock gap is shown with the other PC's name (#417)
//   P9  problems are shown once each, at most 20 (the newest), and each is logged once
//   P10 a failed pull shows the right text: cannot reach / could not answer / other version (#420, #383)
//   P11 clear() forgets the PCs and the problems (leaving a group) but not the received count
//   P12 two rounds started together make one pull (rounds never overlap)
//   P13 with sync off a round does nothing
import { describe, expect, it, vi } from 'vitest';
import type { Beacon } from '../src/infra/LanDiscovery';
import { LinkError } from '../src/infra/LanLink';
import { SyncPeers, type ActiveLink } from '../src/main/SyncPeers';
import { SyncAnswerError, SyncVersionError, type SyncExchange } from '../src/services/SyncExchange';

type Pull = { applied: number; waiting: number; problems: string[]; clockGap: string | null };
const clean: Pull = { applied: 0, waiting: 0, problems: [], clockGap: null };

/**
 * A SyncPeers with a fake exchange, a clock the test moves, and sync on or off.
 * @param pulls what each pull does, in order; the last one repeats
 * @param on false for a PC with sync off
 * @returns the loop and the fakes to look at
 */
function setup(pulls: (Pull | Error)[] = [clean], on = true) {
  const clock = { t: 1_000_000 };
  const announced: Beacon[] = [];
  const asked: string[] = [];
  let n = 0;
  const exchange = { pullFrom: vi.fn(async (send: (q: object) => Promise<unknown>) => {
    await send({});
    const r = pulls[Math.min(n++, pulls.length - 1)];
    if (r instanceof Error) throw r;
    return r;
  }) } as unknown as SyncExchange;
  const active: ActiveLink = {
    pcId: 'me', starter: true, port: 4000,
    discovery: { announce: b => { announced.push(b); } },
    link: { ask: async (address, port) => { asked.push(`${address}:${port}`); return {}; } },
  };
  const logOnce = vi.fn();
  const peers = new SyncPeers({ exchange, active: () => on ? active : null, pcName: 'Shop PC', appVersion: '0.7.0', schema: 17, now: () => clock.t, logOnce });
  const hear = (pc: string, name = pc, extra: Partial<Beacon> = {}) => peers.heard({ pc, name, port: 5000, schema: 17, app: '0.7.0', ...extra }, `10.0.0.${pc.length}`, 'me');
  return { peers, clock, announced, asked, exchange, logOnce, hear };
}

describe('SyncPeers (#448)', () => {
  it('P1 ignores this PC\'s own announcement', () => {
    const s = setup();
    s.peers.heard({ pc: 'me', name: 'Shop PC', port: 4000, schema: 17, app: '0.7.0' }, '10.0.0.1', 'me');
    expect(s.peers.list()).toEqual([]);
  });

  it('P2 lists PCs by name and calls one online until 20 s have passed', () => {
    const s = setup();
    s.hear('b', 'Laptop'); s.hear('a', 'Counter');
    expect(s.peers.list().map(p => p.name)).toEqual(['Counter', 'Laptop']);
    s.clock.t += 19_999;
    expect(s.peers.list().every(p => p.online)).toBe(true);
    s.clock.t += 1;                                  // exactly 20 s since heard
    expect(s.peers.list().every(p => !p.online)).toBe(true);
  });

  it('P3 never lists more than 25 PCs: the 26th replaces the one heard longest ago', () => {
    const s = setup();
    for (let i = 1; i <= 25; i++) { s.hear(`pc${i}`, `PC ${String(i).padStart(2, '0')}`); s.clock.t += 1; }
    expect(s.peers.list()).toHaveLength(25);
    s.hear('pc26', 'PC 26');
    const names = s.peers.list().map(p => p.name);
    expect(names).toHaveLength(25);
    expect(names).not.toContain('PC 01');           // heard first, so pushed out
    expect(names).toContain('PC 26');
  });

  it('P4 announces this PC before pulling', async () => {
    const s = setup();
    await s.peers.tick(false);
    expect(s.announced).toEqual([{ pc: 'me', name: 'Shop PC', port: 4000, schema: 17, app: '0.7.0', starter: true }]);
  });

  it('P5 pulls a PC at most every 10 s, unless syncNow asks for all', async () => {
    const s = setup();
    s.hear('b', 'Laptop');
    await s.peers.tick(false);
    expect(s.exchange.pullFrom).toHaveBeenCalledTimes(1);
    s.clock.t += 9_999;
    await s.peers.tick(false);
    expect(s.exchange.pullFrom).toHaveBeenCalledTimes(1);   // 9.999 s: not due
    s.clock.t += 1;
    await s.peers.tick(false);
    expect(s.exchange.pullFrom).toHaveBeenCalledTimes(2);   // 10 s: due
    await s.peers.tick(true);
    expect(s.exchange.pullFrom).toHaveBeenCalledTimes(3);   // all: now
  });

  it('P6 does not pull a PC on another database version and says which version it runs', async () => {
    const s = setup();
    s.hear('b', 'Laptop', { schema: 16, app: '0.6.2' });
    await s.peers.tick(false);
    expect(s.exchange.pullFrom).not.toHaveBeenCalled();
    expect(s.peers.list()[0].problem).toBe('This PC runs Quote.ED 0.6.2. Update every PC to the same version to sync.');
  });

  it('P7 shows waiting records after 3 pulls in a row, and a clean pull clears the message', async () => {
    const s = setup([{ ...clean, waiting: 2 }, { ...clean, waiting: 2 }, { ...clean, waiting: 2 }, clean]);
    s.hear('b', 'Laptop');
    const pullOnce = async () => { s.clock.t += 10_000; s.hear('b', 'Laptop'); await s.peers.tick(false); return s.peers.list()[0].problem; };
    expect(await pullOnce()).toBeNull();
    expect(await pullOnce()).toBeNull();
    expect(await pullOnce()).toBe('2 records are waiting for other records that have not arrived yet.');
    expect(await pullOnce()).toBeNull();
  });

  it('P7b says "1 record is waiting" for one record', async () => {
    const s = setup([{ ...clean, waiting: 1 }]);
    s.hear('b', 'Laptop');
    for (let i = 0; i < 3; i++) { s.clock.t += 10_000; s.hear('b', 'Laptop'); await s.peers.tick(false); }
    expect(s.peers.list()[0].problem).toBe('1 record is waiting for other records that have not arrived yet.');
  });

  it('P8 shows the clock gap with the other PC\'s name', async () => {
    const s = setup([{ ...clean, clockGap: '12 minutes' }]);
    s.hear('b', 'Laptop');
    await s.peers.tick(false);
    expect(s.peers.list()[0].problem).toBe('The clocks of this PC and Laptop differ by about 12 minutes. Set the right time in Windows: Settings > Time & language > Date & time > Set time automatically.');
  });

  it('P9 shows each problem once, keeps the newest 20, and logs each once', async () => {
    const twentyFive = Array.from({ length: 25 }, (_, i) => `problem ${i + 1}`);
    const s = setup([{ ...clean, problems: twentyFive }, { ...clean, problems: ['problem 25', 'problem 26'] }]);
    s.hear('b', 'Laptop');
    await s.peers.tick(false);
    expect(s.peers.problems).toEqual(twentyFive.slice(5));             // problems 6..25
    s.clock.t += 10_000; s.hear('b', 'Laptop');
    await s.peers.tick(false);
    expect(s.peers.problems).toEqual([...twentyFive.slice(6), 'problem 26']);   // 25 is not repeated; 6 falls off
    expect(s.logOnce).toHaveBeenCalledTimes(26);
  });

  it('P10 shows the right text for each way a pull can fail', async () => {
    const reach = setup([new LinkError('ECONNREFUSED')]);   // #506: a real connection failure is a LinkError (LanLink.ask); other errors are not the network
    reach.hear('b', 'Laptop'); await reach.peers.tick(false);
    expect(reach.peers.list()[0].problem).toBe('Could not reach this PC. Check that Quote.ED is open on it and that Windows Firewall allows Quote.ED on private networks.');
    const answer = setup([new SyncAnswerError('bad')]);
    answer.hear('b', 'Laptop'); await answer.peers.tick(false);
    expect(answer.peers.list()[0].problem).toBe('The other PC could not answer. Restart Quote.ED on it, and if it keeps happening, save the diagnostics file there.');
    const other = setup([new Error('Choose a province from the list.')]);   // #506: not the network, so not the firewall text
    other.hear('b', 'Laptop'); await other.peers.tick(false);
    expect(other.peers.list()[0].problem).toBe('Copying data from this PC failed, and it is not a network problem. Save the diagnostics file (Settings > Diagnostics) and send it.');
    const version = setup([new SyncVersionError('0.6.2')]);
    version.hear('b', 'Laptop'); await version.peers.tick(false);
    expect(version.peers.list()[0].problem).toBe('This PC runs Quote.ED 0.6.2. Update every PC to the same version to sync.');
  });

  it('P11 clear() forgets the PCs and problems but keeps the received count', async () => {
    const s = setup([{ ...clean, applied: 3, problems: ['x'] }]);
    s.hear('b', 'Laptop');
    await s.peers.tick(false);
    expect(s.peers.received).toBe(3);
    s.peers.clear();
    expect(s.peers.list()).toEqual([]);
    expect(s.peers.problems).toEqual([]);
    expect(s.peers.received).toBe(3);
  });

  it('P12 two rounds started together make one pull', async () => {
    const s = setup();
    s.hear('b', 'Laptop');
    await Promise.all([s.peers.tick(false), s.peers.tick(false)]);
    expect(s.exchange.pullFrom).toHaveBeenCalledTimes(1);
  });

  it('P13 does nothing while sync is off', async () => {
    const s = setup([clean], false);
    s.hear('b', 'Laptop');
    await s.peers.tick(true);
    expect(s.announced).toEqual([]);
    expect(s.exchange.pullFrom).not.toHaveBeenCalled();
  });
});
