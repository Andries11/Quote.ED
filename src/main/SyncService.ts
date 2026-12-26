import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { ValidationError } from '../domain/errors';
import type { Logger } from '../infra/Logger';
import { DISCOVERY_PORT, LanDiscovery, type Beacon } from '../infra/LanDiscovery';
import { LanLink } from '../infra/LanLink';
import { isLanPeer, lanInterfaces } from '../infra/lanAddresses';
import { keyFromCode, newPairingCode, normaliseCode } from '../infra/SyncCrypto';
import type { SyncRepository } from '../repositories/SyncRepository';
import type { ReplacedEditList } from '../repositories/ReplacedEditRepository';
import { SyncExchange, type ClaimOutcome } from '../services/SyncExchange';
import { RecordClaims, type ClaimRequest } from '../services/RecordClaims';
import type { LogoSharing } from '../services/LogoSharing';
import { backupFileName } from './backupName';
import { SyncPeers } from './SyncPeers';
import type { SyncSettings } from './SyncSettings';

/** The two network pieces sync needs, made for a group key. The real ones use the local network; tests use this PC itself (127.0.0.1). */
export interface SyncNetwork {
  /**
   * @param key the group key
   * @param onBeacon called for each announcement of the group
   * @returns the announcing and listening piece
   */
  discovery(key: Buffer, onBeacon: (b: Beacon, address: string) => void): Pick<LanDiscovery, 'start' | 'announce' | 'stop'>;
  /**
   * @param key the group key
   * @param answer answers one question from another PC
   * @returns the question-and-answer piece
   */
  link(key: Buffer, answer: (q: unknown) => object): Pick<LanLink, 'start' | 'ask' | 'stop'>;
}

/**
 * The real local network: announcements go to each local network's broadcast address with this PC's own addresses inside (#419), and
 * only local addresses are accepted.
 * @returns the network pieces
 */
export function localNetwork(): SyncNetwork {
  const isLan = (a: string) => isLanPeer(a, lanInterfaces(networkInterfaces()));
  return {
    discovery: (key, onBeacon) => new LanDiscovery({ key, port: DISCOVERY_PORT, isLan, onBeacon, targets: () => lanInterfaces(networkInterfaces()).map(l => ({ address: l.broadcast, port: DISCOVERY_PORT })), addresses: () => lanInterfaces(networkInterfaces()).map(l => l.address) }),
    link: (key, answer) => new LanLink({ key, isLan, answer }),
  };
}

const ANNOUNCE_MS = 5_000;   // how often this PC announces itself and looks for work
const FIND_MS = 12_000;      // how long Join looks for a PC of the group (the group announces every 5 s)

/** Counts of what a PC holds. */
export interface Counts { customers: number; products: number; materials: number; quotes: number; invoices: number }
/** What the Sync screen shows. `received` counts records copied in from other PCs since the app started, so screens know to refresh. */
export interface SyncStatus {
  setUp: boolean; on: boolean; code: string | null; pcName: string; letter: string; received: number; problems: string[]; error: string | null;
  peers: { name: string; online: boolean; lastSync: string | null; problem: string | null }[];
  /** a restored backup switched sync off here (#415): the screen says so and asks before sync is switched on again */
  restored: boolean;
  /** this PC is in a sync group and did not start it: its shared business settings are read-only and follow the main PC (#458) */
  settingsLocked: boolean;
  /** this PC started the group, so it is the only one that can add PCs: the Leave dialog warns about that (#433) */
  starter: boolean;
}
/**
 * What Join found. `confirm` asks the person first, because this PC's own data is backed up and then combined with the group's, and its business settings are replaced (#497, owner decision 26 Dec 2026).
 * `starter-away`: the group was heard, but not the PC where sync was started, the only one that hands out letters (#416).
 */
export type JoinAnswer =
  | { outcome: 'bad-code' } | { outcome: 'not-found' } | { outcome: 'starter-away' }
  | { outcome: 'other-version'; peer: string; app: string }
  | { outcome: 'confirm'; peer: string; here: Counts; there: Record<string, number> }
  | { outcome: 'joined'; backup: string | null };

/** What the sync service works with. `network` and `now` are replaceable so tests can run two PCs on one machine. */
export interface SyncDeps {
  repo: SyncRepository; settings: SyncSettings; logger: Logger;
  backup: (file: string) => Promise<void>; backupsDir: string | null;
  pcName: string; appVersion: string; schema: number;
  network?: SyncNetwork; now?: () => number;
  /** how long Join listens for a PC of the group (default 12 s: the group announces every 5 s) */
  findMs?: number;
  /** this PC's logo file: offered to the other PCs, and replaced by the main PC's (#475) */
  logos?: LogoSharing;
}

/**
 * Live sync between the PCs of one shop (#380, #383): off until the owner starts or joins a group (CLAUDE.md network rule), then every
 * 5 s this PC announces itself on the local network and every 10 s pulls what is newer from each other PC. Newest edit wins.
 */
export class SyncService {
  private readonly exchange: SyncExchange;
  /** the claims on records being edited (#546): this PC's own and those other PCs announced, in memory only */
  readonly claims: RecordClaims;
  private readonly net: SyncNetwork;
  private readonly now: () => number;
  private active: { pcId: string; starter: boolean; discovery: ReturnType<SyncNetwork['discovery']>; link: ReturnType<SyncNetwork['link']>; port: number; timer: ReturnType<typeof setInterval> } | null = null;
  private starting: Promise<void> | null = null;
  private readonly peers: SyncPeers;
  private readonly logged = new Set<string>();
  private error: string | null = null;
  private settingUp = false;   // true while Start or Join runs (#420)

  /** @param d what the service works with */
  constructor(private readonly d: SyncDeps) {
    this.claims = new RecordClaims(d.now);
    this.exchange = new SyncExchange(d.repo, d.schema, d.appVersion, d.now, () => d.settings.get()?.starter === true, d.logos ?? null, this.claims);
    this.net = d.network ?? localNetwork();
    this.now = d.now ?? Date.now;
    this.peers = new SyncPeers({ exchange: this.exchange, active: () => this.active, pcName: d.pcName, appVersion: d.appVersion, schema: d.schema, now: this.now, logOnce: (k, m, c) => this.logOnce(k, m, c) });
  }

  /**
   * Starts sync when the app starts, if this PC is in a group with sync on. Never throws; a problem shows on the Sync screen.
   * @returns when started (or when there was nothing to start)
   */
  async start(): Promise<void> { try { await this.activate(); } catch { /* kept in status().error */ } }

  /**
   * Stops all sync networking (the app is closing).
   * @returns when the sockets are closed
   */
  stop(): Promise<void> { return this.deactivate(); }

  /**
   * @returns what the Sync screen shows
   */
  status(): SyncStatus {
    const s = this.d.settings.get();
        return { setUp: !!s, on: !!s?.on, restored: !!s?.restored, code: s?.code ?? null, pcName: this.d.pcName, letter: this.letter(), settingsLocked: this.settingsLocked(), starter: s?.starter === true, peers: this.peers.list(), received: this.peers.received, problems: this.peers.problems, error: this.error };
  }

  /**
   * Who this PC is for the record edit lock (#546).
   * @returns this PC's id and name, and whether sync is on; null when this PC is in no sync group
   */
  lockIdentity(): { pc: string; name: string; on: boolean } | null {
    const s = this.d.settings.get();
    return s ? { pc: s.pcId, name: this.d.pcName, on: s.on } : null;
  }

  /**
   * Asks every other PC to grant a claim on a record, which also tells them (#546).
   * @param key the record, kind and sync id
   * @param req who claims and when
   * @returns one outcome per known PC; a PC that is not online is 'unreachable'
   */
  claimOnPeers(key: string, req: ClaimRequest): Promise<ClaimOutcome[]> {
    return this.peers.askAll(send => this.exchange.claimFrom(send, key, req), { outcome: 'unreachable' });
  }

  /**
   * Tells every other PC that a record is no longer claimed (#546).
   * @param key the record
   * @param pc the PC that held the claim
   * @returns when asked
   */
  async releaseOnPeers(key: string, pc: string): Promise<void> {
    await this.peers.askAll(send => this.exchange.releaseFrom(send, key, pc), undefined);
  }

  /**
   * @returns true when this PC is in a sync group and did not start it: the shared business settings come from the main PC and cannot be changed here (#458)
   */
  settingsLocked(): boolean { const s = this.d.settings.get(); return !!s && !s.starter; }

  /**
   * @returns the letter this PC puts in its quote and invoice numbers ('' for none), kept even after leaving a group (#385)
   */
  letter(): string { return this.d.settings.letter(); }

  /**
   * Starts a new sync group on this PC (the one that has the shop's data) and shows its pairing code.
   * @returns the status, with the new code
   */
  startGroup(): Promise<SyncStatus> { return this.alone(() => this.startHere()); }

  /**
   * Start itself, while no other Start or Join runs.
   * @returns the status, with the new code
   */
  private async startHere(): Promise<SyncStatus> {
    if (this.d.settings.get()) throw new ValidationError('This PC is already in a sync group.');
    const pcId = randomBytes(8).toString('hex'), letter = this.letter();
    this.d.repo.register(pcId, letter, this.d.pcName);
    this.d.settings.save({ code: newPairingCode(), pcId, on: true, letter, starter: true });
    this.log('sync group started on this PC');
    await this.activate();
    return this.status();
  }

  /**
   * Joins the group whose code was typed. When this PC already has data, the person is asked first; then that data is backed up and
   * kept and combined with the group's (#497: nothing is wiped; its business settings follow the main PC, #458).
   * @param code the pairing code shown on another PC of the group
   * @param replace true once the person agreed that this PC's own data is backed up and combined with the group's
   * @returns what happened, or the question to ask first
   */
  join(code: string, replace: boolean): Promise<JoinAnswer> { return this.alone(() => this.joinHere(code, replace)); }

  /**
   * Join itself, while no other Start or Join runs.
   * @param code the pairing code typed
   * @param replace true once the person agreed to back up and combine this PC's data with the group's
   * @returns what happened, or the question to ask first
   */
  private async joinHere(code: string, replace: boolean): Promise<JoinAnswer> {
    if (this.d.settings.get()) throw new ValidationError('This PC is already in a sync group. Leave it first.');
    const c = normaliseCode(code);
    if (!c) return { outcome: 'bad-code' };
    const key = await keyFromCode(c);
    const found = await this.find(key);
    if (!found) return { outcome: 'not-found' };
    if (found === 'away') return { outcome: 'starter-away' };
    if (found.b.schema !== this.d.schema) return { outcome: 'other-version', peer: found.b.name, app: found.b.app };
    const link = this.net.link(key, () => ({ error: 'not ready' }));
    const there = await this.exchange.countsFrom(q => link.ask(found.address, found.b.port, q));
    const here = this.d.repo.counts();
    const hasData = Object.values(here).some(n => n > 0);
    if (hasData && !replace) return { outcome: 'confirm', peer: found.b.name, here, there };
    let backup: string | null = null;
    if (hasData) {
      if (!this.d.backupsDir) throw new ValidationError('This PC has no backups folder, so its data cannot be saved before joining.');
      mkdirSync(this.d.backupsDir, { recursive: true });
      backup = join(this.d.backupsDir, backupFileName(new Date(this.now())).replace(/\.sqlite$/, '-before-sync.sqlite'));
      await this.d.backup(backup);
    }
    const pcId = randomBytes(8).toString('hex');
    const letter = await this.exchange.letterFrom(q => link.ask(found.address, found.b.port, q), pcId, this.d.pcName);   // before anything here is cleared
    this.d.repo.prepareForJoin();
    this.d.settings.save({ code: c, pcId, on: true, letter, starter: false });
    this.log('joined a sync group', { replacedData: hasData });
    await this.activate();
    return { outcome: 'joined', backup };
  }

  /**
   * Runs Start or Join, refused while another Start or Join runs on this PC, so a second click cannot hand out a second letter (#420).
   * @param fn the Start or Join itself
   * @returns what it returns
   */
  private async alone<T>(fn: () => Promise<T>): Promise<T> {
    if (this.settingUp) throw new ValidationError('Sync is already starting or joining on this PC. Wait until it has finished.');
    this.settingUp = true;
    try { return await fn(); } finally { this.settingUp = false; }
  }

  /**
   * Switches sync on or off on this PC; the group and its code are kept. Switching on clears the restore notice (#415; the screen asks first).
   * @param on true to switch on
   * @returns the status
   */
  async setOn(on: boolean): Promise<SyncStatus> {
    const s = this.d.settings.get();
    if (!s) throw new ValidationError('This PC is not in a sync group yet.');
    this.d.settings.save({ ...s, on: on === true, restored: s.restored && on !== true });
    if (on === true) await this.activate(); else await this.deactivate();
    return this.status();
  }

  /**
   * Leaves the group: sync stops and this PC forgets the code. Its data and its number letter stay as they are.
   * @returns the status
   */
  async leave(): Promise<SyncStatus> {
    await this.deactivate();
    this.d.settings.forgetGroup();
    this.peers.clear();
    this.log('left the sync group');
    return this.status();
  }

  /**
   * A backup is about to replace this PC's data: sync is switched off (the group and code are kept) so that data is not copied to the other
   * PCs, and the Sync screen says why until sync is switched on again or this PC leaves (#415, owner decision). Nothing happens outside a group.
   * @returns when sync is off and no other PC can read from this one any more
   */
  async switchOffForRestore(): Promise<void> {
    const s = this.d.settings.get();
    if (!s) return;
    this.d.settings.save({ ...s, on: false, restored: true });
    await this.deactivate();
    this.log('sync switched off: a backup is being restored');
  }

  /**
   * @returns the edits sync replaced on this PC because another PC changed the same record (#547), newest first, with how many old ones were dropped
   */
  replacedEdits(): ReplacedEditList { return this.d.repo.replaced.list(); }

  /**
   * Marks a replaced edit as dealt with, or brings it back (#547).
   * @param id the entry
   * @param dealtWith false to bring it back; anything else marks it dealt with
   * @returns the list after the change
   */
  markReplacedEdit(id: number, dealtWith?: boolean): ReplacedEditList {
    this.d.repo.replaced.markDealtWith(id, dealtWith !== false);
    return this.replacedEdits();
  }

  /**
   * Clears the notice that old replaced edits were dropped (#547).
   * @returns the list after the change
   */
  clearReplacedNote(): ReplacedEditList { this.d.repo.replaced.clearDropped(); return this.replacedEdits(); }

  /**
   * Announces this PC and pulls from every PC heard recently, now (the "Sync now" button; the timer does the same for PCs that are due).
   * @returns when the round is done
   */
  syncNow(): Promise<void> { return this.peers.tick(true); }

  /**
   * Listens for up to FIND_MS for the PC where sync was started (Join): only that PC hands out number letters (#416).
   * @param key the group key from the typed code
   * @returns that PC and its address; 'away' when only other PCs of the group were heard; null when no PC of the group was heard
   */
  private async find(key: Buffer): Promise<{ b: Beacon; address: string } | 'away' | null> {
    let settle: (v: { b: Beacon; address: string } | null) => void = () => undefined, heard = false;
    const result = new Promise<{ b: Beacon; address: string } | null>(r => { settle = r; });
    const disc = this.net.discovery(key, (b, address) => { heard = true; if (b.starter) settle({ b, address }); });
    try { await disc.start(); } catch { return null; }
    const timer = setTimeout(() => settle(null), this.d.findMs ?? FIND_MS);
    const found = await result;
    clearTimeout(timer);
    await disc.stop();
    return found ?? (heard ? 'away' : null);
  }

  /**
   * Opens the network pieces when this PC is in a group with sync on (once; a second call waits for the first).
   * @returns when sync runs
   */
  private async activate(): Promise<void> {
    const s = this.d.settings.get();
    if (!s || !s.on || this.active) return;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      const key = await keyFromCode(s.code);
      const link = this.net.link(key, q => this.exchange.answer(q));
      const discovery = this.net.discovery(key, (b, address) => this.peers.heard(b, address, s.pcId));
      try {
        const port = await link.start();
        await discovery.start();
        const timer = setInterval(() => void this.peers.tick(false), ANNOUNCE_MS);
        timer.unref?.();
        this.active = { pcId: s.pcId, starter: s.starter, discovery, link, port, timer };
        this.error = null;
        this.log('sync on');
      } catch (e) {
        await Promise.all([link.stop(), discovery.stop()]);
        this.error = 'Sync could not start on this PC: another program may be using its network port. Restart the PC and try again.';
        this.logOnce('start', 'sync could not start', { reason: (e as Error).message });
        throw e;
      }
    })();
    try { await this.starting; } finally { this.starting = null; }
    void this.peers.tick(false);
  }

  /**
   * Closes the network pieces.
   * @returns when they are closed
   */
  private async deactivate(): Promise<void> {
    const a = this.active;
    this.active = null;
    if (!a) return;
    clearInterval(a.timer);
    await Promise.all([a.discovery.stop(), a.link.stop()]);
    this.log('sync off');
  }

  /**
   * Writes one line to the log.
   * @param message what happened
   * @param context extra facts (never names or codes)
   */
  private log(message: string, context?: object): void { this.d.logger.info(message, context); }

  /**
   * Writes a warning only the first time it happens in this run, so a PC that stays unreachable never fills the log.
   * @param key what makes the warning the same
   * @param message the warning
   * @param context extra facts (never names or codes)
   */
  private logOnce(key: string, message: string, context?: object): void {
    if (this.logged.has(key) || this.logged.size >= 100) return;
    this.logged.add(key);
    this.d.logger.warn(message, context);
  }
}
