import { ValidationError } from '../domain/errors';
import type { ClaimOutcome } from '../services/SyncExchange';
import type { ClaimRequest, RecordClaims } from '../services/RecordClaims';
import type { SyncKind } from '../repositories/SyncRepository';

/** The kinds of record that can be claimed for editing (#546). Business settings are owned by the main PC (#458) and never claimed. */
export const LOCKABLE = ['customer', 'product', 'material', 'quote', 'invoice', 'production_unit', 'material_unit'] as const;

/** What the screen is told: granted (with a small note when other PCs could not be asked), or busy with the name of the PC that is editing. */
export type LockAnswer = { status: 'granted'; note: string | null } | { status: 'busy'; holder: string };

/** The note shown when editing goes ahead without having asked every other PC (#546, spec 11 and 13). */
export const NOT_ASKED_NOTE = 'The other PCs could not be asked, so someone may be editing this record on another PC.';

/** What the lock needs from the sync service. */
export interface LockNetwork {
  /** @returns this PC's id and name and whether sync is on, or null when this PC is in no sync group */
  lockIdentity(): { pc: string; name: string; on: boolean } | null;
  /**
   * @param key the record, kind and sync id
   * @param req who claims and when
   * @returns one outcome per known PC for a claim on `key`
   */
  claimOnPeers(key: string, req: ClaimRequest): Promise<ClaimOutcome[]>;
  /**
   * @param key the record
   * @param pc the PC that held the claim
   * @returns when every PC has been told that `pc` no longer holds `key`
   */
  releaseOnPeers(key: string, pc: string): Promise<void>;
  /** @returns when this PC has pulled what is newer from the other PCs */
  syncNow(): Promise<void>;
}

/** What the lock needs from the sync repository. */
export interface LockRecords {
  /**
   * @param name the kind's name, from the screen (untrusted)
   * @returns the sync kind called `name`, if there is one
   */
  kind(name: unknown): SyncKind | undefined;
  /**
   * @param kind the kind of record
   * @param id this PC's id of the record
   * @returns the sync id of the record, or null when it is not here
   */
  syncIdOf(kind: SyncKind, id: number): string | null;
}

/**
 * The record edit lock (#546): while one PC has a customer, quote, invoice, product, material or unit open for editing, the other PCs of the group
 * are told "being edited on PC <name>, try again later", so two people never edit the same record at once. It asks the other PCs over the existing
 * encrypted sync link; claims live in memory only and are leases that end by themselves. A PC that cannot ask (sync off, PCs away, an older version)
 * lets editing go ahead with a note. Several screens on one PC are one claim.
 */
export class RecordLockService {
  private readonly open = new Map<string, number>();   // how many screens of this PC hold each record

  /**
   * @param repo the sync repository (record kinds and sync ids)
   * @param claims the claims table shared with the sync exchange
   * @param net the sync service; null where there is none
   * @param now this PC's clock in ms (tests set another)
   */
  constructor(private readonly repo: LockRecords, private readonly claims: RecordClaims, private readonly net: LockNetwork | null, private readonly now: () => number = Date.now) {}

  /**
   * An edit screen was opened on a record: claims it for this PC, asking the other PCs, and then refreshes from them before the user edits.
   * @param kind the kind of record (customer, product, material, quote, invoice, production_unit, material_unit)
   * @param id this PC's id of the record
   * @returns granted (with a note when other PCs could not be asked), or busy with the name of the PC that is editing it
   * @throws ValidationError for a kind that is never claimed (business settings and anything unknown)
   */
  async acquire(kind: string, id: number): Promise<LockAnswer> {
    const target = this.target(kind, id);
    if (!target) return { status: 'granted', note: null };
    const { key, me } = target;
    if ((this.open.get(key) ?? 0) > 0 && this.claims.holder(key)?.pc === me.pc) { this.open.set(key, this.open.get(key)! + 1); return { status: 'granted', note: null }; }   // the same record in a second screen: one claim
    const mine = { pc: me.pc, name: me.name, at: this.now() };
    const local = this.claims.decide(key, mine);
    if (!local.ok) return { status: 'busy', holder: local.holder };
    const outcomes = this.net && me.on ? await this.net.claimOnPeers(key, mine) : [];
    const denied = outcomes.find((o): o is Extract<ClaimOutcome, { outcome: 'denied' }> => o.outcome === 'denied');
    const lost = this.claims.holder(key);
    if (denied || (lost && lost.pc !== me.pc)) {   // refused by another PC, or a claim that was earlier replaced ours while we asked
      this.claims.release(key, me.pc);
      void this.net?.releaseOnPeers(key, me.pc);
      return { status: 'busy', holder: denied?.holder ?? lost?.name ?? 'another PC' };
    }
    this.open.set(key, (this.open.get(key) ?? 0) + 1);
    const asked = outcomes.length > 0 && outcomes.every(o => o.outcome === 'ok');
    if (asked) await this.net!.syncNow().catch(() => undefined);   // start from the newest data of the other PCs (spec 2)
    const note = !me.on || outcomes.some(o => o.outcome === 'unreachable') ? NOT_ASKED_NOTE : null;
    return { status: 'granted', note };
  }

  /**
   * An edit screen is still open: renews the claim here and on the other PCs (every 30 seconds).
   * @param kind the kind of record
   * @param id this PC's id of the record
   * @returns granted, or busy when another PC took the record in the meantime (this PC's claim had run out)
   * @throws ValidationError for a kind that is never claimed
   */
  async renew(kind: string, id: number): Promise<LockAnswer> {
    const target = this.target(kind, id);
    if (!target) return { status: 'granted', note: null };
    const { key, me } = target;
    const mine = { pc: me.pc, name: me.name, at: this.now() };
    const local = this.claims.decide(key, mine);
    if (!local.ok) return { status: 'busy', holder: local.holder };
    const outcomes = this.net && me.on ? await this.net.claimOnPeers(key, mine) : [];
    const denied = outcomes.find((o): o is Extract<ClaimOutcome, { outcome: 'denied' }> => o.outcome === 'denied');
    if (denied) return { status: 'busy', holder: denied.holder };
    if (!this.open.has(key)) this.open.set(key, 1);
    return { status: 'granted', note: null };
  }

  /**
   * An edit screen was closed (or sat idle): when it was the last screen of this PC on the record, the claim is released at once everywhere.
   * @param kind the kind of record
   * @param id this PC's id of the record
   * @throws ValidationError for a kind that is never claimed
   */
  async release(kind: string, id: number): Promise<void> {
    const target = this.target(kind, id);
    if (!target) return;
    const { key, me } = target;
    const left = (this.open.get(key) ?? 1) - 1;
    if (left > 0) { this.open.set(key, left); return; }
    this.open.delete(key);
    this.claims.release(key, me.pc);
    if (this.net && me.on) await this.net.releaseOnPeers(key, me.pc);
  }

  /**
   * Works out which claim a call is about.
   * @param kind the kind of record, from the screen (untrusted)
   * @param id this PC's id of the record
   * @returns the claim key and this PC; null when no claim applies (this PC is in no sync group, or the record is not here)
   * @throws ValidationError for a kind that is never claimed
   */
  private target(kind: string, id: number): { key: string; me: { pc: string; name: string; on: boolean } } | null {
    const k = this.repo.kind(kind);
    if (!k || !(LOCKABLE as readonly string[]).includes(k.name)) throw new ValidationError('That kind of record cannot be locked.');
    const me = this.net?.lockIdentity();
    if (!me) return null;
    const syncId = this.repo.syncIdOf(k, id);
    return syncId ? { key: `${k.name}:${syncId}`, me } : null;
  }
}
