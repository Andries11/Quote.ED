import type { Beacon } from '../infra/LanDiscovery';
import { LinkError } from '../infra/LanLink';
import type { SyncExchange } from '../services/SyncExchange';
import { SyncAnswerError, SyncVersionError } from '../services/SyncExchange';

export const PULL_MS = 10_000;      // how often it pulls from each other PC
export const ONLINE_MS = 20_000;    // another PC not heard for this long shows as not online
const MAX_PEERS = 25;               // the list of other PCs never grows beyond this
const REACH_PROBLEM = 'Could not reach this PC. Check that Quote.ED is open on it and that Windows Firewall allows Quote.ED on private networks.';
const OTHER_PROBLEM = 'Copying data from this PC failed, and it is not a network problem. Save the diagnostics file (Settings > Diagnostics) and send it.';
const ANSWER_PROBLEM = 'The other PC could not answer. Restart Quote.ED on it, and if it keeps happening, save the diagnostics file there.';

/** Another PC of the group, as last heard. */
interface Peer { pc: string; name: string; address: string; port: number; schema: number; app: string; seenAt: number; pulledAt: number; lastSync: string | null; problem: string | null; waits?: number }

/** What the polling loop needs from the running sync: this PC's identity and its network pieces. */
export interface ActiveLink {
  pcId: string; starter: boolean; port: number;
  discovery: { announce(b: Beacon): void };
  link: { ask(address: string, port: number, question: unknown): Promise<any> };
}

/** What the polling loop works with. */
export interface PeersDeps {
  exchange: SyncExchange;
  /** @returns the running sync, or null when sync is off */
  active: () => ActiveLink | null;
  pcName: string; appVersion: string; schema: number;
  now: () => number;
  /** writes a warning only the first time `key` happens in this run */
  logOnce: (key: string, message: string, context?: object) => void;
}

/**
 * The other PCs of the sync group: remembers who announced itself, pulls from each one that is online and due, and keeps what the Sync screen shows
 * about them (split out of SyncService, #448; behaviour unchanged).
 */
export class SyncPeers {
  private readonly peers = new Map<string, Peer>();
  private round: Promise<void> | null = null;
  private receivedCount = 0;
  private problemList: string[] = [];

  /** @param d what the loop works with */
  constructor(private readonly d: PeersDeps) {}

  /** @returns how many records this PC has received since the app started */
  get received(): number { return this.receivedCount; }

  /** @returns the record problems shown on the Sync screen (at most 20) */
  get problems(): string[] { return [...this.problemList]; }

  /**
   * @returns the other PCs by name, as the Sync screen shows them
   */
  list(): { name: string; online: boolean; lastSync: string | null; problem: string | null }[] {
    const t = this.d.now();
    return [...this.peers.values()].sort((a, b) => a.name.localeCompare(b.name)).map(p => ({ name: p.name, online: t - p.seenAt < ONLINE_MS, lastSync: p.lastSync, problem: p.problem }));
  }

  /**
   * Asks every other PC of the group the same thing, at once (the record edit lock, #546). A PC not heard for a while is not asked: it counts as `unasked`.
   * @param f asks one PC; it must not throw
   * @param unasked what to report for a PC that is not online or runs another version
   * @returns one result per known PC (none when no other PC was ever heard)
   */
  async askAll<T>(f: (send: (q: object) => Promise<unknown>) => Promise<T>, unasked: T): Promise<T[]> {
    const a = this.d.active();
    const t = this.d.now();
    return Promise.all([...this.peers.values()].map(p => !a || t - p.seenAt >= ONLINE_MS || p.schema !== this.d.schema ? Promise.resolve(unasked) : f(q => a.link.ask(p.address, p.port, q))));
  }

  /** Forgets every other PC and the shown problems (this PC left the group). */
  clear(): void {
    this.peers.clear();
    this.problemList = [];
  }

  /**
   * Notes an announcement from another PC of the group (this PC's own announcements come back too and are ignored).
   * @param b what it announced
   * @param address where it came from
   * @param me this PC's own id
   */
  heard(b: Beacon, address: string, me: string): void {
    if (b.pc === me) return;
    const p = this.peers.get(b.pc);
    if (!p && this.peers.size >= MAX_PEERS) {
      const oldest = [...this.peers.values()].sort((x, y) => x.seenAt - y.seenAt)[0];
      this.peers.delete(oldest.pc);
    }
    this.peers.set(b.pc, { pulledAt: 0, lastSync: null, problem: null, ...p, pc: b.pc, name: b.name, address, port: b.port, schema: b.schema, app: b.app, seenAt: this.d.now() });
  }

  /**
   * Announces this PC, then pulls from the PCs that are online and due (or all online PCs when `all`). Rounds never overlap.
   * @param all true to pull from every online PC now
   * @returns when the round is done
   */
  async tick(all: boolean): Promise<void> {
    const a = this.d.active();
    if (!a) return;
    a.discovery.announce({ pc: a.pcId, name: this.d.pcName, port: a.port, schema: this.d.schema, app: this.d.appVersion, starter: a.starter });
    if (this.round) { await this.round; if (!all) return; }
    this.round = (async () => {
      for (const p of this.peers.values()) {
        const t = this.d.now();
        if (!this.d.active() || t - p.seenAt >= ONLINE_MS || (!all && t - p.pulledAt < PULL_MS)) continue;
        p.pulledAt = t;
        if (p.schema !== this.d.schema) { p.problem = `This PC runs Quote.ED ${p.app}. Update every PC to the same version to sync.`; continue; }
        await this.pull(p);
      }
    })().finally(() => { this.round = null; });
    await this.round;
  }

  /**
   * Pulls once from one PC and records the outcome for the Sync screen; clocks more than 5 minutes apart stay shown on its line (#417).
   * @param p the other PC
   * @returns when done (never throws)
   */
  private async pull(p: Peer): Promise<void> {
    const a = this.d.active();
    if (!a) return;
    try {
      const r = await this.d.exchange.pullFrom(q => a.link.ask(p.address, p.port, q), p.name);
      p.lastSync = new Date(this.d.now()).toISOString();
      p.waits = r.waiting > 0 ? (p.waits ?? 0) + 1 : 0;   // records waiting 3 pulls in a row are shown (#420)
      p.problem = [p.waits >= 3 ? `${r.waiting} record${r.waiting === 1 ? ' is' : 's are'} waiting for other records that have not arrived yet.` : '', r.clockGap ? `The clocks of this PC and ${p.name} differ by about ${r.clockGap}. Set the right time in Windows: Settings > Time & language > Date & time > Set time automatically.` : ''].filter(Boolean).join(' ') || null;   // both when both apply
      this.receivedCount += r.applied;
      for (const m of r.problems) if (!this.problemList.includes(m)) { this.problemList = [...this.problemList, m].slice(-20); this.d.logOnce(m, 'sync could not copy a record', { problem: m }); }
    } catch (e) {
      const version = e instanceof SyncVersionError;
      p.problem = version ? `This PC runs Quote.ED ${(e as SyncVersionError).theirs}. Update every PC to the same version to sync.` : e instanceof SyncAnswerError ? ANSWER_PROBLEM : e instanceof LinkError ? REACH_PROBLEM : OTHER_PROBLEM;
      this.d.logOnce(`${p.pc}:${version}`, 'sync could not pull from another PC', { reason: (e as Error).message });
    }
  }
}
