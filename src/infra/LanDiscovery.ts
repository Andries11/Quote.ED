import { createSocket, type Socket } from 'node:dgram';
import { seal, unseal } from './SyncCrypto';

/** The UDP port PCs of a sync group announce themselves on (#383). */
export const DISCOVERY_PORT = 47826;

/** What a PC announces, encrypted with the group key so only PCs of the same group can read it. `starter`: sync was started on it (#416). */
export interface Beacon { pc: string; name: string; port: number; schema: number; app: string; starter?: boolean }

/** Where and how to announce, and what to do with an announcement that opens with the group key. */
export interface DiscoveryOptions {
  key: Buffer;
  /** the UDP port to listen on (0 = any free port) */
  port: number;
  /** where to send announcements: each local network's broadcast address */
  targets: () => { address: string; port: number }[];
  /** this PC's own addresses, sent inside each announcement: a copy that arrives from any other address is ignored (#419) */
  addresses: () => string[];
  /** whether an address is on this PC's local network */
  isLan: (address: string) => boolean;
  onBeacon: (b: Beacon, address: string) => void;
}

/** Finds the other PCs of the group on the local network with small encrypted UDP broadcasts. Never sends anywhere but local networks. */
export class LanDiscovery {
  private socket: Socket | null = null;

  /** @param o where to announce and what to do with announcements */
  constructor(private readonly o: DiscoveryOptions) {}

  /**
   * Starts listening for announcements.
   * @returns the UDP port it listens on
   */
  start(): Promise<number> {
    return new Promise((resolve, reject) => {
      const s = createSocket({ type: 'udp4', reuseAddr: true });
      s.once('error', reject);
      s.on('message', (msg, info) => this.receive(msg, info.address));
      s.bind(this.o.port, () => {
        s.removeListener('error', reject);
        s.on('error', () => undefined);   // a failed send to one network must not stop sync
        s.setBroadcast(true);
        this.socket = s;
        resolve(s.address().port);
      });
    });
  }

  /**
   * Handles one announcement: ignored unless it comes from the local network, opens with the group key and comes from an address it
   * names, so a device that sends a copy on from its own address cannot redirect pulls to itself (#419).
   * @param msg what arrived
   * @param address who sent it
   */
  private receive(msg: Buffer, address: string): void {
    if (msg.length > 2048 || !this.o.isLan(address)) return;
    const b = unseal(this.o.key, msg) as Partial<Beacon> & { from?: unknown } | undefined;
    if (!b || !Array.isArray(b.from) || !b.from.includes(address) || typeof b.pc !== 'string' || typeof b.name !== 'string' || !Number.isInteger(b.port) || typeof b.schema !== 'number' || typeof b.app !== 'string') return;
    this.o.onBeacon({ pc: b.pc.slice(0, 64), name: b.name.slice(0, 64), port: b.port as number, schema: b.schema, app: b.app.slice(0, 20), starter: b.starter === true }, address);
  }

  /**
   * Announces this PC, with its own addresses, to every local network.
   * @param b what to announce
   */
  announce(b: Beacon): void {
    const s = this.socket;
    if (!s) return;
    const msg = seal(this.o.key, { ...b, from: this.o.addresses() });
    for (const t of this.o.targets()) s.send(msg, t.port, t.address, () => undefined);
  }

  /**
   * Stops listening.
   * @returns when the socket is closed
   */
  stop(): Promise<void> {
    const s = this.socket;
    this.socket = null;
    return new Promise(resolve => { if (!s) { resolve(); return; } try { s.close(() => resolve()); } catch { resolve(); } });
  }
}
