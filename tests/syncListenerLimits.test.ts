// Ticket #419 (review of v0.7.0, posted on PR #413): a device on the shop network without the group code must not make the sync listener
// hold large messages or keep its connections busy, and must not redirect pulls with a copy of an announcement. Real sockets on 127.0.0.1.
//   L1  a question longer than 64 KB is refused as soon as its length arrives: the listener does not wait for the 16 MB the length promises
//   L2  a connection that has not delivered its whole question within the deadline (5 s) is closed, silent or sending one byte at a time
//   L3  the asking side still accepts answers up to 16 MB; a question naming 200 records (the most one names) is answered, even when answering
//       takes longer than the deadline
//   L4  an announcement carries the announcing PC's own addresses; a copy sent again from another address is ignored, so pulls are not redirected
import { createSocket } from 'node:dgram';
import { connect } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { LanDiscovery } from '../src/infra/LanDiscovery';
import { LanLink, MAX_MESSAGE, MAX_QUESTION, QUESTION_MS, type LinkOptions } from '../src/infra/LanLink';
import { isLanPeer } from '../src/infra/lanAddresses';
import { keyFromCode, unseal } from '../src/infra/SyncCrypto';
import { until } from './syncTestNetwork';

const isLan = (a: string) => isLanPeer(a, []);
const key = keyFromCode('K7QM-3XRD-9PWA');
const stops: (() => unknown)[] = [];
afterEach(async () => { while (stops.length) await stops.pop()!(); });

/**
 * Starts a PC's listener on this machine; it is stopped after the test.
 * @param o options to change (the question deadline)
 * @param answer what it answers
 * @returns its port
 */
async function listener(o: Partial<LinkOptions> = {}, answer: (q: unknown) => object = () => ({ ok: true })): Promise<number> {
  const link = new LanLink({ key: await key, isLan, answer, ...o });
  const port = await link.start();
  stops.push(() => link.stop());
  return port;
}

/**
 * A device without the code: a plain TCP connection that notes when it opened, how many bytes came back and when the listener closed it.
 * @param port the listener's port
 * @returns the connection and its notes
 */
function device(port: number) {
  const sock = connect({ host: '127.0.0.1', port });
  const t = { opened: 0, got: 0, closed: 0 };
  sock.on('error', () => undefined);
  sock.on('connect', () => { t.opened = Date.now(); });
  sock.on('data', d => { t.got += d.length; });
  sock.on('close', () => { t.closed = Date.now(); });
  stops.push(() => sock.destroy());
  return { sock, t };
}

/**
 * @param n a message length
 * @returns the 4-byte length that opens every message
 */
function lengthOf(n: number): Buffer { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }

describe('sync listener limits (#419)', () => {
  it('L1 a question longer than 64 KB is refused as soon as its length arrives', async () => {
    const port = await listener({ questionMs: 60_000 });   // the deadline is a minute away, so only the length can close these
    const [huge, over, exact] = [16 * 1024 * 1024 - 1, 64 * 1024 + 1, 64 * 1024].map(n => { const d = device(port); d.sock.write(lengthOf(n)); return d; });
    await until(() => huge.t.closed > 0 && over.t.closed > 0, 3000);   // the ticket's 16 MB minus one byte, and one byte over 64 KB
    await new Promise(r => setTimeout(r, 200));
    expect(exact.t.closed, 'exactly 64 KB is allowed: the listener still waits for its bytes').toBe(0);
    expect([huge.t.got, over.t.got], 'refused without an answer').toEqual([0, 0]);
    expect(MAX_QUESTION, 'the ticket: 64 KB for a question').toBe(65_536);
  });

  it('L2 a connection that has not delivered its whole question within the deadline is closed, silent or one byte at a time', async () => {
    const port = await listener({ questionMs: 300 });       // a short deadline keeps the test fast; the real one is QUESTION_MS
    const silent = device(port), trickle = device(port);
    trickle.sock.write(lengthOf(1000));                      // promises 1,000 bytes, then sends one every 50 ms: never quiet, never complete
    const drip = setInterval(() => trickle.sock.write('x'), 50);
    stops.push(() => clearInterval(drip));
    trickle.sock.on('close', () => clearInterval(drip));
    await until(() => silent.t.closed > 0 && trickle.t.closed > 0, 3000);
    for (const d of [silent, trickle]) {
      expect(d.t.opened).toBeGreaterThan(0);
      expect(d.t.closed - d.t.opened, 'not before the 300 ms deadline').toBeGreaterThanOrEqual(250);
      expect(d.t.got).toBe(0);
    }
    expect(QUESTION_MS, 'the ticket: within 5 seconds').toBe(5_000);
  });

  it('L3 answers up to 16 MB still arrive, and a question naming 200 records is answered even when answering outlasts the deadline', async () => {
    const blob = 'x'.repeat(MAX_MESSAGE - 12 - 11 - 16);    // sealed: 12-byte nonce + {"blob":"..."} (11 bytes + the text) + 16-byte tag = 16 MB
    let named = 0;
    const port = await listener({ questionMs: 300 }, q => {
      named = (q as { ids: string[] }).ids.length;
      const busy = Date.now() + 400; while (Date.now() < busy) { /* answering takes longer than the 300 ms deadline */ }
      return { blob };
    });
    const ids = Array.from({ length: 200 }, (_, i) => String(i).padStart(64, '0'));   // 64 characters: the longest id a PC takes from another
    const a = await new LanLink({ key: await key, isLan, answer: () => ({}) }).ask('127.0.0.1', port, { op: 'records', kind: 'quote', ids }) as { blob: string };
    expect(named).toBe(200);
    expect(a.blob.length, '16,777,216 - 12 - 11 - 16').toBe(16_777_177);
  });

  it('L4 an announcement carries its PC\'s own addresses, and a copy sent again from another address is ignored', async () => {
    const k = await key, heard: [string, string][] = [];
    const listen = new LanDiscovery({ key: k, port: 0, targets: () => [], addresses: () => [], isLan, onBeacon: (b, address) => heard.push([b.name, address]) });
    const port = await listen.start();
    const copier = createSocket('udp4');                     // a device on the network: it catches the shop PC's announcement and sends it on
    const caught = new Promise<Buffer>(r => copier.once('message', m => r(m)));
    await new Promise<void>(r => copier.bind(0, '127.0.0.1', () => r()));
    const shop = new LanDiscovery({ key: k, port: 0, targets: () => [{ address: '127.0.0.1', port: copier.address().port }], addresses: () => ['192.168.1.5'], isLan, onBeacon: () => undefined });
    const laptop = new LanDiscovery({ key: k, port: 0, targets: () => [{ address: '127.0.0.1', port }], addresses: () => ['127.0.0.1'], isLan, onBeacon: () => undefined });
    await shop.start(); await laptop.start();
    stops.push(() => listen.stop(), () => shop.stop(), () => laptop.stop(), () => new Promise<void>(r => copier.close(() => r())));
    shop.announce({ pc: 'a', name: 'Shop PC', port: 1234, schema: 16, app: '0.7.0' });
    const copy = await caught;
    expect(unseal(k, copy), 'the shop PC\'s own address travels inside, encrypted').toMatchObject({ name: 'Shop PC', from: ['192.168.1.5'] });
    copier.send(copy, port, '127.0.0.1');                    // the copy arrives from 127.0.0.1, not from 192.168.1.5
    laptop.announce({ pc: 'b', name: 'Laptop', port: 1235, schema: 16, app: '0.7.0' });   // sent from 127.0.0.1, an address it names
    await until(() => heard.length > 0);
    await new Promise(r => setTimeout(r, 100));
    expect(heard).toEqual([['Laptop', '127.0.0.1']]);
  });
});
