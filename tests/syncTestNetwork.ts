// Shared by the sync tests (#383): PCs of a group on this one machine. The real LanDiscovery and LanLink run over 127.0.0.1 with their real
// address check; only where announcements go differs (each listening PC's own UDP port instead of a network's broadcast address), and each
// PC names 127.0.0.1 as its own address in its announcements (#419), as a real PC names its local network addresses.
import { join } from 'node:path';
import { Database } from '../src/infra/Database';
import { LanDiscovery } from '../src/infra/LanDiscovery';
import { LanLink } from '../src/infra/LanLink';
import { isLanPeer } from '../src/infra/lanAddresses';
import { AppContainer } from '../src/main/AppContainer';
import type { SyncNetwork, SyncService } from '../src/main/SyncService';
import { FixedClock, fakePlatform, tempDir } from './helpers';

/** Only this PC counts as local here: 127.x passes the real check, every other address fails it. */
const isLan = (a: string) => isLanPeer(a, []);

/**
 * A shared "network" on this machine: every listening discovery registers its port, and announcements go to every other registered port.
 * @returns a maker of the network pieces for one PC
 */
export function loopbackNetwork(): () => SyncNetwork {
  const ports = new Set<number>();
  return () => ({
    discovery: (key, onBeacon) => {
      let mine = 0;
      const d = new LanDiscovery({ key, port: 0, isLan, onBeacon, targets: () => [...ports].filter(p => p !== mine).map(port => ({ address: '127.0.0.1', port })), addresses: () => ['127.0.0.1'] });
      return {
        start: async () => { mine = await d.start(); ports.add(mine); return mine; },
        announce: b => d.announce(b),
        stop: async () => { ports.delete(mine); await d.stop(); },
      };
    },
    link: (key, answer) => new LanLink({ key, isLan, answer }),
  });
}

/**
 * One PC of a test shop: an in-memory database, sync wired as in production but on the loopback network, and its own folder for
 * sync.json and backups.
 * @param net the shared loopback network
 * @param name the PC's name as other PCs see it
 * @returns the app and its folder
 */
export function syncPc(net: () => SyncNetwork, name: string) {
  const dir = tempDir();
  const db = new Database(':memory:'); db.open();
  const app = new AppContainer(db, undefined, new FixedClock(), fakePlatform({ appVersion: '0.7.0', backupsDir: join(dir, 'Backups'), sync: { file: join(dir, 'sync.json'), pcName: name, network: net(), findMs: 1000 } }));
  return { app, dir, name, sync: app.syncService! };
}

/**
 * One sync round in which `to` pulls from `from`: `from` announces itself, `to` waits until that announcement has arrived (UDP is not
 * instant, and on Windows it can take longer than one turn of the event loop), then pulls.
 * @param from the PC that has the changes
 * @param to the PC that pulls them
 * @returns when `to` has pulled
 */
export async function pull(from: { name: string; sync: SyncService }, to: { sync: SyncService }): Promise<void> {
  await from.sync.syncNow();
  await until(() => to.sync.status().peers.some(p => p.name === from.name && p.online));
  await to.sync.syncNow();
}

/**
 * Waits until a condition holds, checking every 20 ms.
 * @param ok the condition
 * @param ms the most to wait
 * @returns when it holds
 */
export async function until(ok: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error('timed out waiting'); await new Promise(r => setTimeout(r, 20)); }
}

/**
 * Runs `step` every 100 ms until `p` settles: a group member keeps announcing itself while another PC joins.
 * @param p the join that is running
 * @param step one announcement round of a group member
 * @returns what `p` resolved with
 */
export async function whileWaiting<T>(p: Promise<T>, step: () => Promise<void>): Promise<T> {
  let done = false;
  void p.finally(() => { done = true; }).catch(() => undefined);
  while (!done) { await step(); await new Promise(r => setTimeout(r, 100)); }
  return p;
}
