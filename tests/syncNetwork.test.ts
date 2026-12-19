// Ticket #383 with the CLAUDE.md network rule (owner-approved in #388): sync talks only to other Quote.ED PCs on the same local network,
// never the internet, and only after the owner starts or joins a group. These tests use real sockets on this machine (127.0.0.1).
//   N1  the link answers a PC with the same code; a PC with another code gets no answer; an internet address is refused before any connection
//   N2  an announcement reaches a listening PC with the same code; one sealed with another code is ignored
//   N3  start a group on PC A and join from an empty PC B: B gets A's 10 x R450 quote (R4,500.00), and an edit made on B reaches A
//   N4  sync is off until a group is started or joined: no network piece is opened at start, and the status says "not set up"
//   N5  a typed code that is not a code is refused at once; a code no PC answers to ends as "not found"
//   N6  only src/infra/LanLink.ts opens TCP and only src/infra/LanDiscovery.ts opens UDP; CLAUDE.md records the LAN-only exception
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LanDiscovery } from '../src/infra/LanDiscovery';
import { LanLink } from '../src/infra/LanLink';
import { isLanPeer } from '../src/infra/lanAddresses';
import { keyFromCode } from '../src/infra/SyncCrypto';
import type { SyncNetwork } from '../src/main/SyncService';
import { acceptedQuote } from './helpers';
import { loopbackNetwork, syncPc, until } from './syncTestNetwork';

const isLan = (a: string) => isLanPeer(a, []);
const stops: (() => Promise<void>)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

/** Runs `step` every 100 ms until `p` settles (a group member announcing itself while another PC joins). */
async function whileWaiting<T>(p: Promise<T>, step: () => Promise<void>): Promise<T> {
  let done = false;
  void p.finally(() => { done = true; }).catch(() => undefined);
  while (!done) { await step(); await new Promise(r => setTimeout(r, 100)); }
  return p;
}

describe('sync over the local network (#383)', () => {
  it('N1 answers the same code only, and never contacts an internet address', async () => {
    const key = await keyFromCode('K7QM-3XRD-9PWA'), other = await keyFromCode('K7QM-3XRD-9PWB');
    const server = new LanLink({ key, isLan, answer: q => ({ echo: q }) });
    const port = await server.start();
    stops.push(() => server.stop());
    expect(await new LanLink({ key, isLan, answer: () => ({}) }).ask('127.0.0.1', port, { hi: 1 })).toEqual({ echo: { hi: 1 } });
    await expect(new LanLink({ key: other, isLan, answer: () => ({}) }).ask('127.0.0.1', port, { hi: 1 }, 2000)).rejects.toThrow();
    await expect(new LanLink({ key, isLan, answer: () => ({}) }).ask('8.8.8.8', port, { hi: 1 })).rejects.toThrow(/not on the local network/);
  });

  it('N2 hears announcements of its own group only', async () => {
    const key = await keyFromCode('K7QM-3XRD-9PWA'), other = await keyFromCode('K7QM-3XRD-9PWB');
    const heard: [string, string][] = [];
    const listener = new LanDiscovery({ key, port: 0, targets: () => [], isLan, onBeacon: (b, address) => heard.push([b.name, address]) });
    const port = await listener.start();
    const to = () => [{ address: '127.0.0.1', port }];
    const friend = new LanDiscovery({ key, port: 0, targets: to, isLan, onBeacon: () => undefined });
    const stranger = new LanDiscovery({ key: other, port: 0, targets: to, isLan, onBeacon: () => undefined });
    await friend.start(); await stranger.start();
    stops.push(() => listener.stop(), () => friend.stop(), () => stranger.stop());
    stranger.announce({ pc: 'b', name: 'Stranger', port: 1, schema: 15, app: '0.7.0' });
    friend.announce({ pc: 'a', name: 'Shop PC', port: 1234, schema: 15, app: '0.7.0' });
    await until(() => heard.length > 0);
    await new Promise(r => setTimeout(r, 100));
    expect(heard).toEqual([['Shop PC', '127.0.0.1']]);
  });

  it('N3 a group started on A and joined from an empty B copies A\'s quote to B, and B\'s edit back to A', async () => {
    const net = loopbackNetwork();
    const a = syncPc(net, 'Shop PC'), b = syncPc(net, 'Laptop');
    stops.push(() => a.sync.stop(), () => b.sync.stop());
    const { quote, customer } = acceptedQuote(a.app);
    const started = await a.sync.startGroup();
    expect(started.on).toBe(true);
    const answer = await whileWaiting(b.sync.join(started.code!.toLowerCase().replace(/-/g, ' '), false), () => a.sync.syncNow());
    expect(answer).toEqual({ outcome: 'joined', backup: null });
    await a.sync.syncNow();
    await b.sync.syncNow();
    const onB = b.app.quoteService.search('').find(q => q.quoteNumber === quote.quoteNumber)!;
    expect(onB.finalTotal, '10 x R450 = R4,500.00').toBe('4500.00');
    expect(b.sync.status().peers.map(p => [p.name, p.online, p.problem])).toEqual([['Shop PC', true, null]]);
    const bCustomer = b.app.customerService.get(onB.customerId!);
    b.app.customerService.update(bCustomer.id, { ...bCustomer, phone: '082 555 0999' });
    await b.sync.syncNow();
    await a.sync.syncNow();
    expect(a.app.customerService.get(customer.id).phone).toBe('082 555 0999');
    expect(a.sync.status().received).toBeGreaterThan(0);
  });

  it('N4 sync is off until a group is started or joined', async () => {
    let opened = 0;
    const counting: SyncNetwork = {
      discovery: () => { opened++; return { start: async () => 0, announce: () => undefined, stop: async () => undefined }; },
      link: () => { opened++; return { start: async () => 0, ask: async () => ({}), stop: async () => undefined }; },
    };
    const pcOff = syncPc(() => counting, 'Quiet PC');
    await pcOff.sync.start();
    expect(opened).toBe(0);
    expect(pcOff.sync.status()).toMatchObject({ setUp: false, on: false, code: null, peers: [] });
  });

  it('N5 refuses a typed code that is not a code, and reports a code no PC answers to', async () => {
    const pc = syncPc(loopbackNetwork(), 'Laptop');
    expect(await pc.sync.join('hello', false)).toEqual({ outcome: 'bad-code' });
    expect(await pc.sync.join('K7QM-3XRD-9PWA', false)).toEqual({ outcome: 'not-found' });
    expect(pc.sync.status().setUp).toBe(false);
  });

  it('N6 only the two LAN files open sockets, and CLAUDE.md records the LAN-only exception', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []; });
    const using = (mod: RegExp) => files('src').filter(f => mod.test(readFileSync(f, 'utf8'))).map(f => f.replace(/\\/g, '/'));
    expect(using(/from 'node:net'|from 'net'|require\('net'\)/)).toEqual(['src/infra/LanLink.ts']);
    expect(using(/from 'node:dgram'|from 'dgram'|require\('dgram'\)/)).toEqual(['src/infra/LanDiscovery.ts']);
    const rule = readFileSync('CLAUDE.md', 'utf8');
    expect(rule).toMatch(/sync talks only to other Quote\.ED PCs on the same local network \(never the internet\)/);
  });
});
